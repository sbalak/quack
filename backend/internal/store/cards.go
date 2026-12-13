package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

func cardPaymentAmount(card CreditCard) money.Money {
	if card.PayMode == "minimum" {
		if card.MinPay.Paise() <= 0 {
			return card.Used
		}
		if card.MinPay.Paise() < card.Used.Paise() {
			return card.MinPay
		}
		return card.Used
	}
	return card.Used
}

func dueCardAutoPayDates(card CreditCard, events []CreditCardEvent, todayIST string) []autoPayDue {
	if !card.Active || !card.AutoPay || card.DueDay < 1 || card.DueDay > 31 {
		return nil
	}
	if card.Used.Paise() <= 0 {
		return nil
	}
	if card.AutoPaySince == "" || plan.ParseDay(card.AutoPaySince) != nil || plan.ParseDay(todayIST) != nil {
		return nil
	}
	if card.AutoPaySince >= todayIST {
		return nil
	}

	loggedMonths := make(map[string]struct{})
	latestLoggedMonth := ""
	for _, ev := range events {
		if ev.CreditCardID != card.ID || ev.EventType != "payment" || ev.BillingMonth == "" {
			continue
		}
		loggedMonths[ev.BillingMonth] = struct{}{}
		if ev.BillingMonth > latestLoggedMonth {
			latestLoggedMonth = ev.BillingMonth
		}
	}

	startMonth := card.AutoPaySince[:7]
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
			debitDate, err := plan.ClampedDayInMonth(month, card.DueDay)
			if err == nil && debitDate > card.AutoPaySince && debitDate <= todayIST {
				due = append(due, autoPayDue{BillingMonth: month, EffectiveDate: debitDate})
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

func cardAutoPayCandidates(book Book, todayIST string) []string {
	var ids []string
	for _, card := range book.CreditCards {
		if len(dueCardAutoPayDates(card, book.CreditCardEvents, todayIST)) > 0 {
			ids = append(ids, card.ID)
		}
	}
	return ids
}

func applyCardPayment(card CreditCard, in CreditCardEventInput) (CreditCard, CreditCardEvent, error) {
	amount := in.Amount
	if amount.Paise() <= 0 {
		amount = cardPaymentAmount(card)
	}
	if amount.Paise() <= 0 {
		return card, CreditCardEvent{}, bad("Nothing to pay on this card.")
	}
	if amount.Paise() > card.Used.Paise() {
		amount = card.Used
	}
	nextUsedPaise := card.Used.Paise() - amount.Paise()
	nextUsed, err := money.FromPaise(nextUsedPaise)
	if err != nil {
		return card, CreditCardEvent{}, err
	}
	payMode := in.PayMode
	if payMode == "" {
		payMode = card.PayMode
	}
	ev := CreditCardEvent{
		CreditCardID:  card.ID,
		EventType:     "payment",
		EffectiveDate: in.EffectiveDate,
		BillingMonth:  in.BillingMonth,
		Amount:        amount,
		PayMode:       payMode,
		UsedAfter:     &nextUsed,
		Note:          in.Note,
	}
	card.Used = nextUsed
	return card, ev, nil
}

func postDueCardAutoPaysTx(ctx context.Context, tx pgx.Tx, userID, cardID, todayIST string, now time.Time) error {
	card, err := scanCard(tx.QueryRow(ctx, `
		SELECT `+cardCols+`
		FROM credit_cards
		WHERE id = $1 AND user_id = $2
		FOR UPDATE`, cardID, userID))
	if err != nil {
		var stErr *Error
		if errors.As(err, &stErr) && stErr.Status == 404 {
			return nil
		}
		return err
	}
	existingEvents, err := listRows(ctx, tx, `
		SELECT `+cardEventCols+`
		FROM credit_card_events
		WHERE user_id = $1 AND credit_card_id = $2 AND event_type = 'payment'`,
		[]any{userID, cardID}, scanCardEvent)
	if err != nil {
		return err
	}
	dues := dueCardAutoPayDates(card, existingEvents, todayIST)
	if len(dues) == 0 {
		return nil
	}
	current := card
	startUsed := card.Used
	changed := false
	for _, due := range dues {
		if current.Used.Paise() <= 0 {
			break
		}
		nextCard, ev, err := applyCardPayment(current, CreditCardEventInput{
			EventType:     "payment",
			EffectiveDate: due.EffectiveDate,
			BillingMonth:  due.BillingMonth,
			PayMode:       current.PayMode,
			Note:          autoPayNote,
		})
		if err != nil {
			return err
		}
		eventID, err := newID()
		if err != nil {
			return err
		}
		var insertedID string
		err = tx.QueryRow(ctx, `
			INSERT INTO credit_card_events (
				id, user_id, credit_card_id, event_type, effective_date, billing_month,
				amount, pay_mode, used_after, note
			)
			VALUES (
				$1, $2, $3, $4, $5::date, $6,
				$7::numeric, $8, $9::numeric, $10
			)
			ON CONFLICT (user_id, credit_card_id, billing_month)
				WHERE event_type = 'payment' AND billing_month IS NOT NULL
			DO NOTHING
			RETURNING id::text`,
			eventID, userID, cardID, ev.EventType, ev.EffectiveDate, nullableText(ev.BillingMonth),
			ev.Amount.String(), ev.PayMode, nullableMoney(ev.UsedAfter), ev.Note,
		).Scan(&insertedID)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return err
		}
		current = nextCard
		changed = true
	}
	if !changed {
		return nil
	}
	if _, err := tx.Exec(ctx, `
		UPDATE credit_cards SET used = $3::numeric, updated_at = now()
		WHERE id = $1 AND user_id = $2`, cardID, userID, current.Used.String()); err != nil {
		return err
	}
	return recordBalance(ctx, tx, userID, "credit_card", cardID, "used", current.Used, &startUsed, now, "auto_pay")
}

func (s *Store) CreateCardEvent(ctx context.Context, userID, cardID string, in CreditCardEventInput) (CreditCardEventResult, error) {
	if !ValidID(cardID) {
		return CreditCardEventResult{}, missing()
	}
	now := s.clock()
	clean, err := validateCardEventFields(in)
	if err != nil {
		return CreditCardEventResult{}, err
	}
	if clean.BillingMonth == "" {
		clean.BillingMonth = clean.EffectiveDate[:7]
	}
	var out CreditCardEventResult
	err = s.tx(ctx, func(tx pgx.Tx) error {
		card, err := scanCard(tx.QueryRow(ctx, `
			SELECT `+cardCols+` FROM credit_cards WHERE id = $1 AND user_id = $2 FOR UPDATE`, cardID, userID))
		if err != nil {
			return err
		}
		nextCard, ev, err := applyCardPayment(card, clean)
		if err != nil {
			return err
		}
		eventID, err := newID()
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			INSERT INTO credit_card_events (
				id, user_id, credit_card_id, event_type, effective_date, billing_month,
				amount, pay_mode, used_after, note
			)
			VALUES (
				$1, $2, $3, $4, $5::date, $6,
				$7::numeric, $8, $9::numeric, $10
			)
			RETURNING `+cardEventCols,
			eventID, userID, cardID, ev.EventType, ev.EffectiveDate, nullableText(ev.BillingMonth),
			ev.Amount.String(), ev.PayMode, nullableMoney(ev.UsedAfter), ev.Note)
		inserted, err := scanCardEvent(row)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				return conflict("A payment is already logged for " + clean.BillingMonth + ".")
			}
			return err
		}
		updatedCard, err := scanCard(tx.QueryRow(ctx, `
			UPDATE credit_cards SET used = $3::numeric, updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+cardCols, cardID, userID, nextCard.Used.String()))
		if err != nil {
			return err
		}
		if err := recordBalance(ctx, tx, userID, "credit_card", cardID, "used", updatedCard.Used, &card.Used, now, "manual"); err != nil {
			return err
		}
		out = CreditCardEventResult{Event: inserted, Card: updatedCard}
		return nil
	})
	return out, err
}

