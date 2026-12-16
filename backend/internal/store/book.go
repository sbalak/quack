package store

import (
	"context"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

const (
	positionCols = `LOWER(CONVERT(varchar(36), id)), kind, name, invested, [current], sip, status, created_at, updated_at`
	savingsCols  = `LOWER(CONVERT(varchar(36), id)), kind, name, institution, branch, ifsc, account_ref, holder_name, nominee,
		principal, installment, installment_day, deposited, [current], rate,
		compounding, payout, CONVERT(char(10), start_date, 23), tenure_months,
		COALESCE(CONVERT(char(10), maturity_date, 23), ''), maturity_amount,
		tax_saver, senior_citizen, auto_renew, status,
		COALESCE(LOWER(CONVERT(varchar(36), renewed_from_id)), ''),
		COALESCE(CONVERT(char(10), closed_on, 23), ''),
		note, created_at, updated_at`
	wealthEventCols = `LOWER(CONVERT(varchar(36), id)), entity_type, LOWER(CONVERT(varchar(36), entity_id)), event_type,
		CONVERT(char(10), effective_date, 23), amount, balance_after, rate_after,
		COALESCE(CONVERT(char(10), maturity_date_after, 23), ''),
		COALESCE(LOWER(CONVERT(varchar(36), opened_savings_id)), ''),
		note, created_at, updated_at`
	retirementCols = `LOWER(CONVERT(varchar(36), id)), name, balance, created_at, updated_at`
	liabilityCols  = `LOWER(CONVERT(varchar(36), id)), name, paid, balance, emi, closed,
		loan_type, rate_type, lender, original_principal, interest_rate,
		COALESCE(start_month, ''), emi_day, original_tenure_months,
		COALESCE(balance_as_of_month, ''), COALESCE(closed_month, ''),
		prior_emis_paid, prior_principal_paid, prior_interest_paid,
		auto_pay, COALESCE(CONVERT(char(10), auto_pay_since, 23), ''),
		created_at, updated_at`
	liabilityEventCols = `LOWER(CONVERT(varchar(36), id)), LOWER(CONVERT(varchar(36), liability_id)), event_type, CONVERT(char(10), effective_date, 23),
		COALESCE(billing_month, ''), amount, principal_amount, interest_amount,
		rate_after, emi_after, COALESCE(recalc_mode, ''), balance_after,
		note, created_at, updated_at`
	commitmentCols = `LOWER(CONVERT(varchar(36), id)), name, direction, amount, cadence, next_due, set_aside, active, created_at, updated_at`
	lineCols       = `LOWER(CONVERT(varchar(36), id)), grp, name, amount, sort, COALESCE(start_month, ''), created_at, updated_at`
	monthCols      = `LOWER(CONVERT(varchar(36), id)), month, LOWER(CONVERT(varchar(36), line_id)), amount, created_at, updated_at`
	cardCols       = `LOWER(CONVERT(varchar(36), id)), name, card_limit, used, due_day, statement_day, min_pay, pay_mode, active,
		interest_rate, COALESCE(lender, ''), auto_pay, COALESCE(CONVERT(char(10), auto_pay_since, 23), ''),
		created_at, updated_at`
	cardEventCols = `LOWER(CONVERT(varchar(36), id)), LOWER(CONVERT(varchar(36), credit_card_id)), event_type, CONVERT(char(10), effective_date, 23),
		COALESCE(billing_month, ''), amount, COALESCE(pay_mode, ''), used_after,
		note, created_at, updated_at`
	subscriptionCols = `LOWER(CONVERT(varchar(36), id)), name, amount, cadence, custom_days, CONVERT(char(10), next_due, 23),
		active, auto_pay, COALESCE(CONVERT(char(10), auto_pay_since, 23), ''),
		COALESCE(app_tag, ''), COALESCE(paid_via, ''), created_at, updated_at`
	subscriptionPaymentCols = `LOWER(CONVERT(varchar(36), id)), LOWER(CONVERT(varchar(36), subscription_id)), CONVERT(char(10), paid_on, 23), amount,
		CONVERT(char(10), period_start, 23), note, created_at, updated_at`
	scenarioCols = `LOWER(CONVERT(varchar(36), id)), name, pinned, created_at, updated_at`
	spendCols    = `LOWER(CONVERT(varchar(36), id)), CONVERT(char(10), spent_on, 23), LOWER(CONVERT(varchar(36), line_id)), amount, note,
		COALESCE(app_tag, ''), COALESCE(paid_via, ''), created_at, updated_at`
)

func scanPosition(row scanner) (Position, error) {
	var item Position
	var invested, current, sip string
	err := row.Scan(&item.ID, &item.Kind, &item.Name, &invested, &current, &sip, &item.Status, &item.CreatedAt, &item.UpdatedAt)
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
	if item.Status == "" {
		item.Status = "active"
	}
	return item, nil
}

func scanSavings(row scanner) (SavingsAccount, error) {
	var item SavingsAccount
	var principal, installment, deposited, current string
	var maturityAmount *string
	err := row.Scan(
		&item.ID, &item.Kind, &item.Name, &item.Institution, &item.Branch, &item.IFSC, &item.AccountRef, &item.HolderName, &item.Nominee,
		&principal, &installment, &item.InstallmentDay, &deposited, &current, &item.Rate,
		&item.Compounding, &item.Payout, &item.StartDate, &item.TenureMonths,
		&item.MaturityDate, &maturityAmount,
		&item.TaxSaver, &item.SeniorCitizen, &item.AutoRenew, &item.Status,
		&item.RenewedFromID, &item.ClosedOn, &item.Note, &item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return SavingsAccount{}, missing()
	}
	if err != nil {
		return SavingsAccount{}, err
	}
	if item.Principal, err = money.Parse(principal); err != nil {
		return SavingsAccount{}, err
	}
	if item.Installment, err = money.Parse(installment); err != nil {
		return SavingsAccount{}, err
	}
	if item.Deposited, err = money.Parse(deposited); err != nil {
		return SavingsAccount{}, err
	}
	if item.Current, err = money.Parse(current); err != nil {
		return SavingsAccount{}, err
	}
	if maturityAmount != nil {
		parsed, err := money.Parse(*maturityAmount)
		if err != nil {
			return SavingsAccount{}, err
		}
		item.MaturityAmount = &parsed
	}
	if item.Status == "" {
		item.Status = "active"
	}
	return item, nil
}

func scanWealthEvent(row scanner) (WealthEvent, error) {
	var item WealthEvent
	var amount, balance string
	err := row.Scan(
		&item.ID, &item.EntityType, &item.EntityID, &item.EventType, &item.EffectiveDate,
		&amount, &balance, &item.RateAfter, &item.MaturityDateAfter, &item.OpenedSavingsID,
		&item.Note, &item.CreatedAt, &item.UpdatedAt,
	)
	if noRows(err) {
		return WealthEvent{}, missing()
	}
	if err != nil {
		return WealthEvent{}, err
	}
	if item.Amount, err = money.Parse(amount); err != nil {
		return WealthEvent{}, err
	}
	if item.BalanceAfter, err = money.Parse(balance); err != nil {
		return WealthEvent{}, err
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

func loadBook(ctx context.Context, q bookLoader, userID, today string) (Book, error) {
	book := emptyBook()
	args := []any{userID}
	var err error
	if book.Positions, err = listRows(ctx, q, `SELECT `+positionCols+` FROM positions WHERE user_id = ? ORDER BY created_at, id`, args, scanPosition); err != nil {
		return Book{}, err
	}
	if book.Savings, err = listRows(ctx, q, `SELECT `+savingsCols+` FROM savings_accounts WHERE user_id = ? ORDER BY created_at, id`, args, scanSavings); err != nil {
		return Book{}, err
	}
	if book.WealthEvents, err = listRows(ctx, q, `SELECT `+wealthEventCols+` FROM wealth_events WHERE user_id = ? ORDER BY effective_date DESC, created_at DESC, id`, args, scanWealthEvent); err != nil {
		return Book{}, err
	}
	if book.Retirement, err = listRows(ctx, q, `SELECT `+retirementCols+` FROM retirement WHERE user_id = ? ORDER BY created_at, id`, args, scanRetirement); err != nil {
		return Book{}, err
	}
	if book.Liabilities, err = listRows(ctx, q, `SELECT `+liabilityCols+` FROM liabilities WHERE user_id = ? ORDER BY created_at, id`, args, scanLiability); err != nil {
		return Book{}, err
	}
	if book.LiabilityEvents, err = listRows(ctx, q, `SELECT `+liabilityEventCols+` FROM liability_events WHERE user_id = ? ORDER BY effective_date DESC, created_at DESC, id`, args, scanLiabilityEvent); err != nil {
		return Book{}, err
	}
	if book.Commitments, err = listRows(ctx, q, `SELECT `+commitmentCols+` FROM commitments WHERE user_id = ? ORDER BY created_at, id`, args, scanCommitment); err != nil {
		return Book{}, err
	}
	if book.Lines, err = listRows(ctx, q, `SELECT `+lineCols+` FROM template_lines WHERE user_id = ? ORDER BY sort, created_at, id`, args, scanLine); err != nil {
		return Book{}, err
	}
	if book.Overrides, err = listRows(ctx, q, `SELECT `+monthCols+` FROM month_overrides WHERE user_id = ? ORDER BY month, line_id`, args, scanMonth); err != nil {
		return Book{}, err
	}
	if book.Paid, err = listRows(ctx, q, `SELECT `+monthCols+` FROM month_actuals WHERE user_id = ? ORDER BY month, line_id`, args, scanMonth); err != nil {
		return Book{}, err
	}
	// Keep Actuals mirrored for older clients/tests during the Paid rename.
	book.Actuals = append([]MonthAmount(nil), book.Paid...)
	if book.CreditCards, err = listRows(ctx, q, `SELECT `+cardCols+` FROM credit_cards WHERE user_id = ? ORDER BY created_at, id`, args, scanCard); err != nil {
		return Book{}, err
	}
	if book.CreditCardEvents, err = listRows(ctx, q, `SELECT `+cardEventCols+` FROM credit_card_events WHERE user_id = ? ORDER BY effective_date DESC, created_at DESC, id`, args, scanCardEvent); err != nil {
		return Book{}, err
	}
	if book.Subscriptions, err = listRows(ctx, q, `SELECT `+subscriptionCols+` FROM subscriptions WHERE user_id = ? ORDER BY next_due, created_at, id`, args, scanSubscription); err != nil {
		return Book{}, err
	}
	if book.SubscriptionPayments, err = listRows(ctx, q, `SELECT `+subscriptionPaymentCols+` FROM subscription_payments WHERE user_id = ? ORDER BY paid_on DESC, created_at DESC, id`, args, scanSubscriptionPayment); err != nil {
		return Book{}, err
	}
	if book.Scenarios, err = listRows(ctx, q, `SELECT `+scenarioCols+` FROM scenarios WHERE user_id = ? ORDER BY created_at, id`, args, scanScenario); err != nil {
		return Book{}, err
	}
	if book.Placements, err = listRows(ctx, q, `SELECT LOWER(CONVERT(varchar(36), scenario_id)), LOWER(CONVERT(varchar(36), commitment_id)), month, created_at FROM scenario_placements WHERE user_id = ? ORDER BY month, commitment_id`, args, scanPlacement); err != nil {
		return Book{}, err
	}
	if book.Spends, err = listRows(ctx, q, `SELECT `+spendCols+` FROM spends WHERE user_id = ? ORDER BY spent_on DESC, created_at DESC, id`, args, scanSpend); err != nil {
		return Book{}, err
	}
	if book.Categories, err = loadCategories(ctx, q, userID); err != nil {
		return Book{}, err
	}
	book.PinnedScenarioID = pinnedScenarioID(book.Scenarios)
	labels := map[string]wealthName{}
	for _, item := range book.Positions {
		labels[wealthKey("position", item.ID)] = wealthName{Name: item.Name, Kind: item.Kind}
	}
	for _, item := range book.Retirement {
		labels[wealthKey("retirement", item.ID)] = wealthName{Name: item.Name, Kind: "retirement"}
	}
	for _, item := range book.Savings {
		labels[wealthKey("savings", item.ID)] = wealthName{Name: item.Name, Kind: item.Kind}
	}
	timeline, err := BuildWealthTimeline(synthesizeUntouched(book.WealthEvents, book.Positions, book.Retirement, book.Savings, today), labels, today)
	if err != nil {
		return Book{}, err
	}
	book.WealthTimeline = timeline
	return book, nil
}

func (s *Store) Books(ctx context.Context, userID string) (Book, error) {
	now := s.clock()
	var book Book
	err := s.txReadOnly(ctx, func(tx sqlTx) error {
		loaded, err := loadBook(ctx, tx, userID, plan.TodayIST(now))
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
		if err := s.tx(ctx, func(tx sqlTx) error {
			return ensureDefaultCategories(ctx, tx, userID)
		}); err != nil {
			return Book{}, err
		}
		book.Categories, err = loadCategories(ctx, s.pool, userID)
		if err != nil {
			return Book{}, err
		}
	}
	if bookNeedsSampleExpenses(book) {
		if err := s.applySampleExpenses(ctx, userID); err != nil {
			return Book{}, err
		}
		err = s.txReadOnly(ctx, func(tx sqlTx) error {
			loaded, err := loadBook(ctx, tx, userID, plan.TodayIST(now))
			if err != nil {
				return err
			}
			book = loaded
			return nil
		})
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
	err := s.txReadOnly(ctx, func(tx sqlTx) error {
		book, err := loadBook(ctx, tx, userID, plan.TodayIST(s.clock()))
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
