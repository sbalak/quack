package store

import (
	"context"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

func (s *Store) CreatePosition(ctx context.Context, userID string, in PositionInput) (Position, error) {
	in, err := validatePosition(in)
	if err != nil {
		return Position{}, err
	}
	id, err := newID()
	if err != nil {
		return Position{}, err
	}
	today := plan.TodayIST(s.clock())
	var out Position
	err = s.tx(ctx, func(tx sqlTx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO positions (id, user_id, kind, name, invested, [current], sip)
			OUTPUT `+insertedCols(positionCols)+`
			VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, userID, in.Kind, in.Name, in.Invested.String(), in.Current.String(), in.SIP.String())
		var scanErr error
		out, scanErr = scanPosition(row)
		if scanErr != nil {
			return scanErr
		}
		if _, scanErr = insertWealthEvent(ctx, tx, userID, WealthEvent{
			EntityType:    "position",
			EntityID:      id,
			EventType:     "open",
			EffectiveDate: today,
			Amount:        in.Current,
			BalanceAfter:  in.Current,
		}); scanErr != nil {
			return scanErr
		}
		return recordBalance(ctx, tx, userID, "position", id, "current", in.Current, nil, s.clock(), "manual")
	})
	return out, err
}

func (s *Store) UpdatePosition(ctx context.Context, userID, id string, in PositionInput) (Position, error) {
	if !ValidID(id) {
		return Position{}, missing()
	}
	in, err := validatePosition(in)
	if err != nil {
		return Position{}, err
	}
	today := plan.TodayIST(s.clock())
	var out Position
	err = s.tx(ctx, func(tx sqlTx) error {
		existing, err := scanPosition(tx.QueryRow(ctx, `
			SELECT `+positionCols+` FROM positions WITH (UPDLOCK, ROWLOCK) WHERE id = ? AND user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		status := existing.Status
		if status == "" {
			status = "active"
		}
		if in.Current.Paise() > 0 && status == "withdrawn" {
			status = "active"
		}
		row := tx.QueryRow(ctx, `
			UPDATE positions
			SET kind = ?, name = ?, invested = ?, [current] = ?, sip = ?, status = ?, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(positionCols)+`
			WHERE id = ? AND user_id = ?`,
			in.Kind, in.Name, in.Invested.String(), in.Current.String(), in.SIP.String(), status, id, userID)
		out, err = scanPosition(row)
		if err != nil {
			return err
		}
		if existing.Current.Equal(in.Current) {
			return nil
		}
		if err := ensureOpeningBalance(ctx, tx, userID, "position", id, existing.CreatedAt, existing.Current, today); err != nil {
			return err
		}
		if _, err := insertWealthEvent(ctx, tx, userID, WealthEvent{
			EntityType:    "position",
			EntityID:      id,
			EventType:     "value_update",
			EffectiveDate: today,
			Amount:        in.Current,
			BalanceAfter:  in.Current,
		}); err != nil {
			return err
		}
		prev := existing.Current
		return recordBalance(ctx, tx, userID, "position", id, "current", in.Current, &prev, s.clock(), "value_update")
	})
	return out, err
}

func (s *Store) DeletePosition(ctx context.Context, userID, id string) error {
	return s.deleteWealthEntity(ctx, userID, id, "position", `DELETE FROM positions WHERE id = ? AND user_id = ?`)
}

func (s *Store) CreateRetirement(ctx context.Context, userID string, in RetirementInput) (Retirement, error) {
	in, err := validateRetirement(in)
	if err != nil {
		return Retirement{}, err
	}
	id, err := newID()
	if err != nil {
		return Retirement{}, err
	}
	today := plan.TodayIST(s.clock())
	var out Retirement
	err = s.tx(ctx, func(tx sqlTx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO retirement (id, user_id, name, balance)
			OUTPUT `+insertedCols(retirementCols)+`
			VALUES (?, ?, ?, ?)`, id, userID, in.Name, in.Balance.String())
		var scanErr error
		out, scanErr = scanRetirement(row)
		if scanErr != nil {
			return scanErr
		}
		if _, scanErr = insertWealthEvent(ctx, tx, userID, WealthEvent{
			EntityType:    "retirement",
			EntityID:      id,
			EventType:     "open",
			EffectiveDate: today,
			Amount:        in.Balance,
			BalanceAfter:  in.Balance,
		}); scanErr != nil {
			return scanErr
		}
		return recordBalance(ctx, tx, userID, "retirement", id, "balance", in.Balance, nil, s.clock(), "manual")
	})
	return out, err
}

func (s *Store) UpdateRetirement(ctx context.Context, userID, id string, in RetirementInput) (Retirement, error) {
	if !ValidID(id) {
		return Retirement{}, missing()
	}
	in, err := validateRetirement(in)
	if err != nil {
		return Retirement{}, err
	}
	today := plan.TodayIST(s.clock())
	var out Retirement
	err = s.tx(ctx, func(tx sqlTx) error {
		existing, err := scanRetirement(tx.QueryRow(ctx, `
			SELECT `+retirementCols+` FROM retirement WITH (UPDLOCK, ROWLOCK) WHERE id = ? AND user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE retirement SET name = ?, balance = ?, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(retirementCols)+`
			WHERE id = ? AND user_id = ?`, in.Name, in.Balance.String(), id, userID)
		out, err = scanRetirement(row)
		if err != nil {
			return err
		}
		if existing.Balance.Equal(in.Balance) {
			return nil
		}
		if err := ensureOpeningBalance(ctx, tx, userID, "retirement", id, existing.CreatedAt, existing.Balance, today); err != nil {
			return err
		}
		if _, err := insertWealthEvent(ctx, tx, userID, WealthEvent{
			EntityType:    "retirement",
			EntityID:      id,
			EventType:     "value_update",
			EffectiveDate: today,
			Amount:        in.Balance,
			BalanceAfter:  in.Balance,
		}); err != nil {
			return err
		}
		prev := existing.Balance
		return recordBalance(ctx, tx, userID, "retirement", id, "balance", in.Balance, &prev, s.clock(), "value_update")
	})
	return out, err
}

