package store

import (
	"context"

	"github.com/jackc/pgx/v5"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

const (
	positionCols   = `id::text, kind, name, invested::text, current::text, sip::text, created_at, updated_at`
	retirementCols = `id::text, name, balance::text, created_at, updated_at`
	liabilityCols  = `id::text, name, paid::text, balance::text, emi::text, closed,
		loan_type, rate_type, lender, original_principal::text, interest_rate::float8,
		COALESCE(start_month, ''), emi_day, original_tenure_months,
		COALESCE(balance_as_of_month, ''), COALESCE(closed_month, ''),
		prior_emis_paid, prior_principal_paid::text, prior_interest_paid::text,
		auto_pay, COALESCE(to_char(auto_pay_since, 'YYYY-MM-DD'), ''),
		created_at, updated_at`
	liabilityEventCols = `id::text, liability_id::text, event_type, to_char(effective_date, 'YYYY-MM-DD'),
		COALESCE(billing_month, ''), amount::text, principal_amount::text, interest_amount::text,
		rate_after::float8, emi_after::text, COALESCE(recalc_mode, ''), balance_after::text,
		note, created_at, updated_at`
	commitmentCols = `id::text, name, direction, amount::text, cadence, next_due, set_aside::text, active, created_at, updated_at`
	lineCols       = `id::text, grp, name, amount::text, sort, COALESCE(start_month, ''), created_at, updated_at`
	monthCols      = `id::text, month, line_id::text, amount::text, created_at, updated_at`
	cardCols       = `id::text, name, card_limit::text, used::text, due_day, statement_day, min_pay::text, pay_mode, active,
		interest_rate::float8, COALESCE(lender, ''), auto_pay, COALESCE(to_char(auto_pay_since, 'YYYY-MM-DD'), ''),
		created_at, updated_at`
	cardEventCols = `id::text, credit_card_id::text, event_type, to_char(effective_date, 'YYYY-MM-DD'),
		COALESCE(billing_month, ''), amount::text, COALESCE(pay_mode, ''), used_after::text,
		note, created_at, updated_at`
	subscriptionCols = `id::text, name, amount::text, cadence, custom_days, to_char(next_due, 'YYYY-MM-DD'),
		active, auto_pay, COALESCE(to_char(auto_pay_since, 'YYYY-MM-DD'), ''),
		COALESCE(app_tag, ''), COALESCE(paid_via, ''), created_at, updated_at`
	subscriptionPaymentCols = `id::text, subscription_id::text, to_char(paid_on, 'YYYY-MM-DD'), amount::text,
		to_char(period_start, 'YYYY-MM-DD'), note, created_at, updated_at`
	scenarioCols = `id::text, name, pinned, created_at, updated_at`
	spendCols    = `id::text, to_char(spent_on, 'YYYY-MM-DD'), line_id::text, amount::text, note,
		COALESCE(app_tag, ''), COALESCE(paid_via, ''), created_at, updated_at`
)

func scanPosition(row scanner) (Position, error) {
	var item Position
	var invested, current, sip string
	err := row.Scan(&item.ID, &item.Kind, &item.Name, &invested, &current, &sip, &item.CreatedAt, &item.UpdatedAt)
	if noRows(err) {
		return Position{}, missing()
	}
	if err != nil {
		return Position{}, err
	}
	if item.Invested, err = money.Parse(invested); err != nil {
		return Position{}, err
	}
	if item.Current, err = money.Parse(current); err != nil {
		return Position{}, err
	}
	if item.SIP, err = money.Parse(sip); err != nil {
		return Position{}, err
	}
	return item, nil
}

func scanRetirement(row scanner) (Retirement, error) {
	var item Retirement
	var balance string
	err := row.Scan(&item.ID, &item.Name, &balance, &item.CreatedAt, &item.UpdatedAt)
	if noRows(err) {
		return Retirement{}, missing()
	}
	if err != nil {
		return Retirement{}, err
	}
	if item.Balance, err = money.Parse(balance); err != nil {
		return Retirement{}, err
	}
	return item, nil
}

func scanLiability(row scanner) (Liability, error) {
	var item Liability
	var paid, balance, emi, priorPrincipal, priorInterest string
	var origPrincipal *string
	err := row.Scan(
		&item.ID, &item.Name, &paid, &balance, &emi, &item.Closed,
		&item.LoanType, &item.RateType, &item.Lender, &origPrincipal, &item.InterestRate,
		&item.StartMonth, &item.EMIDay, &item.OriginalTenureMonths,
		&item.BalanceAsOfMonth, &item.ClosedMonth,
		&item.PriorEMIsPaid, &priorPrincipal, &priorInterest,
		&item.AutoPay, &item.AutoPaySince,
		&item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return Liability{}, missing()
	}
	if err != nil {
		return Liability{}, err
	}
	if item.Paid, err = money.Parse(paid); err != nil {
		return Liability{}, err
	}
	if item.Balance, err = money.Parse(balance); err != nil {
		return Liability{}, err
	}
	if item.EMI, err = money.Parse(emi); err != nil {
		return Liability{}, err
	}
	if origPrincipal != nil {
		parsed, err := money.Parse(*origPrincipal)
		if err != nil {
			return Liability{}, err
		}
		item.OriginalPrincipal = &parsed
	}
	if item.PriorPrincipalPaid, err = money.Parse(priorPrincipal); err != nil {
		return Liability{}, err
	}
	if item.PriorInterestPaid, err = money.Parse(priorInterest); err != nil {
		return Liability{}, err
	}
	return item, nil
}

func scanLiabilityEvent(row scanner) (LiabilityEvent, error) {
	var item LiabilityEvent
	var amount, principal, interest string
	var emiAfter, balanceAfter *string
	err := row.Scan(
		&item.ID, &item.LiabilityID, &item.EventType, &item.EffectiveDate,
		&item.BillingMonth, &amount, &principal, &interest,
		&item.RateAfter, &emiAfter, &item.RecalcMode, &balanceAfter,
		&item.Note, &item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return LiabilityEvent{}, missing()
	}
	if err != nil {
		return LiabilityEvent{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return LiabilityEvent{}, err
	}
	if item.PrincipalAmount, err = money.Parse(principal); err != nil {
		return LiabilityEvent{}, err
	}
	if item.InterestAmount, err = money.Parse(interest); err != nil {
		return LiabilityEvent{}, err
	}
	if emiAfter != nil {
		parsed, err := money.Parse(*emiAfter)
		if err != nil {
			return LiabilityEvent{}, err
		}
		item.EMIAfter = &parsed
	}
	if balanceAfter != nil {
		parsed, err := money.Parse(*balanceAfter)
		if err != nil {
			return LiabilityEvent{}, err
		}
		item.BalanceAfter = &parsed
	}
	return item, nil
}

func scanCommitment(row scanner) (Commitment, error) {
	var item Commitment
	var amount, setAside string
	err := row.Scan(&item.ID, &item.Name, &item.Direction, &amount, &item.Cadence, &item.NextDue, &setAside, &item.Active, &item.CreatedAt, &item.UpdatedAt)
	if noRows(err) {
		return Commitment{}, missing()
	}
	if err != nil {
		return Commitment{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return Commitment{}, err
	}
	if item.SetAside, err = money.Parse(setAside); err != nil {
		return Commitment{}, err
	}
	return item, nil
}

func scanLine(row scanner) (Line, error) {
	var item Line
	var amount string
	err := row.Scan(&item.ID, &item.Group, &item.Name, &amount, &item.Sort, &item.StartMonth, &item.CreatedAt, &item.UpdatedAt)
	if noRows(err) {
		return Line{}, missing()
	}
	if err != nil {
		return Line{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return Line{}, err
	}
	return item, nil
}

func scanMonth(row scanner) (MonthAmount, error) {
	var item MonthAmount
	var amount string
	err := row.Scan(&item.ID, &item.Month, &item.LineID, &amount, &item.CreatedAt, &item.UpdatedAt)
	if noRows(err) {
		return MonthAmount{}, missing()
	}
	if err != nil {
		return MonthAmount{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return MonthAmount{}, err
	}
	return item, nil
}

func scanCard(row scanner) (CreditCard, error) {
	var item CreditCard
	var limit, used, minPay string
	err := row.Scan(
		&item.ID, &item.Name, &limit, &used, &item.DueDay, &item.StatementDay, &minPay, &item.PayMode, &item.Active,
		&item.InterestRate, &item.Lender, &item.AutoPay, &item.AutoPaySince,
		&item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return CreditCard{}, missing()
	}
	if err != nil {
		return CreditCard{}, err
	}
	if item.Limit, err = money.Parse(limit); err != nil {
		return CreditCard{}, err
	}
	if item.Used, err = money.Parse(used); err != nil {
		return CreditCard{}, err
	}
	if item.MinPay, err = money.Parse(minPay); err != nil {
		return CreditCard{}, err
	}
	return item, nil
}

func scanCardEvent(row scanner) (CreditCardEvent, error) {
	var item CreditCardEvent
	var amount string
	var usedAfter *string
	err := row.Scan(
		&item.ID, &item.CreditCardID, &item.EventType, &item.EffectiveDate,
		&item.BillingMonth, &amount, &item.PayMode, &usedAfter,
		&item.Note, &item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return CreditCardEvent{}, missing()
	}
	if err != nil {
		return CreditCardEvent{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return CreditCardEvent{}, err
	}
	if usedAfter != nil {
		parsed, err := money.Parse(*usedAfter)
		if err != nil {
			return CreditCardEvent{}, err
		}
		item.UsedAfter = &parsed
	}
	return item, nil
}

func scanSubscription(row scanner) (Subscription, error) {
	var item Subscription
	var amount string
	err := row.Scan(
		&item.ID, &item.Name, &amount, &item.Cadence, &item.CustomDays, &item.NextDue,
		&item.Active, &item.AutoPay, &item.AutoPaySince,
		&item.AppTag, &item.PaidVia, &item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return Subscription{}, missing()
	}
	if err != nil {
		return Subscription{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return Subscription{}, err
	}
	return item, nil
}

func scanSubscriptionPayment(row scanner) (SubscriptionPayment, error) {
	var item SubscriptionPayment
	var amount string
	err := row.Scan(
		&item.ID, &item.SubscriptionID, &item.PaidOn, &amount,
		&item.PeriodStart, &item.Note, &item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return SubscriptionPayment{}, missing()
	}
	if err != nil {
		return SubscriptionPayment{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return SubscriptionPayment{}, err
	}
	return item, nil
}

func scanScenario(row scanner) (Scenario, error) {
	var item Scenario
	err := row.Scan(&item.ID, &item.Name, &item.Pinned, &item.CreatedAt, &item.UpdatedAt)
	if noRows(err) {
		return Scenario{}, missing()
	}
	if err != nil {
		return Scenario{}, err
	}
	return item, nil
}

func scanSpend(row scanner) (Spend, error) {
	var item Spend
	var amount string
	err := row.Scan(
		&item.ID, &item.SpentOn, &item.LineID, &amount, &item.Note,
		&item.AppTag, &item.PaidVia, &item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return Spend{}, missing()
	}
	if err != nil {
		return Spend{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return Spend{}, err
	}
	return item, nil
}

func listRows[T any](ctx context.Context, q querier, sql string, args []any, scan func(scanner) (T, error)) ([]T, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func readBatchRows[T any](br pgx.BatchResults, scan func(scanner) (T, error)) ([]T, error) {
	rows, err := br.Query()
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func scanPlacement(row scanner) (Placement, error) {
	var place Placement
	if err := row.Scan(&place.ScenarioID, &place.CommitmentID, &place.Month, &place.CreatedAt); err != nil {
		return Placement{}, err
	}
	return place, nil
}

func pinnedScenarioID(scenarios []Scenario) *string {
	var best *Scenario
	for i := range scenarios {
		item := &scenarios[i]
		if !item.Pinned {
			continue
		}
		if best == nil || item.UpdatedAt.After(best.UpdatedAt) {
			best = item
		}
	}
	if best == nil {
		return nil
	}
	id := best.ID
	return &id
}

func loadBook(ctx context.Context, q bookLoader, userID string) (Book, error) {
	book := emptyBook()

	var batch pgx.Batch
	batch.Queue(`SELECT `+positionCols+` FROM positions WHERE user_id = $1 ORDER BY created_at, id`, userID)
	batch.Queue(`SELECT `+retirementCols+` FROM retirement WHERE user_id = $1 ORDER BY created_at, id`, userID)
	batch.Queue(`SELECT `+liabilityCols+` FROM liabilities WHERE user_id = $1 ORDER BY created_at, id`, userID)
	batch.Queue(`SELECT `+liabilityEventCols+` FROM liability_events WHERE user_id = $1 ORDER BY effective_date DESC, created_at DESC, id`, userID)
	batch.Queue(`SELECT `+commitmentCols+` FROM commitments WHERE user_id = $1 ORDER BY created_at, id`, userID)
	batch.Queue(`SELECT `+lineCols+` FROM template_lines WHERE user_id = $1 ORDER BY sort, created_at, id`, userID)
	batch.Queue(`SELECT `+monthCols+` FROM month_overrides WHERE user_id = $1 ORDER BY month, line_id`, userID)
	batch.Queue(`SELECT `+monthCols+` FROM month_actuals WHERE user_id = $1 ORDER BY month, line_id`, userID)
	batch.Queue(`SELECT `+cardCols+` FROM credit_cards WHERE user_id = $1 ORDER BY created_at, id`, userID)
	batch.Queue(`SELECT `+cardEventCols+` FROM credit_card_events WHERE user_id = $1 ORDER BY effective_date DESC, created_at DESC, id`, userID)
	batch.Queue(`SELECT `+subscriptionCols+` FROM subscriptions WHERE user_id = $1 ORDER BY next_due, created_at, id`, userID)
	batch.Queue(`SELECT `+subscriptionPaymentCols+` FROM subscription_payments WHERE user_id = $1 ORDER BY paid_on DESC, created_at DESC, id`, userID)
	batch.Queue(`SELECT `+scenarioCols+` FROM scenarios WHERE user_id = $1 ORDER BY created_at, id`, userID)
	batch.Queue(`SELECT scenario_id::text, commitment_id::text, month, created_at FROM scenario_placements WHERE user_id = $1 ORDER BY month, commitment_id`, userID)
	batch.Queue(`SELECT `+spendCols+` FROM spends WHERE user_id = $1 ORDER BY spent_on DESC, created_at DESC, id`, userID)

	br := q.SendBatch(ctx, &batch)
	defer br.Close()

	var err error
	if book.Positions, err = readBatchRows(br, scanPosition); err != nil {
		return Book{}, err
	}
	if book.Retirement, err = readBatchRows(br, scanRetirement); err != nil {
		return Book{}, err
	}
	if book.Liabilities, err = readBatchRows(br, scanLiability); err != nil {
		return Book{}, err
	}
	if book.LiabilityEvents, err = readBatchRows(br, scanLiabilityEvent); err != nil {
		return Book{}, err
	}
	if book.Commitments, err = readBatchRows(br, scanCommitment); err != nil {
		return Book{}, err
	}
	if book.Lines, err = readBatchRows(br, scanLine); err != nil {
		return Book{}, err
	}
	if book.Overrides, err = readBatchRows(br, scanMonth); err != nil {
		return Book{}, err
	}
	if book.Paid, err = readBatchRows(br, scanMonth); err != nil {
		return Book{}, err
	}
	// Keep Actuals mirrored for older clients/tests during the Paid rename.
	book.Actuals = append([]MonthAmount(nil), book.Paid...)
	if book.CreditCards, err = readBatchRows(br, scanCard); err != nil {
		return Book{}, err
	}
	if book.CreditCardEvents, err = readBatchRows(br, scanCardEvent); err != nil {
		return Book{}, err
	}
	if book.Subscriptions, err = readBatchRows(br, scanSubscription); err != nil {
		return Book{}, err
	}
	if book.SubscriptionPayments, err = readBatchRows(br, scanSubscriptionPayment); err != nil {
		return Book{}, err
	}
	if book.Scenarios, err = readBatchRows(br, scanScenario); err != nil {
		return Book{}, err
	}
	if book.Placements, err = readBatchRows(br, scanPlacement); err != nil {
		return Book{}, err
	}
	if book.Spends, err = readBatchRows(br, scanSpend); err != nil {
		return Book{}, err
	}
	if err := br.Close(); err != nil {
		return Book{}, err
	}
	if book.Categories, err = loadCategories(ctx, q, userID); err != nil {
		return Book{}, err
	}
	book.PinnedScenarioID = pinnedScenarioID(book.Scenarios)
	return book, nil
}

func (s *Store) Books(ctx context.Context, userID string) (Book, error) {
	now := s.clock()
	var book Book
	err := s.txReadOnly(ctx, func(tx pgx.Tx) error {
		loaded, err := loadBook(ctx, tx, userID)
		if err != nil {
			return err
		}
		book = loaded
		return nil
	})
	if err != nil {
		return Book{}, err
	}
	if len(book.Categories) == 0 {
		if err := s.tx(ctx, func(tx pgx.Tx) error {
			return ensureDefaultCategories(ctx, tx, userID)
		}); err != nil {
			return Book{}, err
		}
		book.Categories, err = loadCategories(ctx, s.pool, userID)
		if err != nil {
			return Book{}, err
		}
	}
	loanIDs := loanAutoPayCandidates(book, plan.TodayIST(now))
	cardIDs := cardAutoPayCandidates(book, plan.TodayIST(now))
	subIDs := subscriptionAutoPayCandidates(book, plan.TodayIST(now))
	if len(loanIDs) == 0 && len(cardIDs) == 0 && len(subIDs) == 0 {
		return book, nil
	}
	return s.postDueAutoPays(ctx, userID, loanIDs, cardIDs, subIDs, now)
}

func (s *Store) Export(ctx context.Context, userID string) (Export, error) {
	var out Export
	err := s.txReadOnly(ctx, func(tx pgx.Tx) error {
		book, err := loadBook(ctx, tx, userID)
		if err != nil {
			return err
		}
		events, err := listEvents(ctx, tx, userID)
		if err != nil {
			return err
		}
		rollups, err := listRollups(ctx, tx, userID)
		if err != nil {
			return err
		}
		out = Export{Book: book, BalanceEvents: events, PeriodRollups: rollups}
		return nil
	})
	return out, err
}
