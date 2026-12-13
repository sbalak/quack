package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

func moneyOrZero(paise int64) (money.Money, error) {
	if paise < 0 {
		paise = 0
	}
	return money.FromPaise(paise)
}

func applyLiabilityEventTransition(loan Liability, in LiabilityEventInput) (Liability, LiabilityEvent, error) {
	cleaned, err := validateLiabilityEventFields(in)
	if err != nil {
		return Liability{}, LiabilityEvent{}, err
	}

	next := loan
	ev := LiabilityEvent{
		LiabilityID:     loan.ID,
		EventType:       cleaned.EventType,
		EffectiveDate:   cleaned.EffectiveDate,
		BillingMonth:    cleaned.BillingMonth,
		Amount:          cleaned.Amount,
		PrincipalAmount: cleaned.PrincipalAmount,
		InterestAmount:  cleaned.InterestAmount,
		RateAfter:       cleaned.RateAfter,
		EMIAfter:        cleaned.EMIAfter,
		RecalcMode:      cleaned.RecalcMode,
		BalanceAfter:    cleaned.BalanceAfter,
		Note:            cleaned.Note,
	}

	switch cleaned.EventType {
	case "emi_payment":
		if ev.BillingMonth == "" {
			ev.BillingMonth = ev.EffectiveDate[:7]
		}
		amountAuto := ev.Amount.Paise() <= 0
		if amountAuto {
			if loan.EMI.Paise() <= 0 {
				return Liability{}, LiabilityEvent{}, bad("EMI amount must be greater than zero.")
			}
			ev.Amount = loan.EMI
		}
		if ev.RateAfter == nil && loan.InterestRate != nil {
			r := *loan.InterestRate
			ev.RateAfter = &r
		}
		if ev.PrincipalAmount.Paise() == 0 && ev.InterestAmount.Paise() == 0 {
			if ev.RateAfter != nil {
				split := plan.SplitEMI(loan.Balance.Paise(), ev.Amount.Paise(), *ev.RateAfter)
				if ev.InterestAmount, err = moneyOrZero(split.InterestPaise); err != nil {
					return Liability{}, LiabilityEvent{}, err
				}
				if ev.PrincipalAmount, err = moneyOrZero(split.PrincipalPaise); err != nil {
					return Liability{}, LiabilityEvent{}, err
				}
				if amountAuto && !split.NegativeAmortization && split.TotalPaise > 0 && split.TotalPaise < ev.Amount.Paise() {
					if ev.Amount, err = moneyOrZero(split.TotalPaise); err != nil {
						return Liability{}, LiabilityEvent{}, err
					}
				}
			} else {
				// Without an interest rate, treat the payment as principal reduction bounded by balance.
				p := ev.Amount.Paise()
				if p > loan.Balance.Paise() {
					p = loan.Balance.Paise()
				}
				if ev.PrincipalAmount, err = moneyOrZero(p); err != nil {
					return Liability{}, LiabilityEvent{}, err
				}
				if amountAuto && p < ev.Amount.Paise() {
					if ev.Amount, err = moneyOrZero(p); err != nil {
						return Liability{}, LiabilityEvent{}, err
					}
				}
			}
		}
		var balAfter money.Money
		if ev.BalanceAfter != nil {
			balAfter = *ev.BalanceAfter
		} else {
			if balAfter, err = moneyOrZero(loan.Balance.Paise() - ev.PrincipalAmount.Paise()); err != nil {
				return Liability{}, LiabilityEvent{}, err
			}
			ev.BalanceAfter = &balAfter
		}
		next.Balance = balAfter
		if next.Paid, err = moneyOrZero(loan.Paid.Paise() + ev.Amount.Paise()); err != nil {
			return Liability{}, LiabilityEvent{}, err
		}
		if next.BalanceAsOfMonth == "" || ev.BillingMonth > next.BalanceAsOfMonth {
			next.BalanceAsOfMonth = ev.BillingMonth
		}
		if balAfter.Paise() == 0 && loan.Balance.Paise() > 0 {
			next.Closed = true
			if next.ClosedMonth == "" {
				next.ClosedMonth = ev.BillingMonth
			}
		}

	case "prepayment":
		if ev.Amount.Paise() <= 0 {
			return Liability{}, LiabilityEvent{}, bad("Prepayment amount must be greater than zero.")
		}
		if ev.PrincipalAmount.Paise() == 0 && ev.InterestAmount.Paise() == 0 {
			ev.PrincipalAmount = ev.Amount
		}
		if ev.RecalcMode == "" {
			ev.RecalcMode = "keep_emi"
		}
		var balAfter money.Money
		if ev.BalanceAfter != nil {
			balAfter = *ev.BalanceAfter
		} else {
			if balAfter, err = moneyOrZero(loan.Balance.Paise() - ev.PrincipalAmount.Paise()); err != nil {
				return Liability{}, LiabilityEvent{}, err
			}
			ev.BalanceAfter = &balAfter
		}
		next.Balance = balAfter
		if next.Paid, err = moneyOrZero(loan.Paid.Paise() + ev.Amount.Paise()); err != nil {
			return Liability{}, LiabilityEvent{}, err
		}
		if ev.RecalcMode == "keep_tenure" && ev.EMIAfter == nil && balAfter.Paise() > 0 && loan.InterestRate != nil && loan.EMI.Paise() > 0 {
			preview := plan.PreviewPrepayment(loan.Balance.Paise(), loan.EMI.Paise(), *loan.InterestRate, ev.PrincipalAmount.Paise(), "keep_tenure")
			if preview.NewEMIPaise > 0 {
				computed, err := moneyOrZero(preview.NewEMIPaise)
				if err != nil {
					return Liability{}, LiabilityEvent{}, err
				}
				ev.EMIAfter = &computed
			}
		}
		if ev.EMIAfter != nil && ev.EMIAfter.Paise() > 0 {
			next.EMI = *ev.EMIAfter
		}
		if balAfter.Paise() == 0 {
			next.Closed = true
			if next.ClosedMonth == "" {
				next.ClosedMonth = ev.EffectiveDate[:7]
			}
		}

	case "rate_change":
		if ev.RateAfter == nil {
			return Liability{}, LiabilityEvent{}, bad("New interest rate is required.")
		}
		if ev.RecalcMode == "" {
			ev.RecalcMode = "keep_emi"
		}
		if ev.RecalcMode == "keep_tenure" && ev.EMIAfter == nil && loan.InterestRate != nil && loan.Balance.Paise() > 0 && loan.EMI.Paise() > 0 {
			preview := plan.PreviewRateChange(loan.Balance.Paise(), loan.EMI.Paise(), *loan.InterestRate, *ev.RateAfter, "keep_tenure")
			if preview.NewEMIPaise > 0 {
				computed, err := moneyOrZero(preview.NewEMIPaise)
				if err != nil {
					return Liability{}, LiabilityEvent{}, err
				}
				ev.EMIAfter = &computed
			}
		}
		if ev.BalanceAfter == nil {
			b := loan.Balance
			ev.BalanceAfter = &b
		}
		r := *ev.RateAfter
		next.InterestRate = &r
		if ev.EMIAfter != nil && ev.EMIAfter.Paise() > 0 {
			next.EMI = *ev.EMIAfter
		}

	case "emi_change":
		if ev.EMIAfter == nil || ev.EMIAfter.Paise() <= 0 {
			return Liability{}, LiabilityEvent{}, bad("New monthly EMI must be greater than zero.")
		}
		if ev.RecalcMode == "" {
			ev.RecalcMode = "manual"
		}
		if ev.BalanceAfter == nil {
			b := loan.Balance
			ev.BalanceAfter = &b
		}
		next.EMI = *ev.EMIAfter

	case "closure":
		if ev.PrincipalAmount.Paise() == 0 && ev.Amount.Paise() == 0 {
			ev.PrincipalAmount = loan.Balance
		}
		if ev.Amount.Paise() == 0 {
			if ev.Amount, err = moneyOrZero(ev.PrincipalAmount.Paise() + ev.InterestAmount.Paise()); err != nil {
				return Liability{}, LiabilityEvent{}, err
			}
		}
		zero := money.Zero()
		ev.BalanceAfter = &zero
		next.Balance = zero
		if next.Paid, err = moneyOrZero(loan.Paid.Paise() + ev.Amount.Paise()); err != nil {
			return Liability{}, LiabilityEvent{}, err
		}
		next.Closed = true
		next.ClosedMonth = ev.EffectiveDate[:7]
	}

	return next, ev, nil
}

