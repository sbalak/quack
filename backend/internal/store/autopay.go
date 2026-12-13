package store

import (
	"context"
	"errors"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	"quack/server/internal/plan"
)

const autoPayNote = "Auto-pay"

type autoPayDue struct {
	BillingMonth  string
	EffectiveDate string
}

// dueAutoPayDates returns chronological unlogged EMI billing months whose clamped IST debit date
// satisfies debitDate > loan.AutoPaySince && debitDate <= todayIST.
func dueAutoPayDates(loan Liability, events []LiabilityEvent, todayIST string) []autoPayDue {
	if loan.Closed || !loan.AutoPay || loan.EMIDay == nil {
		return nil
	}
	day := *loan.EMIDay
	if day < 1 || day > 31 {
		return nil
	}
	if loan.Balance.Paise() <= 0 || loan.EMI.Paise() <= 0 {
		return nil
	}
	if loan.AutoPaySince == "" || plan.ParseDay(loan.AutoPaySince) != nil || plan.ParseDay(todayIST) != nil {
		return nil
	}
	if loan.AutoPaySince >= todayIST {
		return nil
	}
	if loan.InterestRate != nil {
		split := plan.SplitEMI(loan.Balance.Paise(), loan.EMI.Paise(), *loan.InterestRate)
		if split.NegativeAmortization || split.PrincipalPaise <= 0 {
			return nil
		}
	}

	loggedMonths := make(map[string]struct{})
	latestLoggedMonth := ""
	for _, ev := range events {
		if ev.LiabilityID != loan.ID || ev.EventType != "emi_payment" || ev.BillingMonth == "" {
			continue
		}
		loggedMonths[ev.BillingMonth] = struct{}{}
		if ev.BillingMonth > latestLoggedMonth {
			latestLoggedMonth = ev.BillingMonth
		}
	}

	startMonth := loan.AutoPaySince[:7]
	if loan.StartMonth != "" && loan.StartMonth > startMonth {
		startMonth = loan.StartMonth
	}
	if latestLoggedMonth != "" {
		if afterLogged, err := plan.ShiftMonth(latestLoggedMonth, 1); err == nil && afterLogged > startMonth {
			startMonth = afterLogged
		}
	}

	todayMonth := todayIST[:7]
	if startMonth > todayMonth {
		return nil
	}

	var due []autoPayDue
	month := startMonth
	for steps := 0; steps < plan.MaxLoanMonths && month <= todayMonth; steps++ {
		if _, exists := loggedMonths[month]; !exists {
			debitDate, err := plan.ClampedDayInMonth(month, day)
			if err == nil && debitDate > loan.AutoPaySince && debitDate <= todayIST {
				due = append(due, autoPayDue{
					BillingMonth:  month,
					EffectiveDate: debitDate,
				})
			}
		}
		nextMonth, err := plan.ShiftMonth(month, 1)
		if err != nil {
			break
		}
		month = nextMonth
	}
	return due
}

func loanAutoPayCandidates(book Book, todayIST string) []string {
	var ids []string
	for _, loan := range book.Liabilities {
		if len(dueAutoPayDates(loan, book.LiabilityEvents, todayIST)) > 0 {
			ids = append(ids, loan.ID)
		}
	}
	return ids
}

// applyAutoPayStep computes one auto-pay EMI transition, skipping negative amortization or already-paid loans.
func applyAutoPayStep(loan Liability, due autoPayDue) (Liability, LiabilityEvent, bool, error) {
	if loan.Closed || loan.Balance.Paise() <= 0 || loan.EMI.Paise() <= 0 {
		return loan, LiabilityEvent{}, false, nil
	}
	if loan.InterestRate != nil {
		split := plan.SplitEMI(loan.Balance.Paise(), loan.EMI.Paise(), *loan.InterestRate)
		if split.NegativeAmortization || split.PrincipalPaise <= 0 {
			return loan, LiabilityEvent{}, false, nil
		}
	}
	nextLoan, ev, err := applyLiabilityEventTransition(loan, LiabilityEventInput{
		EventType:     "emi_payment",
		EffectiveDate: due.EffectiveDate,
		BillingMonth:  due.BillingMonth,
		Note:          autoPayNote,
	})
	if err != nil {
		return loan, LiabilityEvent{}, false, err
	}
	return nextLoan, ev, true, nil
}

