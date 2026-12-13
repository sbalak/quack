package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"quack/server/internal/plan"
)

const (
	BcryptCost       = 12
	SessionDuration  = 30 * 24 * time.Hour
	SessionTokenLen  = 32
	MinPasswordLen   = 8
	MaxPasswordBytes = 72

	sessionTouchInterval = 5 * time.Minute
)

// UserCredentials is used solely during login verification and never serialized to JSON.
type UserCredentials struct {
	User         User
	PasswordHash *string
}

type AuthUser struct {
	ID    string `json:"id"`
	Email string `json:"email"`
}

type AuthResult struct {
	Token string   `json:"token"`
	User  AuthUser `json:"user"`
}

func NormalizeEmail(raw string) (string, bool) {
	email := strings.ToLower(strings.TrimSpace(raw))
	if email == "" || len(email) > 320 {
		return "", false
	}
	for i := 0; i < len(email); i++ {
		if email[i] <= 0x20 || email[i] == 0x7f {
			return "", false
		}
	}
	at := strings.IndexByte(email, '@')
	if at <= 0 || at != strings.LastIndexByte(email, '@') || at == len(email)-1 {
		return "", false
	}
	local := email[:at]
	domain := email[at+1:]
	if len(local) > 64 || len(domain) > 255 {
		return "", false
	}
	if !strings.Contains(domain, ".") || strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") || strings.Contains(domain, "..") {
		return "", false
	}
	return email, true
}

func ValidatePassword(password string) error {
	if utf8.RuneCountInString(password) < MinPasswordLen {
		return bad("Password must be at least 8 characters.")
	}
	if len(password) > MaxPasswordBytes {
		return bad("Password must be at most 72 bytes.")
	}
	return nil
}

func GenerateSessionToken() (token string, tokenHash string, err error) {
	raw := make([]byte, SessionTokenLen)
	if _, err := rand.Read(raw); err != nil {
		return "", "", err
	}
	token = base64.RawURLEncoding.EncodeToString(raw)
	return token, HashSessionToken(token), nil
}

func HashSessionToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// RegisterUser creates a new password-authenticated user or atomically upgrades
// an existing legacy row (where password_hash IS NULL), then inserts a session.
// Returns 409 Conflict if the email already has a password set.
func (s *Store) RegisterUser(ctx context.Context, email, passwordHash, tokenHash string, expiresAt time.Time) (User, error) {
	now := s.clock()
	var user User
	err := s.tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			INSERT INTO users (email, password_hash, auth_provider)
			VALUES ($1, $2, 'email')
			ON CONFLICT (email) DO UPDATE
				SET password_hash = EXCLUDED.password_hash,
				    auth_provider = 'email',
				    updated_at = now()
				WHERE users.password_hash IS NULL
			RETURNING id::text, email, imported_at`,
			email, passwordHash,
		).Scan(&user.ID, &user.Email, &user.ImportedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return conflict("An account with this email already exists. Please sign in.")
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at, last_used_at)
			VALUES ($1, $2, $3, $4, $3)`,
			tokenHash, user.ID, now, expiresAt,
		)
		if err != nil {
			return err
		}
		if err := ensureDefaultCategories(ctx, tx, user.ID); err != nil {
			return err
		}
		return seedStarterTemplate(ctx, tx, user.ID, plan.CurrentMonth(now))
	})
	return user, err
}

func (s *Store) FindUserForLogin(ctx context.Context, email string) (UserCredentials, bool, error) {
	var creds UserCredentials
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, email, imported_at, password_hash
		FROM users
		WHERE email = $1`, email,
	).Scan(&creds.User.ID, &creds.User.Email, &creds.User.ImportedAt, &creds.PasswordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return UserCredentials{}, false, nil
	}
	if err != nil {
		return UserCredentials{}, false, err
	}
	return creds, true, nil
}

func (s *Store) CreateSession(ctx context.Context, userID, tokenHash string, expiresAt time.Time) error {
	now := s.clock()
	return s.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			DELETE FROM user_sessions
			WHERE user_id = $1 AND expires_at <= $2`,
			userID, now,
		); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at, last_used_at)
			VALUES ($1, $2, $3, $4, $3)`,
			tokenHash, userID, now, expiresAt,
		)
		return err
	})
}

func (s *Store) SessionUser(ctx context.Context, tokenHash string) (User, bool, error) {
	now := s.clock()
	var user User
	var lastUsedAt time.Time
	err := s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.email, u.imported_at, s.last_used_at
		FROM user_sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > $2`,
		tokenHash, now,
	).Scan(&user.ID, &user.Email, &user.ImportedAt, &lastUsedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, false, nil
	}
	if err != nil {
		return User{}, false, err
	}
	if now.Sub(lastUsedAt) >= sessionTouchInterval {
		_, _ = s.pool.Exec(ctx, `
			UPDATE user_sessions
			SET last_used_at = $2
			WHERE token_hash = $1`,
			tokenHash, now,
		)
	}
	return user, true, nil
}

func (s *Store) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM user_sessions WHERE token_hash = $1`, tokenHash)
	return err
}
