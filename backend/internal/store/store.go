// Package store reads and writes one person's books.
//
// Authentication resolves a Bearer session token to users.id.
// Every book query uses users.id; the client never sends a user id.
package store

import (
	"context"
	"database/sql"
	"time"

	"quack/server/internal/database"
)

type Store struct {
	pool *database.Pool
	now  func() time.Time
}

func New(pool *database.Pool) *Store { return &Store{pool: pool, now: time.Now} }

func (s *Store) clock() time.Time {
	if s != nil && s.now != nil {
		return s.now()
	}
	return time.Now()
}

type User struct {
	ID         string
	Email      string
	ImportedAt *time.Time
}

func (s *Store) tx(ctx context.Context, fn func(sqlTx) error) error {
	tx, err := s.pool.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	wrapped := sqlTx{tx: tx}
	defer tx.Rollback()
	if err := fn(wrapped); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) txReadOnly(ctx context.Context, fn func(sqlTx) error) error {
	return s.tx(ctx, fn)
}

type querier interface {
	Query(ctx context.Context, sql string, args ...any) (*sql.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) *sql.Row
}

type bookLoader interface {
	querier
}

type scanner interface {
	Scan(dest ...any) error
}

func (s *Store) DeleteUser(ctx context.Context, userID string) error {
	if _, err := s.pool.Exec(ctx, `DELETE FROM book_members WHERE owner_user_id = ? OR member_user_id = ?`, userID, userID); err != nil {
		return err
	}
	res, err := s.pool.Exec(ctx, `DELETE FROM users WHERE id = ?`, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return missing()
	}
	return nil
}

func requireRow(ctx context.Context, q querier, query, userID, id string) error {
	var one int
	err := q.QueryRow(ctx, query, userID, id).Scan(&one)
	if noRows(err) {
		return missing()
	}
	return err
}
