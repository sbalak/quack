package store

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

func advanceSubscriptionDue(nextDue, cadence string, customDays *int) (string, error) {
	if err := plan.ParseDay(nextDue); err != nil {
		return "", bad("Next due must look like 2026-11-24.")
	}
	parsed, err := time.Parse("2006-01-02", nextDue)
	if err != nil {
		return "", bad("Next due must look like 2026-11-24.")
	}
	switch cadence {
	case "monthly":
		return parsed.AddDate(0, 1, 0).Format("2006-01-02"), nil
	case "quarterly":
		return parsed.AddDate(0, 3, 0).Format("2006-01-02"), nil
	case "half_yearly":
		return parsed.AddDate(0, 6, 0).Format("2006-01-02"), nil
	case "yearly":
		return parsed.AddDate(1, 0, 0).Format("2006-01-02"), nil
	case "custom":
		if customDays == nil || *customDays <= 0 {
			return "", bad("Custom days must be greater than zero for custom cadence.")
		}
		return parsed.AddDate(0, 0, *customDays).Format("2006-01-02"), nil
	default:
		return "", bad("Cadence is invalid.")
	}
}

func subscriptionAutoPayCandidates(book Book, todayIST string) []string {
	var ids []string
	for _, sub := range book.Subscriptions {
		if !sub.Active || !sub.AutoPay || sub.NextDue == "" || sub.AutoPaySince == "" {
			continue
		}
		if sub.NextDue <= sub.AutoPaySince {
			continue
		}
		if sub.NextDue <= todayIST && sub.Amount.Paise() > 0 {
			ids = append(ids, sub.ID)
		}
	}
	return ids
}

func (s *Store) CreateSubscription(ctx context.Context, userID string, in SubscriptionInput) (Subscription, error) {
	now := s.clock()
	clean, err := resolveSubscription(in, nil, now)
	if err != nil {
		return Subscription{}, err
	}
	id, err := newID()
	if err != nil {
		return Subscription{}, err
	}
	var out Subscription
	err = s.tx(ctx, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO subscriptions (
				id, user_id, name, amount, cadence, custom_days, next_due, active,
				auto_pay, auto_pay_since, app_tag, paid_via
			)
			VALUES (
				$1, $2, $3, $4::numeric, $5, $6, $7::date, $8,
				$9, $10::date, $11, $12
			)
			RETURNING `+subscriptionCols,
			id, userID, clean.Name, clean.Amount.String(), clean.Cadence, clean.CustomDays, clean.NextDue, clean.Active,
			clean.AutoPay, nullableText(clean.AutoPaySince), clean.AppTag, clean.PaidVia)
		var scanErr error
		out, scanErr = scanSubscription(row)
		return scanErr
	})
	return out, err
}

func (s *Store) UpdateSubscription(ctx context.Context, userID, id string, in SubscriptionInput) (Subscription, error) {
	if !ValidID(id) {
		return Subscription{}, missing()
	}
	now := s.clock()
	var out Subscription
	err := s.tx(ctx, func(tx pgx.Tx) error {
		existing, err := scanSubscription(tx.QueryRow(ctx, `
			SELECT `+subscriptionCols+` FROM subscriptions WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, userID))
		if err != nil {
			return err
		}
		clean, err := resolveSubscription(in, &existing, now)
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE subscriptions
			SET name = $3, amount = $4::numeric, cadence = $5, custom_days = $6, next_due = $7::date, active = $8,
				auto_pay = $9, auto_pay_since = $10::date, app_tag = $11, paid_via = $12, updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+subscriptionCols,
			id, userID, clean.Name, clean.Amount.String(), clean.Cadence, clean.CustomDays, clean.NextDue, clean.Active,
			clean.AutoPay, nullableText(clean.AutoPaySince), clean.AppTag, clean.PaidVia)
		out, err = scanSubscription(row)
		return err
	})
	return out, err
}

func (s *Store) DeleteSubscription(ctx context.Context, userID, id string) error {
	return s.deleteEntity(ctx, userID, id, "subscription", `DELETE FROM subscriptions WHERE id = $1 AND user_id = $2`)
}

