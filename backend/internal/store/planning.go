package store

import (
	"context"
	"time"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

func (s *Store) CreateCommitment(ctx context.Context, userID string, in CommitmentInput) (Commitment, error) {
	in, err := validateCommitment(in)
	if err != nil {
		return Commitment{}, err
	}
	id, err := newID()
	if err != nil {
		return Commitment{}, err
	}
	var out Commitment
	err = s.tx(ctx, func(tx sqlTx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO commitments (id, user_id, name, direction, amount, cadence, next_due, set_aside, active)
			OUTPUT `+insertedCols(commitmentCols)+`
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id, userID, in.Name, in.Direction, in.Amount.String(), in.Cadence, in.NextDue, in.SetAside.String(), in.Active)
		var scanErr error
		out, scanErr = scanCommitment(row)
		return scanErr
	})
	return out, err
}

func (s *Store) UpdateCommitment(ctx context.Context, userID, id string, in CommitmentInput) (Commitment, error) {
	if !ValidID(id) {
		return Commitment{}, missing()
	}
	in, err := validateCommitment(in)
	if err != nil {
		return Commitment{}, err
	}
	var out Commitment
	err = s.tx(ctx, func(tx sqlTx) error {
		row := tx.QueryRow(ctx, `
			UPDATE commitments
			SET name = ?, direction = ?, amount = ?, cadence = ?, next_due = ?, set_aside = ?, active = ?, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(commitmentCols)+`
			WHERE id = ? AND user_id = ?`,
			in.Name, in.Direction, in.Amount.String(), in.Cadence, in.NextDue, in.SetAside.String(), in.Active, id, userID)
		var scanErr error
		out, scanErr = scanCommitment(row)
		return scanErr
	})
	return out, err
}

func (s *Store) DeleteCommitment(ctx context.Context, userID, id string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM scenario_placements WHERE user_id = ? AND commitment_id = ?`, userID, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM commitments WHERE id = ? AND user_id = ?`, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return nil
	})
}

func (s *Store) CreateLine(ctx context.Context, userID string, in LineInput) (Line, error) {
	in, err := validateLine(in)
	if err != nil {
		return Line{}, err
	}
	id, err := newID()
	if err != nil {
		return Line{}, err
	}
	startMonth := in.StartMonth
	if startMonth == "" {
		startMonth = plan.CurrentMonth(time.Now())
	}
	var out Line
	err = s.tx(ctx, func(tx sqlTx) error {
		if err := requireCategory(ctx, tx, userID, in.Group); err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			INSERT INTO template_lines (id, user_id, grp, name, amount, sort, start_month)
			OUTPUT `+insertedCols(lineCols)+`
			VALUES (?, ?, ?, ?, ?, ?, ?)`, id, userID, in.Group, in.Name, in.Amount.String(), in.Sort, startMonth)
		var scanErr error
		out, scanErr = scanLine(row)
		return scanErr
	})
	return out, err
}