func (s *Store) postDueAutoPays(ctx context.Context, userID string, loanIDs, cardIDs, subIDs []string, now time.Time) (Book, error) {
	ids := append([]string(nil), loanIDs...)
	sort.Strings(ids)
	todayIST := plan.TodayIST(now)

	var updated Book
	err := s.tx(ctx, func(tx pgx.Tx) error {
		for _, loanID := range ids {
			loan, err := scanLiability(tx.QueryRow(ctx, `
				SELECT `+liabilityCols+`
				FROM liabilities
				WHERE id = $1 AND user_id = $2
				FOR UPDATE`, loanID, userID))
			if err != nil {
				var stErr *Error
				if errors.As(err, &stErr) && stErr.Status == 404 {
					continue
				}
				return err
			}

			existingEvents, err := listRows(ctx, tx, `
				SELECT `+liabilityEventCols+`
				FROM liability_events
				WHERE user_id = $1 AND liability_id = $2 AND event_type = 'emi_payment'`,
				[]any{userID, loanID}, scanLiabilityEvent)
			if err != nil {
				return err
			}

			dues := dueAutoPayDates(loan, existingEvents, todayIST)
			if len(dues) == 0 {
				continue
			}

			current := loan
			startBalance := loan.Balance
			changed := false

			for _, due := range dues {
				nextLoan, ev, ok, err := applyAutoPayStep(current, due)
				if err != nil {
					return err
				}
				if !ok {
					break
				}
				eventID, err := newID()
				if err != nil {
					return err
				}
				var insertedID string
				err = tx.QueryRow(ctx, `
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
					ON CONFLICT (user_id, liability_id, billing_month)
						WHERE event_type = 'emi_payment' AND billing_month IS NOT NULL
					DO NOTHING
					RETURNING id::text`,
					eventID, userID, loanID, ev.EventType, ev.EffectiveDate, nullableText(ev.BillingMonth),
					ev.Amount.String(), ev.PrincipalAmount.String(), ev.InterestAmount.String(),
					ev.RateAfter, nullableMoney(ev.EMIAfter), nullableText(ev.RecalcMode), nullableMoney(ev.BalanceAfter), ev.Note,
				).Scan(&insertedID)
				if errors.Is(err, pgx.ErrNoRows) {
					continue
				}
				if err != nil {
					return err
				}

				current = nextLoan
				changed = true
				if current.Closed || current.Balance.Paise() == 0 {
					break
				}
			}

			if changed {
				if _, err := tx.Exec(ctx, `
					UPDATE liabilities
					SET paid = $3::numeric, balance = $4::numeric, emi = $5::numeric, closed = $6,
						interest_rate = $7::numeric, balance_as_of_month = $8, closed_month = $9,
						updated_at = now()
					WHERE id = $1 AND user_id = $2`,
					loanID, userID, current.Paid.String(), current.Balance.String(), current.EMI.String(), current.Closed,
					current.InterestRate, nullableText(current.BalanceAsOfMonth), nullableText(current.ClosedMonth)); err != nil {
					return err
				}
				if err := recordBalance(ctx, tx, userID, "liability", loanID, "balance", current.Balance, &startBalance, now, "auto_pay"); err != nil {
					return err
				}
			}
		}

		cardIDsSorted := append([]string(nil), cardIDs...)
		sort.Strings(cardIDsSorted)
		for _, cardID := range cardIDsSorted {
			if err := postDueCardAutoPaysTx(ctx, tx, userID, cardID, todayIST, now); err != nil {
				return err
			}
		}

		subIDsSorted := append([]string(nil), subIDs...)
		sort.Strings(subIDsSorted)
		for _, subID := range subIDsSorted {
			if err := postDueSubscriptionAutoPaysTx(ctx, tx, userID, subID, todayIST, now); err != nil {
				return err
			}
		}

		loaded, err := loadBook(ctx, tx, userID)
		if err != nil {
			return err
		}
		updated = loaded
		return nil
	})
	return updated, err
}