func (s *Store) DeleteCardEvent(ctx context.Context, userID, cardID, eventID string) (CreditCard, error) {
	if !ValidID(cardID) || !ValidID(eventID) {
		return CreditCard{}, missing()
	}
	now := s.clock()
	var out CreditCard
	err := s.tx(ctx, func(tx pgx.Tx) error {
		card, err := scanCard(tx.QueryRow(ctx, `
			SELECT `+cardCols+` FROM credit_cards WHERE id = $1 AND user_id = $2 FOR UPDATE`, cardID, userID))
		if err != nil {
			return err
		}
		deleted, err := scanCardEvent(tx.QueryRow(ctx, `
			SELECT `+cardEventCols+` FROM credit_card_events
			WHERE id = $1 AND user_id = $2 AND credit_card_id = $3`, eventID, userID, cardID))
		if err != nil {
			return err
		}
		restored := card.Used.Paise() + deleted.Amount.Paise()
		nextUsed, err := money.FromPaise(restored)
		if err != nil {
			return err
		}
		advanceAutoPaySince := card.AutoPay && deleted.EffectiveDate != ""
		row := tx.QueryRow(ctx, `
			UPDATE credit_cards
			SET used = $3::numeric,
				auto_pay_since = CASE
					WHEN $4 THEN GREATEST(COALESCE(auto_pay_since, $5::date), $5::date)
					ELSE auto_pay_since
				END,
				updated_at = now()
			WHERE id = $1 AND user_id = $2
			RETURNING `+cardCols,
			cardID, userID, nextUsed.String(), advanceAutoPaySince, nullableText(deleted.EffectiveDate))
		out, err = scanCard(row)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM credit_card_events WHERE id = $1 AND user_id = $2`, eventID, userID); err != nil {
			return err
		}
		return recordBalance(ctx, tx, userID, "credit_card", cardID, "used", nextUsed, &card.Used, now, "manual")
	})
	return out, err
}