func (s *Store) DeleteRetirement(ctx context.Context, userID, id string) error {
	return s.deleteWealthEntity(ctx, userID, id, "retirement", `DELETE FROM retirement WHERE id = ? AND user_id = ?`)
}

func nullableMoney(m *money.Money) any {
	if m == nil {
		return nil
	}
	return m.String()
}

func nullableText(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (s *Store) CreateLiability(ctx context.Context, userID string, in LiabilityInput) (Liability, error) {
	now := s.clock()
	clean, err := resolveLiability(in, nil, now)
	if err != nil {
		return Liability{}, err
	}
	id, err := newID()
	if err != nil {
		return Liability{}, err
	}
	var out Liability
	err = s.tx(ctx, func(tx sqlTx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO liabilities (
				id, user_id, name, paid, balance, emi, closed,
				loan_type, rate_type, lender, original_principal, interest_rate,
				start_month, emi_day, original_tenure_months, balance_as_of_month, closed_month,
				prior_emis_paid, prior_principal_paid, prior_interest_paid,
				auto_pay, auto_pay_since
			)
			OUTPUT `+insertedCols(liabilityCols)+`
			VALUES (
				?, ?, ?, ?, ?, ?, ?,
				?, ?, ?, ?, ?,
				?, ?, ?, ?, ?,
				?, ?, ?,
				?, ?
			)`,
			id, userID, clean.Name, clean.Paid.String(), clean.Balance.String(), clean.EMI.String(), clean.Closed,
			clean.LoanType, clean.RateType, clean.Lender, nullableMoney(clean.OriginalPrincipal), clean.InterestRate,
			nullableText(clean.StartMonth), clean.EMIDay, clean.OriginalTenureMonths, nullableText(clean.BalanceAsOfMonth), nullableText(clean.ClosedMonth),
			clean.PriorEMIsPaid, clean.PriorPrincipalPaid.String(), clean.PriorInterestPaid.String(),
			clean.AutoPay, nullableText(clean.AutoPaySince))
		var scanErr error
		out, scanErr = scanLiability(row)
		if scanErr != nil {
			return scanErr
		}
		return recordBalance(ctx, tx, userID, "liability", id, "balance", clean.Balance, nil, now, "manual")
	})
	return out, err
}

func (s *Store) UpdateLiability(ctx context.Context, userID, id string, in LiabilityInput) (Liability, error) {
	if !ValidID(id) {
		return Liability{}, missing()
	}
	now := s.clock()
	var out Liability
	err := s.tx(ctx, func(tx sqlTx) error {
		existing, err := scanLiability(tx.QueryRow(ctx, `
			SELECT `+liabilityCols+` FROM liabilities WITH (UPDLOCK, ROWLOCK) WHERE id = ? AND user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		clean, err := resolveLiability(in, &existing, now)
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE liabilities
			SET name = ?, paid = ?, balance = ?, emi = ?, closed = ?,
				loan_type = ?, rate_type = ?, lender = ?, original_principal = ?, interest_rate = ?,
				start_month = ?, emi_day = ?, original_tenure_months = ?, balance_as_of_month = ?, closed_month = ?,
				prior_emis_paid = ?, prior_principal_paid = ?, prior_interest_paid = ?,
				auto_pay = ?, auto_pay_since = ?,
				updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(liabilityCols)+`
			WHERE id = ? AND user_id = ?`,
			clean.Name, clean.Paid.String(), clean.Balance.String(), clean.EMI.String(), clean.Closed,
			clean.LoanType, clean.RateType, clean.Lender, nullableMoney(clean.OriginalPrincipal), clean.InterestRate,
			nullableText(clean.StartMonth), clean.EMIDay, clean.OriginalTenureMonths, nullableText(clean.BalanceAsOfMonth), nullableText(clean.ClosedMonth),
			clean.PriorEMIsPaid, clean.PriorPrincipalPaid.String(), clean.PriorInterestPaid.String(),
			clean.AutoPay, nullableText(clean.AutoPaySince), id, userID)
		out, err = scanLiability(row)
		if err != nil {
			return err
		}
		prev := existing.Balance
		return recordBalance(ctx, tx, userID, "liability", id, "balance", clean.Balance, &prev, now, "manual")
	})
	return out, err
}

func (s *Store) DeleteLiability(ctx context.Context, userID, id string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM liability_events WHERE user_id = ? AND liability_id = ?`, userID, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM liabilities WHERE id = ? AND user_id = ?`, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return clearHistory(ctx, tx, userID, "liability", id)
	})
}

func lockMoney(ctx context.Context, tx sqlTx, sql, id, userID string) (money.Money, error) {
	var raw string
	err := tx.QueryRow(ctx, sql, id, userID).Scan(&raw)
	if noRows(err) {
		return money.Money{}, missing()
	}
	if err != nil {
		return money.Money{}, err
	}
	return money.Parse(raw)
}

func (s *Store) deleteEntity(ctx context.Context, userID, id, entityType, sql string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		tag, err := tx.Exec(ctx, sql, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return clearHistory(ctx, tx, userID, entityType, id)
	})
}
