package store

import (
	"context"
	"time"

	"quack/server/internal/plan"
)

func (s *Store) CreateCard(ctx context.Context, userID string, in CreditCardInput) (CreditCard, error) {
	now := s.clock()
	clean, err := resolveCard(in, nil, now)
	if err != nil {
		return CreditCard{}, err
	}
	id, err := newID()
	if err != nil {
		return CreditCard{}, err
	}
	var out CreditCard
	err = s.tx(ctx, func(tx sqlTx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO credit_cards (
				id, user_id, name, card_limit, used, due_day, statement_day, min_pay, pay_mode, active,
				interest_rate, lender, auto_pay, auto_pay_since
			)
			OUTPUT `+insertedCols(cardCols)+`
			VALUES (
				?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
				?, ?, ?, ?
			)`,
			id, userID, clean.Name, clean.Limit.String(), clean.Used.String(), clean.DueDay, clean.StatementDay,
			clean.MinPay.String(), clean.PayMode, clean.Active,
			clean.InterestRate, clean.Lender, clean.AutoPay, nullableText(clean.AutoPaySince))
		var scanErr error
		out, scanErr = scanCard(row)
		if scanErr != nil {
			return scanErr
		}
		return recordBalance(ctx, tx, userID, "credit_card", id, "used", clean.Used, nil, now, "manual")
	})
	return out, err
}

func (s *Store) UpdateCard(ctx context.Context, userID, id string, in CreditCardInput) (CreditCard, error) {
	if !ValidID(id) {
		return CreditCard{}, missing()
	}
	now := s.clock()
	var out CreditCard
	err := s.tx(ctx, func(tx sqlTx) error {
		existing, err := scanCard(tx.QueryRow(ctx, `
			SELECT `+cardCols+` FROM credit_cards WITH (UPDLOCK, ROWLOCK) WHERE id = ? AND user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		clean, err := resolveCard(in, &existing, now)
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE credit_cards
			SET name = ?, card_limit = ?, used = ?, due_day = ?, statement_day = ?,
				min_pay = ?, pay_mode = ?, active = ?,
				interest_rate = ?, lender = ?, auto_pay = ?, auto_pay_since = ?,
				updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(cardCols)+`
			WHERE id = ? AND user_id = ?`,
			clean.Name, clean.Limit.String(), clean.Used.String(), clean.DueDay, clean.StatementDay,
			clean.MinPay.String(), clean.PayMode, clean.Active,
			clean.InterestRate, clean.Lender, clean.AutoPay, nullableText(clean.AutoPaySince), id, userID)
		out, err = scanCard(row)
		if err != nil {
			return err
		}
		prev := existing.Used
		return recordBalance(ctx, tx, userID, "credit_card", id, "used", clean.Used, &prev, now, "manual")
	})
	return out, err
}

func (s *Store) DeleteCard(ctx context.Context, userID, id string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM credit_card_events WHERE user_id = ? AND credit_card_id = ?`, userID, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM credit_cards WHERE id = ? AND user_id = ?`, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return clearHistory(ctx, tx, userID, "credit_card", id)
	})
}

func (s *Store) CreateScenario(ctx context.Context, userID string, in ScenarioInput) (Scenario, error) {
	in, err := validateScenario(in)
	if err != nil {
		return Scenario{}, err
	}
	id, err := newID()
	if err != nil {
		return Scenario{}, err
	}
	var out Scenario
	err = s.tx(ctx, func(tx sqlTx) error {
		if in.Pinned {
			if _, err := tx.Exec(ctx, `UPDATE scenarios SET pinned = 0, updated_at = SYSUTCDATETIME() WHERE user_id = ? AND pinned = 1`, userID); err != nil {
				return err
			}
		}
		row := tx.QueryRow(ctx, `
			INSERT INTO scenarios (id, user_id, name, pinned)
			OUTPUT `+insertedCols(scenarioCols)+`
			VALUES (?, ?, ?, ?)`, id, userID, in.Name, in.Pinned)
		var scanErr error
		out, scanErr = scanScenario(row)
		return scanErr
	})
	return out, err
}