func reverseLiabilityEventTransition(loan Liability, deleted LiabilityEvent, remaining []LiabilityEvent) (Liability, error) {
	next := loan
	var err error
	switch deleted.EventType {
	case "emi_payment", "prepayment", "closure":
		if next.Balance, err = moneyOrZero(loan.Balance.Paise() + deleted.PrincipalAmount.Paise()); err != nil {
			return Liability{}, err
		}
		if next.Paid, err = moneyOrZero(loan.Paid.Paise() - deleted.Amount.Paise()); err != nil {
			return Liability{}, err
		}
		if deleted.EventType == "closure" || (loan.Closed && next.Balance.Paise() > 0) {
			next.Closed = false
			next.ClosedMonth = ""
		}
		if deleted.EventType == "emi_payment" {
			latestMonth := ""
			for _, ev := range remaining {
				if ev.EventType == "emi_payment" && ev.BillingMonth > latestMonth {
					latestMonth = ev.BillingMonth
				}
			}
			if latestMonth != "" {
				next.BalanceAsOfMonth = latestMonth
			} else if next.BalanceAsOfMonth == deleted.BillingMonth {
				next.BalanceAsOfMonth = ""
			}
			if loan.AutoPay && deleted.EffectiveDate != "" {
				if next.AutoPaySince == "" || deleted.EffectiveDate > next.AutoPaySince {
					next.AutoPaySince = deleted.EffectiveDate
				}
			}
		}
	case "rate_change":
		for _, ev := range remaining {
			if ev.RateAfter != nil && (ev.EventType == "rate_change" || ev.EventType == "emi_payment") {
				r := *ev.RateAfter
				next.InterestRate = &r
				break
			}
		}
	case "emi_change":
		for _, ev := range remaining {
			if ev.EMIAfter != nil && ev.EMIAfter.Paise() > 0 {
				next.EMI = *ev.EMIAfter
				break
			}
		}
	}
	return next, nil
}

