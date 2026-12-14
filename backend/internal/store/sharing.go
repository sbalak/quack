package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

const (
	BookRoleOwner  = "owner"
	BookRoleMember = "member"

	ErrMemberNotFound           = "No Quack account found for that email. Ask them to sign up first."
	ErrAlreadyOwnBook           = "You already own this book."
	ErrAlreadyHasAccess         = "This person already has access."
	ErrAlreadySharesAnotherBook = "They already share another book."
	ErrOnlyOwnerCanAdd          = "Only the owner can add people."
	ErrOnlyOwnerCanRemove       = "Only the owner can remove people."
	ErrOnlyOwnerCanReset        = "Only the owner can reset this book."
)

type BookInfo struct {
	OwnerID    string `json:"ownerId"`
	OwnerEmail string `json:"ownerEmail"`
	Role       string `json:"role"`
}

type BookMember struct {
	UserID  string    `json:"userId"`
	Email   string    `json:"email"`
	AddedAt time.Time `json:"addedAt"`
}

type SharedBookInfo struct {
	OwnerID    string `json:"ownerId"`
	OwnerEmail string `json:"ownerEmail"`
}

type SharingInfo struct {
	Members    []BookMember    `json:"members"`
	SharedBook *SharedBookInfo `json:"sharedBook"`
}

// ResolveBook computes the effective book owner for an authenticated user.
// If the user is a member of another user's book, it returns that owner with role "member".
// Otherwise it returns the user as owner of their own book with role "owner".
func (s *Store) ResolveBook(ctx context.Context, user User) (BookInfo, error) {
	var ownerID, ownerEmail string
	err := s.pool.QueryRow(ctx, `
		SELECT LOWER(CONVERT(varchar(36), o.id)), o.email
		FROM book_members bm
		JOIN users o ON o.id = bm.owner_user_id
		WHERE bm.member_user_id = ?`,
		user.ID,
	).Scan(&ownerID, &ownerEmail)
	if errors.Is(err, sql.ErrNoRows) {
		return BookInfo{
			OwnerID:    user.ID,
			OwnerEmail: user.Email,
			Role:       BookRoleOwner,
		}, nil
	}
	if err != nil {
		return BookInfo{}, err
	}
	return BookInfo{
		OwnerID:    ownerID,
		OwnerEmail: ownerEmail,
		Role:       BookRoleMember,
	}, nil
}