func (s *Store) UpdateScenario(ctx context.Context, userID, id string, in ScenarioInput) (Scenario, error) {
	if !ValidID(id) {
		return Scenario{}, missing()
	}
	in, err := validateScenario(in)
	if err != nil {
		return Scenario{}, err
	}
	var out Scenario
	err = s.tx(ctx, func(tx sqlTx) error {
		if in.Pinned {
			if _, err := tx.Exec(ctx, `UPDATE scenarios SET pinned = 0, updated_at = SYSUTCDATETIME() WHERE user_id = ? AND id <> ? AND pinned = 1`, userID, id); err != nil {
				return err
			}
		}
		row := tx.QueryRow(ctx, `
			UPDATE scenarios SET name = ?, pinned = ?, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(scenarioCols)+`
			WHERE id = ? AND user_id = ?`, in.Name, in.Pinned, id, userID)
		var scanErr error
		out, scanErr = scanScenario(row)
		return scanErr
	})
	return out, err
}

func (s *Store) DeleteScenario(ctx context.Context, userID, id string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM scenario_placements WHERE user_id = ? AND scenario_id = ?`, userID, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM scenarios WHERE id = ? AND user_id = ?`, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return nil
	})
}

func (s *Store) PinScenario(ctx context.Context, userID, id string) (Scenario, error) {
	if !ValidID(id) {
		return Scenario{}, missing()
	}
	var out Scenario
	err := s.tx(ctx, func(tx sqlTx) error {
		if _, err := tx.Exec(ctx, `UPDATE scenarios SET pinned = 0, updated_at = SYSUTCDATETIME() WHERE user_id = ? AND id <> ? AND pinned = 1`, userID, id); err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE scenarios SET pinned = 1, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(scenarioCols)+`
			WHERE id = ? AND user_id = ?`, id, userID)
		var scanErr error
		out, scanErr = scanScenario(row)
		return scanErr
	})
	return out, err
}

func (s *Store) ReplacePlacements(ctx context.Context, userID, scenarioID string, items []PlacementInput) ([]Placement, error) {
	if !ValidID(scenarioID) {
		return nil, missing()
	}
	type key struct {
		commitment string
		month      string
	}
	seen := map[key]struct{}{}
	cleaned := make([]PlacementInput, 0, len(items))
	for _, item := range items {
		if !ValidID(item.CommitmentID) {
			return nil, missing()
		}
		if err := plan.ParseMonth(item.Month); err != nil {
			return nil, bad("Month must look like 2026-11.")
		}
		k := key{item.CommitmentID, item.Month}
		if _, ok := seen[k]; ok {
			continue
		}
		seen[k] = struct{}{}
		cleaned = append(cleaned, item)
	}
	out := []Placement{}
	err := s.tx(ctx, func(tx sqlTx) error {
		if err := requireRow(ctx, tx, `SELECT 1 FROM scenarios WHERE user_id = ? AND id = ?`, userID, scenarioID); err != nil {
			return err
		}
		for _, item := range cleaned {
			if err := requireRow(ctx, tx, `SELECT 1 FROM commitments WHERE user_id = ? AND id = ?`, userID, item.CommitmentID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM scenario_placements WHERE user_id = ? AND scenario_id = ?`, userID, scenarioID); err != nil {
			return err
		}
		for _, item := range cleaned {
			var createdAt time.Time
			if err := tx.QueryRow(ctx, `
				INSERT INTO scenario_placements (user_id, scenario_id, commitment_id, month)
				OUTPUT INSERTED.created_at
				VALUES (?, ?, ?, ?)`, userID, scenarioID, item.CommitmentID, item.Month).Scan(&createdAt); err != nil {
				return err
			}
			out = append(out, Placement{ScenarioID: scenarioID, CommitmentID: item.CommitmentID, Month: item.Month, CreatedAt: createdAt})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}