func (s *Store) CreateLiabilityEvent(ctx context.Context, userID, liabilityID string, in LiabilityEventInput) (LiabilityEventResult, error) {
	if !ValidID(liabilityID) {
		return LiabilityEventResult{}, missing()
	}
	id, err := newID()
	if err != nil {
		return LiabilityEventResult{}, err
	}
	now := s.clock()
	var result LiabilityEventResult
	err = s.tx(ctx, func(tx pgx.Tx) error {
		loan, err := scanLiability(tx.QueryRow(ctx, `
			SELECT `+liabilityCols+` FROM liabilities WHERE id = $1 AND user_id = $2 FOR UPDATE`, liabilityID, userID))
		if err != nil {
			return err
		}
		nextLoan, ev, err := applyLiabilityEventTransition(loan, in)
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			INSERT INTO liability_events (
				id, user_id, liability_id, event_type, effective_date, billing_month,
				amount, principal_amount, interest_amount,
				rate_after, emi_after, recalc_mode, balance_after, note
			)
			VALUES (
				$1, $2, $3, $4, $5::date, $6,
				$7::numeric, $8::numeric, $9::numeric,
				$10::numeric, $11::numeric, $12, $13::numeric, $14
			)
			RETURNING `+liabilityEventCols,
			id, userID, liabilityID, ev.EventType, ev.EffectiveDate, nullableText(ev.BillingMonth),
			ev.Amount.String(), ev.PrincipalAmount.String(), ev.InterestAmount.String(),
			ev.RateAfter, nullableMoney(ev.EMIAfter), nullableText(ev.RecalcMode), nullableMoney(ev.BalanceAfter), ev.Note)
		savedEvent, err := scanLiabilityEvent(row)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				return conflict("An EMI payment is already logged for " + ev.BillingMonth + ".")
			}
			return err
		}
		updatedLoan, err := scanLiability(tx.QueryRow(ctx, `
			UPDATE liabilities
			SET paid = $3::numeric, balance = $4::numeric, emi = $5::numeric, closed = $6,
				interest_rate = $7::numeric, balance_as_of_month = $8, closed_month = $9,
				updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+liabilityCols,
			liabilityID, userID, nextLoan.Paid.String(), nextLoan.Balance.String(), nextLoan.EMI.String(), nextLoan.Closed,
			nextLoan.InterestRate, nullableText(nextLoan.BalanceAsOfMonth), nullableText(nextLoan.ClosedMonth)))
		if err != nil {
			return err
		}
		prev := loan.Balance
		if err := recordBalance(ctx, tx, userID, "liability", liabilityID, "balance", updatedLoan.Balance, &prev, now, ev.EventType); err != nil {
			return err
		}
		result = LiabilityEventResult{Event: savedEvent, Liability: updatedLoan}
		return nil
	})
	return result, err
}

