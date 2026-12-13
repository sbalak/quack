package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"quack/server/internal/money"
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
	var out Position
	err = s.tx(ctx, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO positions (id, user_id, kind, name, invested, current, sip)
			VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7::numeric)
			RETURNING `+positionCols,
			id, userID, in.Kind, in.Name, in.Invested.String(), in.Current.String(), in.SIP.String())
		var scanErr error
		out, scanErr = scanPosition(row)
		if scanErr != nil {
			return scanErr
		}
		return recordBalance(ctx, tx, userID, "position", id, "current", in.Current, nil, time.Now(), "manual")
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
	var out Position
	err = s.tx(ctx, func(tx pgx.Tx) error {
		prev, err := lockMoney(ctx, tx, `SELECT current::text FROM positions WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, userID)
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE positions
			SET kind = $3, name = $4, invested = $5::numeric, current = $6::numeric, sip = $7::numeric, updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+positionCols,
			id, userID, in.Kind, in.Name, in.Invested.String(), in.Current.String(), in.SIP.String())
		out, err = scanPosition(row)
		if err != nil {
			return err
		}
		return recordBalance(ctx, tx, userID, "position", id, "current", in.Current, &prev, time.Now(), "manual")
	})
	return out, err
}

func (s *Store) DeletePosition(ctx context.Context, userID, id string) error {
	return s.deleteEntity(ctx, userID, id, "position", `DELETE FROM positions WHERE id = $1 AND user_id = $2`)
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
	var out Retirement
	err = s.tx(ctx, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO retirement (id, user_id, name, balance)
			VALUES ($1, $2, $3, $4::numeric)
			RETURNING `+retirementCols, id, userID, in.Name, in.Balance.String())
		var scanErr error
		out, scanErr = scanRetirement(row)
		if scanErr != nil {
			return scanErr
		}
		return recordBalance(ctx, tx, userID, "retirement", id, "balance", in.Balance, nil, time.Now(), "manual")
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
	var out Retirement
	err = s.tx(ctx, func(tx pgx.Tx) error {
		prev, err := lockMoney(ctx, tx, `SELECT balance::text FROM retirement WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, userID)
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE retirement SET name = $3, balance = $4::numeric, updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+retirementCols, id, userID, in.Name, in.Balance.String())
		out, err = scanRetirement(row)
		if err != nil {
			return err
		}
		return recordBalance(ctx, tx, userID, "retirement", id, "balance", in.Balance, &prev, time.Now(), "manual")
	})
	return out, err
}

func (s *Store) DeleteRetirement(ctx context.Context, userID, id string) error {
	return s.deleteEntity(ctx, userID, id, "retirement", `DELETE FROM retirement WHERE id = $1 AND user_id = $2`)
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
	err = s.tx(ctx, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO liabilities (
				id, user_id, name, paid, balance, emi, closed,
				loan_type, rate_type, lender, original_principal, interest_rate,
				start_month, emi_day, original_tenure_months, balance_as_of_month, closed_month,
				prior_emis_paid, prior_principal_paid, prior_interest_paid,
				auto_pay, auto_pay_since
			)
			VALUES (
				$1, $2, $3, $4::numeric, $5::numeric, $6::numeric, $7,
				$8, $9, $10, $11::numeric, $12::numeric,
				$13, $14, $15, $16, $17,
				$18, $19::numeric, $20::numeric,
				$21, $22::date
			)
			RETURNING `+liabilityCols,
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
	err := s.tx(ctx, func(tx pgx.Tx) error {
		existing, err := scanLiability(tx.QueryRow(ctx, `
			SELECT `+liabilityCols+` FROM liabilities WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, userID))
		if err != nil {
			return err
		}
		clean, err := resolveLiability(in, &existing, now)
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE liabilities
			SET name = $3, paid = $4::numeric, balance = $5::numeric, emi = $6::numeric, closed = $7,
				loan_type = $8, rate_type = $9, lender = $10, original_principal = $11::numeric, interest_rate = $12::numeric,
				start_month = $13, emi_day = $14, original_tenure_months = $15, balance_as_of_month = $16, closed_month = $17,
				prior_emis_paid = $18, prior_principal_paid = $19::numeric, prior_interest_paid = $20::numeric,
				auto_pay = $21, auto_pay_since = $22::date,
				updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+liabilityCols,
			id, userID, clean.Name, clean.Paid.String(), clean.Balance.String(), clean.EMI.String(), clean.Closed,
			clean.LoanType, clean.RateType, clean.Lender, nullableMoney(clean.OriginalPrincipal), clean.InterestRate,
			nullableText(clean.StartMonth), clean.EMIDay, clean.OriginalTenureMonths, nullableText(clean.BalanceAsOfMonth), nullableText(clean.ClosedMonth),
			clean.PriorEMIsPaid, clean.PriorPrincipalPaid.String(), clean.PriorInterestPaid.String(),
			clean.AutoPay, nullableText(clean.AutoPaySince))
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
	return s.deleteEntity(ctx, userID, id, "liability", `DELETE FROM liabilities WHERE id = $1 AND user_id = $2`)
}

func lockMoney(ctx context.Context, tx pgx.Tx, sql, id, userID string) (money.Money, error) {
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
	return s.tx(ctx, func(tx pgx.Tx) error {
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