func (s *Store) UpdateLine(ctx context.Context, userID, id string, in LineInput) (Line, error) {
	if !ValidID(id) {
		return Line{}, missing()
	}
	in, err := validateLine(in)
	if err != nil {
		return Line{}, err
	}
	var out Line
	err = s.tx(ctx, func(tx sqlTx) error {
		if err := requireCategory(ctx, tx, userID, in.Group); err != nil {
			return err
		}
		var prevRaw string
		var existingStart string
		var createdAt time.Time
		err := tx.QueryRow(ctx, `
			SELECT amount, COALESCE(start_month, ''), created_at
			FROM template_lines WITH (UPDLOCK, ROWLOCK)
			WHERE id = ? AND user_id = ?`, id, userID).Scan(&prevRaw, &existingStart, &createdAt)
		if noRows(err) {
			return missing()
		}
		if err != nil {
			return err
		}
		prev, err := money.Parse(prevRaw)
		if err != nil {
			return err
		}
		effectiveStart := existingStart
		if effectiveStart == "" {
			effectiveStart = plan.CurrentMonth(createdAt)
		}
		if !prev.Equal(in.Amount) {
			if err := freezePast(ctx, tx, userID, id, prev, effectiveStart, time.Now()); err != nil {
				return err
			}
		}
		row := tx.QueryRow(ctx, `
			UPDATE template_lines
			SET grp = ?, name = ?, amount = ?, sort = ?, start_month = COALESCE(NULLIF(?, ''), start_month), updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(lineCols)+`
			WHERE id = ? AND user_id = ?`, in.Group, in.Name, in.Amount.String(), in.Sort, in.StartMonth, id, userID)
		out, err = scanLine(row)
		return err
	})
	return out, err
}

// freezePast copies the old baseline into month_overrides for past months starting
// from minMonth (at most 36 months) that do not already have an override. The current
// month and later months follow the new baseline. Actuals are not touched.
// "Now" is the calendar month in Asia/Kolkata.
func freezePast(ctx context.Context, tx sqlTx, userID, lineID string, old money.Money, minMonth string, now time.Time) error {
	rows, err := tx.Query(ctx, `SELECT month FROM month_overrides WHERE user_id = ? AND line_id = ?`, userID, lineID)
	if err != nil {
		return err
	}
	existing := map[string]struct{}{}
	for rows.Next() {
		var month string
		if err := rows.Scan(&month); err != nil {
			rows.Close()
			return err
		}
		existing[month] = struct{}{}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	months, err := plan.MonthsToFreezeSince(plan.CurrentMonth(now), minMonth, existing, plan.FreezeWindow)
	if err != nil {
		return err
	}
	for _, month := range months {
		if _, err := tx.Exec(ctx, `
			IF NOT EXISTS (
				SELECT 1 FROM month_overrides WHERE user_id = ? AND line_id = ? AND month = ?
			)
			INSERT INTO month_overrides (user_id, line_id, month, amount)
			VALUES (?, ?, ?, ?)`,
			userID, lineID, month, userID, lineID, month, old.String()); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) DeleteLine(ctx context.Context, userID, id string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		var blocked int
		err := tx.QueryRow(ctx, `
			SELECT TOP 1 1 FROM spends WHERE user_id = ? AND line_id = ?`, userID, id).Scan(&blocked)
		if err == nil {
			return conflict("This item has logged spends. Remove or re-tag them before deleting.")
		}
		if !noRows(err) {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM month_overrides WHERE user_id = ? AND line_id = ?`, userID, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM month_actuals WHERE user_id = ? AND line_id = ?`, userID, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM template_lines WHERE id = ? AND user_id = ?`, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return nil
	})
}

func (s *Store) SetOverride(ctx context.Context, userID, lineID, month string, amount money.Money) (MonthAmount, error) {
	return s.upsertMonth(ctx, userID, lineID, month, amount, "month_overrides")
}

func (s *Store) ClearOverride(ctx context.Context, userID, lineID, month string) error {
	return s.clearMonth(ctx, userID, lineID, month, "month_overrides")
}

func (s *Store) SetActual(ctx context.Context, userID, lineID, month string, amount money.Money) (MonthAmount, error) {
	return s.upsertMonth(ctx, userID, lineID, month, amount, "month_actuals")
}

// SetPaid is the Plan vs Paid name for SetActual (DB table remains month_actuals).
func (s *Store) SetPaid(ctx context.Context, userID, lineID, month string, amount money.Money) (MonthAmount, error) {
	return s.SetActual(ctx, userID, lineID, month, amount)
}

func (s *Store) ClearActual(ctx context.Context, userID, lineID, month string) error {
	return s.clearMonth(ctx, userID, lineID, month, "month_actuals")
}

func (s *Store) ClearPaid(ctx context.Context, userID, lineID, month string) error {
	return s.ClearActual(ctx, userID, lineID, month)
}

func (s *Store) UseLoggedAsPaid(ctx context.Context, userID, lineID, month string) (MonthAmount, error) {
	return s.UseLoggedAsActual(ctx, userID, lineID, month)
}

func (s *Store) UseLoggedAsActual(ctx context.Context, userID, lineID, month string) (MonthAmount, error) {
	if !ValidID(lineID) {
		return MonthAmount{}, missing()
	}
	start, end, err := plan.MonthRange(month)
	if err != nil {
		return MonthAmount{}, bad(err.Error())
	}
	var out MonthAmount
	err = s.tx(ctx, func(tx sqlTx) error {
		if err := requireRow(ctx, tx, `SELECT 1 FROM template_lines WHERE user_id = ? AND id = ?`, userID, lineID); err != nil {
			return err
		}
		var sumText string
		if err := tx.QueryRow(ctx, `
			SELECT COALESCE(SUM(amount), 0)
			FROM spends
			WHERE user_id = ? AND line_id = ? AND spent_on >= ? AND spent_on < ?`,
			userID, lineID, start, end).Scan(&sumText); err != nil {
			return err
		}
		sum, err := money.Parse(sumText)
		if err != nil {
			return err
		}
		return s.upsertMonthTx(ctx, tx, userID, lineID, month, sum, "month_actuals", &out)
	})
	return out, err
}

func (s *Store) upsertMonth(ctx context.Context, userID, lineID, month string, amount money.Money, table string) (MonthAmount, error) {
	if !ValidID(lineID) {
		return MonthAmount{}, missing()
	}
	if err := plan.ParseMonth(month); err != nil {
		return MonthAmount{}, bad(err.Error())
	}
	var out MonthAmount
	err := s.tx(ctx, func(tx sqlTx) error {
		if err := requireRow(ctx, tx, `SELECT 1 FROM template_lines WHERE user_id = ? AND id = ?`, userID, lineID); err != nil {
			return err
		}
		return s.upsertMonthTx(ctx, tx, userID, lineID, month, amount, table, &out)
	})
	return out, err
}

func (s *Store) upsertMonthTx(ctx context.Context, tx sqlTx, userID, lineID, month string, amount money.Money, table string, out *MonthAmount) error {
	if table != "month_overrides" && table != "month_actuals" {
		return bad("Unknown month table.")
	}
	row := tx.QueryRow(ctx, `
		MERGE `+table+` AS t
		USING (SELECT ? AS user_id, ? AS line_id, ? AS month) AS s
		ON t.user_id = s.user_id AND t.line_id = s.line_id AND t.month = s.month
		WHEN MATCHED THEN
			UPDATE SET amount = ?, updated_at = SYSUTCDATETIME()
		WHEN NOT MATCHED THEN
			INSERT (user_id, line_id, month, amount)
			VALUES (?, ?, ?, ?)
		OUTPUT `+insertedCols(monthCols)+`;`,
		userID, lineID, month, amount.String(), userID, lineID, month, amount.String())
	item, err := scanMonth(row)
	if err != nil {
		return err
	}
	*out = item
	return nil
}

func (s *Store) clearMonth(ctx context.Context, userID, lineID, month, table string) error {
	if !ValidID(lineID) {
		return missing()
	}
	if err := plan.ParseMonth(month); err != nil {
		return bad(err.Error())
	}
	if table != "month_overrides" && table != "month_actuals" {
		return bad("Unknown month table.")
	}
	return s.tx(ctx, func(tx sqlTx) error {
		if err := requireRow(ctx, tx, `SELECT 1 FROM template_lines WHERE user_id = ? AND id = ?`, userID, lineID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM `+table+` WHERE user_id = ? AND line_id = ? AND month = ?`, userID, lineID, month)
		return err
	})
}