// GetSharing returns the caller's sharing state: members (for owners) or sharedBook (for members).
func (s *Store) GetSharing(ctx context.Context, userID string) (SharingInfo, error) {
	out := SharingInfo{Members: []BookMember{}}
	err := s.txReadOnly(ctx, func(tx sqlTx) error {
		var ownerID, ownerEmail string
		err := tx.QueryRow(ctx, `
			SELECT LOWER(CONVERT(varchar(36), o.id)), o.email
			FROM book_members bm
			JOIN users o ON o.id = bm.owner_user_id
			WHERE bm.member_user_id = ?`,
			userID,
		).Scan(&ownerID, &ownerEmail)
		if err == nil {
			out.SharedBook = &SharedBookInfo{
				OwnerID:    ownerID,
				OwnerEmail: ownerEmail,
			}
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT LOWER(CONVERT(varchar(36), u.id)), u.email, bm.created_at
			FROM book_members bm
			JOIN users u ON u.id = bm.member_user_id
			WHERE bm.owner_user_id = ?
			ORDER BY bm.created_at, bm.member_user_id`,
			userID,
		)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var m BookMember
			if err := rows.Scan(&m.UserID, &m.Email, &m.AddedAt); err != nil {
				return err
			}
			out.Members = append(out.Members, m)
		}
		return rows.Err()
	})
	return out, err
}

// AddBookMember grants targetEmail shared access to ownerUserID's book.
func (s *Store) AddBookMember(ctx context.Context, ownerUserID, rawEmail string) (BookMember, error) {
	email, ok := NormalizeEmail(rawEmail)
	if !ok {
		return BookMember{}, bad("Enter a valid email.")
	}

	var out BookMember
	err := s.tx(ctx, func(tx sqlTx) error {
		// Reject members immediately before revealing whether target email exists.
		if isMember, err := isBookMemberTx(ctx, tx, ownerUserID); err != nil {
			return err
		} else if isMember {
			return forbidden(ErrOnlyOwnerCanAdd)
		}

		var targetID, targetEmail string
		err := tx.QueryRow(ctx, `
			SELECT LOWER(CONVERT(varchar(36), id)), email
			FROM users
			WHERE email = ?`,
			email,
		).Scan(&targetID, &targetEmail)
		if errors.Is(err, sql.ErrNoRows) {
			return notFound(ErrMemberNotFound)
		}
		if err != nil {
			return err
		}
		if targetID == ownerUserID {
			return bad(ErrAlreadyOwnBook)
		}

		// Lock both users in deterministic UUID order to prevent concurrent membership cycles or duplicates.
		rows, err := tx.Query(ctx, `
			SELECT LOWER(CONVERT(varchar(36), id))
			FROM users WITH (UPDLOCK, ROWLOCK)
			WHERE id IN (?, ?)
			ORDER BY id`,
			ownerUserID, targetID,
		)
		if err != nil {
			return err
		}
		var hasOwner, hasTarget bool
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			if id == ownerUserID {
				hasOwner = true
			}
			if id == targetID {
				hasTarget = true
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		if !hasOwner {
			return missing()
		}
		if !hasTarget {
			return notFound(ErrMemberNotFound)
		}

		// Re-check caller under lock in case they were concurrently added to another book.
		if isMember, err := isBookMemberTx(ctx, tx, ownerUserID); err != nil {
			return err
		} else if isMember {
			return forbidden(ErrOnlyOwnerCanAdd)
		}

		// Check whether target is already a member of this or another book.
		var existingOwner string
		err = tx.QueryRow(ctx, `
			SELECT LOWER(CONVERT(varchar(36), owner_user_id))
			FROM book_members
			WHERE member_user_id = ?`,
			targetID,
		).Scan(&existingOwner)
		if err == nil {
			if existingOwner == ownerUserID {
				return conflict(ErrAlreadyHasAccess)
			}
			return conflict(ErrAlreadySharesAnotherBook)
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}

		// Check whether target is an owner who already has members of their own.
		var one int
		err = tx.QueryRow(ctx, `
			SELECT TOP 1 1			FROM book_members			WHERE owner_user_id = ?`,
			targetID,
		).Scan(&one)
		if err == nil {
			return conflict(ErrAlreadySharesAnotherBook)
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}

		var addedAt time.Time
		err = tx.QueryRow(ctx, `
			INSERT INTO book_members (owner_user_id, member_user_id)
			OUTPUT INSERTED.created_at
			VALUES (?, ?)`,
			ownerUserID, targetID,
		).Scan(&addedAt)
		if err != nil {
			if isUniqueViolation(err) {
				return conflict(ErrAlreadySharesAnotherBook)
			}
			return err
		}

		out = BookMember{
			UserID:  targetID,
			Email:   targetEmail,
			AddedAt: addedAt,
		}
		return nil
	})
	return out, err
}

// RemoveBookMember removes memberUserID from ownerUserID's book.
func (s *Store) RemoveBookMember(ctx context.Context, ownerUserID, memberUserID string) error {
	return s.tx(ctx, func(tx sqlTx) error {
		if isMember, err := isBookMemberTx(ctx, tx, ownerUserID); err != nil {
			return err
		} else if isMember {
			return forbidden(ErrOnlyOwnerCanRemove)
		}
		if !ValidID(memberUserID) {
			return missing()
		}
		tag, err := tx.Exec(ctx, `
			DELETE FROM book_members
			WHERE owner_user_id = ? AND member_user_id = ?`,
			ownerUserID, memberUserID,
		)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return nil
	})
}

// LeaveSharedBook removes memberUserID's own membership from a shared book.
func (s *Store) LeaveSharedBook(ctx context.Context, memberUserID string) error {
	res, err := s.pool.Exec(ctx, `
		DELETE FROM book_members
		WHERE member_user_id = ?`,
		memberUserID,
	)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return missing()
	}
	return nil
}

func isBookMemberTx(ctx context.Context, tx sqlTx, userID string) (bool, error) {
	var one int
	err := tx.QueryRow(ctx, `SELECT 1 FROM book_members WHERE member_user_id = ?`, userID).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}