func markSubscriptionPaidTx(ctx context.Context, tx pgx.Tx, userID string, sub Subscription, paidOn string, amount money.Money, note string, now time.Time) (SubscriptionPaymentResult, error) {
	paidOn = strings.TrimSpace(paidOn)
	if paidOn == "" {
		paidOn = plan.TodayIST(now)
	}
	if err := plan.ParseDay(paidOn); err != nil {
		return SubscriptionPaymentResult{}, bad("Paid on must look like 2026-11-24.")
	}
	if amount.Paise() < 0 {
		return SubscriptionPaymentResult{}, bad("Amount cannot be negative.")
	}
	if amount.Paise() == 0 {
		amount = sub.Amount
	}
	note = strings.TrimSpace(note)
	periodStart := sub.NextDue
	nextDue, err := advanceSubscriptionDue(sub.NextDue, sub.Cadence, sub.CustomDays)
	if err != nil {
		return SubscriptionPaymentResult{}, err
	}
	paymentID, err := newID()
	if err != nil {
		return SubscriptionPaymentResult{}, err
	}
	row := tx.QueryRow(ctx, `
		INSERT INTO subscription_payments (
			id, user_id, subscription_id, paid_on, amount, period_start, note
		)
		VALUES ($1, $2, $3, $4::date, $5::numeric, $6::date, $7)
		RETURNING `+subscriptionPaymentCols,
		paymentID, userID, sub.ID, paidOn, amount.String(), periodStart, note)
	payment, err := scanSubscriptionPayment(row)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return SubscriptionPaymentResult{}, conflict("This subscription period is already marked paid.")
		}
		return SubscriptionPaymentResult{}, err
	}
	updated, err := scanSubscription(tx.QueryRow(ctx, `
		UPDATE subscriptions
		SET next_due = $3::date, updated_at = now()
		WHERE id = $1 AND user_id = $2
		RETURNING `+subscriptionCols, sub.ID, userID, nextDue))
	if err != nil {
		return SubscriptionPaymentResult{}, err
	}
	return SubscriptionPaymentResult{Payment: payment, Subscription: updated}, nil
}

func (s *Store) MarkSubscriptionPaid(ctx context.Context, userID, id string, in SubscriptionPaymentInput) (SubscriptionPaymentResult, error) {
	if !ValidID(id) {
		return SubscriptionPaymentResult{}, missing()
	}
	now := s.clock()
	var out SubscriptionPaymentResult
	err := s.tx(ctx, func(tx pgx.Tx) error {
		sub, err := scanSubscription(tx.QueryRow(ctx, `
			SELECT `+subscriptionCols+` FROM subscriptions WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, userID))
		if err != nil {
			return err
		}
		if !sub.Active {
			return bad("This subscription is inactive.")
		}
		result, err := markSubscriptionPaidTx(ctx, tx, userID, sub, in.PaidOn, in.Amount, in.Note, now)
		if err != nil {
			return err
		}
		out = result
		return nil
	})
	return out, err
}

func (s *Store) DeleteSubscriptionPayment(ctx context.Context, userID, subscriptionID, paymentID string) (Subscription, error) {
	if !ValidID(subscriptionID) || !ValidID(paymentID) {
		return Subscription{}, missing()
	}
	var out Subscription
	err := s.tx(ctx, func(tx pgx.Tx) error {
		sub, err := scanSubscription(tx.QueryRow(ctx, `
			SELECT `+subscriptionCols+` FROM subscriptions WHERE id = $1 AND user_id = $2 FOR UPDATE`, subscriptionID, userID))
		if err != nil {
			return err
		}
		payment, err := scanSubscriptionPayment(tx.QueryRow(ctx, `
			SELECT `+subscriptionPaymentCols+` FROM subscription_payments
			WHERE id = $1 AND user_id = $2 AND subscription_id = $3`, paymentID, userID, subscriptionID))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM subscription_payments WHERE id = $1 AND user_id = $2`, paymentID, userID); err != nil {
			return err
		}
		// Restore next due to the undone period when it was the latest period.
		nextDue := sub.NextDue
		if payment.PeriodStart != "" && (sub.NextDue == "" || payment.PeriodStart < sub.NextDue) {
			nextDue = payment.PeriodStart
		}
		advanceAutoPaySince := sub.AutoPay && payment.PaidOn != ""
		row := tx.QueryRow(ctx, `
			UPDATE subscriptions
			SET next_due = $3::date,
				auto_pay_since = CASE
					WHEN $4 THEN GREATEST(COALESCE(auto_pay_since, $5::date), $5::date)
					ELSE auto_pay_since
				END,
				updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+subscriptionCols,
			subscriptionID, userID, nextDue, advanceAutoPaySince, nullableText(payment.PaidOn))
		out, err = scanSubscription(row)
		return err
	})
	return out, err
}

func postDueSubscriptionAutoPaysTx(ctx context.Context, tx pgx.Tx, userID, subID, todayIST string, now time.Time) error {
	sub, err := scanSubscription(tx.QueryRow(ctx, `
		SELECT `+subscriptionCols+`
		FROM subscriptions
		WHERE id = $1 AND user_id = $2
		FOR UPDATE`, subID, userID))
	if err != nil {
		var stErr *Error
		if errors.As(err, &stErr) && stErr.Status == 404 {
			return nil
		}
		return err
	}
	if !sub.Active || !sub.AutoPay || sub.Amount.Paise() <= 0 || sub.AutoPaySince == "" {
		return nil
	}
	// Catch up multiple due periods without infinite loops.
	for steps := 0; steps < 36; steps++ {
		if sub.NextDue == "" || sub.NextDue <= sub.AutoPaySince || sub.NextDue > todayIST {
			return nil
		}
		result, err := markSubscriptionPaidTx(ctx, tx, userID, sub, sub.NextDue, sub.Amount, autoPayNote, now)
		if err != nil {
			var stErr *Error
			if errors.As(err, &stErr) && stErr.Status == 409 {
				// Already paid for this period; stop to avoid spinning.
				return nil
			}
			return err
		}
		sub = result.Subscription
	}
	return nil
}
