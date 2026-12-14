package store

import (
	"context"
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
	err = s.tx(ctx, func(tx sqlTx) error {
		if lineID != nil {
			if err := requireRow(ctx, tx, `SELECT 1 FROM template_lines WHERE user_id = ? AND id = ?`, userID, *lineID); err != nil {
				return err
			}
		}
		row := tx.QueryRow(ctx, `
			INSERT INTO spends (id, user_id, spent_on, line_id, amount, note, app_tag, paid_via)
			OUTPUT `+insertedCols(spendCols)+`
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, userID, in.SpentOn, lineID, in.Amount.String(), in.Note, in.AppTag, in.PaidVia)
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
	err = s.tx(ctx, func(tx sqlTx) error {
		if err := requireRow(ctx, tx, `SELECT 1 FROM spends WHERE user_id = ? AND id = ?`, userID, id); err != nil {
			return err
		}
		if lineID != nil {
			if err := requireRow(ctx, tx, `SELECT 1 FROM template_lines WHERE user_id = ? AND id = ?`, userID, *lineID); err != nil {
				return err
			}
		}
		row := tx.QueryRow(ctx, `
			UPDATE spends
			SET spent_on = ?, line_id = ?, amount = ?, note = ?, app_tag = ?, paid_via = ?, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(spendCols)+`
			WHERE id = ? AND user_id = ?`, in.SpentOn, lineID, in.Amount.String(), in.Note, in.AppTag, in.PaidVia, id, userID)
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
	return s.tx(ctx, func(tx sqlTx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM spends WHERE id = ? AND user_id = ?`, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return nil
	})
}
