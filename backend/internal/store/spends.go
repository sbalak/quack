package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func (s *Store) CreateSpend(ctx context.Context, userID string, in SpendInput) (Spend, error) {
	in, lineID, err := validateSpend(in)
	if err != nil {
		return Spend{}, err
	}
	id, err := newID()
	if err != nil {
		return Spend{}, err
	}
	var out Spend
	err = s.tx(ctx, func(tx pgx.Tx) error {
		if lineID != nil {
			if err := requireRow(ctx, tx, `SELECT 1 FROM template_lines WHERE user_id = $1 AND id = $2`, userID, *lineID); err != nil {
				return err
			}
		}
		row := tx.QueryRow(ctx, `
			INSERT INTO spends (id, user_id, spent_on, line_id, amount, note, app_tag, paid_via)
			VALUES ($1, $2, $3::date, $4, $5::numeric, $6, $7, $8)
			RETURNING `+spendCols, id, userID, in.SpentOn, lineID, in.Amount.String(), in.Note, in.AppTag, in.PaidVia)
		var scanErr error
		out, scanErr = scanSpend(row)
		return scanErr
	})
	return out, err
}

func (s *Store) UpdateSpend(ctx context.Context, userID, id string, in SpendInput) (Spend, error) {
	if !ValidID(id) {
		return Spend{}, missing()
	}
	in, lineID, err := validateSpend(in)
	if err != nil {
		return Spend{}, err
	}
	var out Spend
	err = s.tx(ctx, func(tx pgx.Tx) error {
		if err := requireRow(ctx, tx, `SELECT 1 FROM spends WHERE user_id = $1 AND id = $2`, userID, id); err != nil {
			return err
		}
		if lineID != nil {
			if err := requireRow(ctx, tx, `SELECT 1 FROM template_lines WHERE user_id = $1 AND id = $2`, userID, *lineID); err != nil {
				return err
			}
		}
		row := tx.QueryRow(ctx, `
			UPDATE spends
			SET spent_on = $3::date, line_id = $4, amount = $5::numeric, note = $6, app_tag = $7, paid_via = $8, updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+spendCols, id, userID, in.SpentOn, lineID, in.Amount.String(), in.Note, in.AppTag, in.PaidVia)
		var scanErr error
		out, scanErr = scanSpend(row)
		return scanErr
	})
	return out, err
}

func (s *Store) DeleteSpend(ctx context.Context, userID, id string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM spends WHERE id = $1 AND user_id = $2`, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return nil
	})
}