func (s *Store) DeleteLiabilityEvent(ctx context.Context, userID, liabilityID, eventID string) (Liability, error) {
	if !ValidID(liabilityID) || !ValidID(eventID) {
		return Liability{}, missing()
	}
	now := s.clock()
	var updatedLoan Liability
	err := s.tx(ctx, func(tx pgx.Tx) error {
		loan, err := scanLiability(tx.QueryRow(ctx, `
			SELECT `+liabilityCols+` FROM liabilities WHERE id = $1 AND user_id = $2 FOR UPDATE`, liabilityID, userID))
		if err != nil {
			return err
		}
		deleted, err := scanLiabilityEvent(tx.QueryRow(ctx, `
			DELETE FROM liability_events
			WHERE id = $1 AND liability_id = $2 AND user_id = $3
			RETURNING `+liabilityEventCols, eventID, liabilityID, userID))
		if err != nil {
			return err
		}
		remaining, err := listRows(ctx, tx, `
			SELECT `+liabilityEventCols+`
			FROM liability_events
			WHERE user_id = $1 AND liability_id = $2
			ORDER BY effective_date DESC, created_at DESC, id`,
			[]any{userID, liabilityID}, scanLiabilityEvent)
		if err != nil {
			return err
		}
		nextLoan, err := reverseLiabilityEventTransition(loan, deleted, remaining)
		if err != nil {
			return err
		}
		advanceAutoPaySince := deleted.EventType == "emi_payment" && loan.AutoPay && deleted.EffectiveDate != ""
		updatedLoan, err = scanLiability(tx.QueryRow(ctx, `
			UPDATE liabilities
			SET paid = $3::numeric, balance = $4::numeric, emi = $5::numeric, closed = $6,
				interest_rate = $7::numeric, balance_as_of_month = $8, closed_month = $9,
				auto_pay_since = CASE
					WHEN $10 THEN GREATEST(COALESCE(auto_pay_since, $11::date), $11::date)
					ELSE auto_pay_since
				END,
				updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+liabilityCols,
			liabilityID, userID, nextLoan.Paid.String(), nextLoan.Balance.String(), nextLoan.EMI.String(), nextLoan.Closed,
			nextLoan.InterestRate, nullableText(nextLoan.BalanceAsOfMonth), nullableText(nextLoan.ClosedMonth),
			advanceAutoPaySince, nullableText(deleted.EffectiveDate)))
		if err != nil {
			return err
		}
		prev := loan.Balance
		return recordBalance(ctx, tx, userID, "liability", liabilityID, "balance", updatedLoan.Balance, &prev, now, "event_undo")
	})
	return updatedLoan, err
}
