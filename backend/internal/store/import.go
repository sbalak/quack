package store

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"quack/server/internal/plan"
)

// Import saves a book once per user. A second call returns 409.
// Legacy integer ids are remapped to uuids; overrides, actuals, placements, and spends follow the new ids.
func (s *Store) Import(ctx context.Context, userID string, book ImportBook) (Book, error) {
	prepared, err := prepareImport(book, s.clock())
	if err != nil {
		return Book{}, err
	}
	err = s.tx(ctx, func(tx pgx.Tx) error {
		var importedAt *time.Time
		if err := tx.QueryRow(ctx, `SELECT imported_at FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&importedAt); err != nil {
			return err
		}
		if importedAt != nil {
			return conflict("This book was already imported.")
		}
		if err := prepared.insert(ctx, tx, userID); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE users SET imported_at = now(), updated_at = now() WHERE id = $1 AND imported_at IS NULL`, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return conflict("This book was already imported.")
		}
		return nil
	})
	if err != nil {
		return Book{}, err
	}
	return s.Books(ctx, userID)
}

type importPlan struct {
	positions   []PositionInput
	retirement  []RetirementInput
	liabilities     []resolvedLiability
	liabilityEvents []LiabilityEventInput
	commitments []CommitmentInput
	lines       []LineInput
	overrides   []resolvedMonth
	actuals       []resolvedMonth
	cards         []resolvedCard
	subscriptions []resolvedSubscriptionRow
	scenarios     []ScenarioInput
	placements    []resolvedPlacement
	spends        []resolvedSpend
	pinned        string
	hasPinned     bool
}

type resolvedMonth struct {
	lineID string
	month  string
	amount string
}

type resolvedPlacement struct {
	scenarioID   string
	commitmentID string
	month        string
}

type resolvedSpend struct {
	spentOn string
	lineID  *string
	amount  string
	note    string
	appTag  string
	paidVia string
}

type resolvedSubscriptionRow struct {
	ID         string
	Name       string
	Amount     string
	Cadence    string
	CustomDays *int
	NextDue    string
	Active     bool
	AutoPay    bool
	AutoPaySince string
	AppTag     string
	PaidVia    string
}

func prepareImport(book ImportBook, now time.Time) (importPlan, error) {
	var planOut importPlan
	positionIDs, err := takeIDs("Position", pluck(len(book.Positions), func(i int) string { return book.Positions[i].ID }))
	if err != nil {
		return planOut, err
	}
	retirementIDs, err := takeIDs("Retirement account", pluck(len(book.Retirement), func(i int) string { return book.Retirement[i].ID }))
	if err != nil {
		return planOut, err
	}
	liabilityIDs, err := takeIDs("Liability", pluck(len(book.Liabilities), func(i int) string { return book.Liabilities[i].ID }))
	if err != nil {
		return planOut, err
	}
	commitmentIDs, err := takeIDs("Commitment", pluck(len(book.Commitments), func(i int) string { return book.Commitments[i].ID }))
	if err != nil {
		return planOut, err
	}
	lineIDs, err := takeIDs("Line", pluck(len(book.Lines), func(i int) string { return book.Lines[i].ID }))
	if err != nil {
		return planOut, err
	}
	cardIDs, err := takeIDs("Credit card", pluck(len(book.CreditCards), func(i int) string { return book.CreditCards[i].ID }))
	if err != nil {
		return planOut, err
	}
	scenarioIDs, err := takeIDs("Scenario", pluck(len(book.Scenarios), func(i int) string { return book.Scenarios[i].ID }))
	if err != nil {
		return planOut, err
	}

	for _, row := range book.Positions {
		cleaned, err := validatePosition(row)
		if err != nil {
			return planOut, err
		}
		cleaned.ID = positionIDs[strings.TrimSpace(row.ID)]
		planOut.positions = append(planOut.positions, cleaned)
	}
	for _, row := range book.Retirement {
		cleaned, err := validateRetirement(row)
		if err != nil {
			return planOut, err
		}
		cleaned.ID = retirementIDs[strings.TrimSpace(row.ID)]
		planOut.retirement = append(planOut.retirement, cleaned)
	}
	for _, row := range book.Liabilities {
		cleaned, err := resolveLiability(row, nil, now)
		if err != nil {
			return planOut, err
		}
		cleaned.ID = liabilityIDs[strings.TrimSpace(row.ID)]
		planOut.liabilities = append(planOut.liabilities, cleaned)
	}
	for _, row := range book.LiabilityEvents {
		mappedLoanID, ok := liabilityIDs[strings.TrimSpace(row.LiabilityID)]
		if !ok {
			return planOut, bad("A liability event refers to a liability that is not in this import.")
		}
		cleaned, err := validateLiabilityEventFields(row)
		if err != nil {
			return planOut, err
		}
		eventID, err := newID()
		if err != nil {
			return planOut, err
		}
		cleaned.ID = eventID
		cleaned.LiabilityID = mappedLoanID
		planOut.liabilityEvents = append(planOut.liabilityEvents, cleaned)
	}
	for _, row := range book.Commitments {
		cleaned, err := validateCommitment(row)
		if err != nil {
			return planOut, err
		}
		cleaned.ID = commitmentIDs[strings.TrimSpace(row.ID)]
		planOut.commitments = append(planOut.commitments, cleaned)
	}
	for _, row := range book.Lines {
		cleaned, err := validateLine(row)
		if err != nil {
			return planOut, err
		}
		cleaned.ID = lineIDs[strings.TrimSpace(row.ID)]
		planOut.lines = append(planOut.lines, cleaned)
	}
	for _, row := range book.CreditCards {
		cleaned, err := resolveCard(row, nil, now)
		if err != nil {
			return planOut, err
		}
		cleaned.ID = cardIDs[strings.TrimSpace(row.ID)]
		planOut.cards = append(planOut.cards, cleaned)
	}
	subscriptionIDs, err := takeIDs("Subscription", pluck(len(book.Subscriptions), func(i int) string { return book.Subscriptions[i].ID }))
	if err != nil {
		return planOut, err
	}
	for _, row := range book.Subscriptions {
		cleaned, err := resolveSubscription(row, nil, now)
		if err != nil {
			return planOut, err
		}
		planOut.subscriptions = append(planOut.subscriptions, resolvedSubscriptionRow{
			ID: subscriptionIDs[strings.TrimSpace(row.ID)],
			Name: cleaned.Name, Amount: cleaned.Amount.String(), Cadence: cleaned.Cadence,
			CustomDays: cleaned.CustomDays, NextDue: cleaned.NextDue, Active: cleaned.Active,
			AutoPay: cleaned.AutoPay, AutoPaySince: cleaned.AutoPaySince,
			AppTag: cleaned.AppTag, PaidVia: cleaned.PaidVia,
		})
	}
	for _, row := range book.Scenarios {
		cleaned, err := validateScenario(row)
		if err != nil {
			return planOut, err
		}
		cleaned.ID = scenarioIDs[strings.TrimSpace(row.ID)]
		planOut.scenarios = append(planOut.scenarios, cleaned)
	}
	seenMonth := map[string]struct{}{}
	for _, row := range book.Overrides {
		resolved, err := resolveMonth(row, lineIDs, "override")
		if err != nil {
			return planOut, err
		}
		if err := markMonth(seenMonth, resolved, "override"); err != nil {
			return planOut, err
		}
		planOut.overrides = append(planOut.overrides, resolved)
	}
	seenMonth = map[string]struct{}{}
	paidRows := append([]monthImport(nil), book.Paid...)
	paidRows = append(paidRows, book.Actuals...)
	for _, row := range paidRows {
		resolved, err := resolveMonth(row, lineIDs, "paid")
		if err != nil {
			return planOut, err
		}
		key := resolved.lineID + "\x00" + resolved.month
		if _, exists := seenMonth[key]; exists {
			continue // paid wins over duplicate legacy actuals
		}
		seenMonth[key] = struct{}{}
		planOut.actuals = append(planOut.actuals, resolved)
	}
	for _, row := range book.Placements {
		scenarioID, ok := scenarioIDs[strings.TrimSpace(row.ScenarioID)]
		if !ok {
			return planOut, bad("A placement refers to a scenario that is not in this import.")
		}
		commitmentID, ok := commitmentIDs[strings.TrimSpace(row.CommitmentID)]
		if !ok {
			return planOut, bad("A placement refers to a commitment that is not in this import.")
		}
		if err := plan.ParseMonth(row.Month); err != nil {
			return planOut, bad("Month must look like 2026-11.")
		}
		planOut.placements = append(planOut.placements, resolvedPlacement{
			scenarioID: scenarioID, commitmentID: commitmentID, month: row.Month,
		})
	}
	seenSpend := map[string]struct{}{}
	for _, row := range book.Spends {
		spendID := strings.TrimSpace(row.ID)
		if spendID == "" {
			return planOut, bad("Spend is missing an id.")
		}
		if _, exists := seenSpend[spendID]; exists {
			return planOut, bad("Spend has a duplicate id.")
		}
		seenSpend[spendID] = struct{}{}
		cleaned, err := validateSpendFields(row)
		if err != nil {
			return planOut, err
		}
		var lineID *string
		if cleaned.LineID != nil && strings.TrimSpace(*cleaned.LineID) != "" {
			mapped, ok := lineIDs[strings.TrimSpace(*cleaned.LineID)]
			if !ok {
				return planOut, bad("A spend refers to a line that is not in this import.")
			}
			copied := mapped
			lineID = &copied
		}
		planOut.spends = append(planOut.spends, resolvedSpend{
			spentOn: cleaned.SpentOn, lineID: lineID, amount: cleaned.Amount.String(), note: cleaned.Note,
			appTag: cleaned.AppTag, paidVia: cleaned.PaidVia,
		})
	}
	if book.PinnedScenarioID != nil && strings.TrimSpace(*book.PinnedScenarioID) != "" {
		mapped, ok := scenarioIDs[strings.TrimSpace(*book.PinnedScenarioID)]
		if !ok {
			return planOut, bad("pinnedScenarioId does not match an imported scenario.")
		}
		planOut.pinned = mapped
		planOut.hasPinned = true
	}
	return planOut, nil
}

func markMonth(seen map[string]struct{}, row resolvedMonth, label string) error {
	key := row.lineID + "\x00" + row.month
	if _, exists := seen[key]; exists {
		return bad("This import has two " + label + "s for the same line and month.")
	}
	seen[key] = struct{}{}
	return nil
}

func resolveMonth(row monthImport, lineIDs map[string]string, label string) (resolvedMonth, error) {
	if err := plan.ParseMonth(row.Month); err != nil {
		return resolvedMonth{}, bad("Month must look like 2026-11.")
	}
	lineID, ok := lineIDs[strings.TrimSpace(row.LineID)]
	if !ok {
		return resolvedMonth{}, bad("An " + label + " refers to a line that is not in this import.")
	}
	return resolvedMonth{lineID: lineID, month: row.Month, amount: row.Amount.String()}, nil
}

func pluck(n int, at func(int) string) []string {
	ids := make([]string, n)
	for i := 0; i < n; i++ {
		ids[i] = at(i)
	}
	return ids
}

func takeIDs(label string, ids []string) (map[string]string, error) {
	out := make(map[string]string, len(ids))
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id == "" {
			return nil, bad(label + " is missing an id.")
		}
		if _, exists := out[id]; exists {
			return nil, bad(label + " has a duplicate id.")
		}
		next, err := newID()
		if err != nil {
			return nil, err
		}
		out[id] = next
	}
	return out, nil
}

func (p importPlan) insert(ctx context.Context, tx pgx.Tx, userID string) error {
	now := time.Now()
	for _, row := range p.positions {
		if _, err := tx.Exec(ctx, `
			INSERT INTO positions (id, user_id, kind, name, invested, current, sip)
			VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7::numeric)`,
			row.ID, userID, row.Kind, row.Name, row.Invested.String(), row.Current.String(), row.SIP.String()); err != nil {
			return err
		}
		if err := recordBalance(ctx, tx, userID, "position", row.ID, "current", row.Current, nil, now, "import"); err != nil {
			return err
		}
	}
	for _, row := range p.retirement {
		if _, err := tx.Exec(ctx, `
			INSERT INTO retirement (id, user_id, name, balance) VALUES ($1, $2, $3, $4::numeric)`,
			row.ID, userID, row.Name, row.Balance.String()); err != nil {
			return err
		}
		if err := recordBalance(ctx, tx, userID, "retirement", row.ID, "balance", row.Balance, nil, now, "import"); err != nil {
			return err
		}
	}
	for _, row := range p.liabilities {
		if _, err := tx.Exec(ctx, `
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
			)`,
			row.ID, userID, row.Name, row.Paid.String(), row.Balance.String(), row.EMI.String(), row.Closed,
			row.LoanType, row.RateType, row.Lender, nullableMoney(row.OriginalPrincipal), row.InterestRate,
			nullableText(row.StartMonth), row.EMIDay, row.OriginalTenureMonths, nullableText(row.BalanceAsOfMonth), nullableText(row.ClosedMonth),
			row.PriorEMIsPaid, row.PriorPrincipalPaid.String(), row.PriorInterestPaid.String(),
			row.AutoPay, nullableText(row.AutoPaySince)); err != nil {
			return err
		}
		if err := recordBalance(ctx, tx, userID, "liability", row.ID, "balance", row.Balance, nil, now, "import"); err != nil {
			return err
		}
	}
	for _, row := range p.liabilityEvents {
		if _, err := tx.Exec(ctx, `
			INSERT INTO liability_events (
				id, user_id, liability_id, event_type, effective_date, billing_month,
				amount, principal_amount, interest_amount,
				rate_after, emi_after, recalc_mode, balance_after, note
			)
			VALUES (
				$1, $2, $3, $4, $5::date, $6,
				$7::numeric, $8::numeric, $9::numeric,
				$10::numeric, $11::numeric, $12, $13::numeric, $14
			)`,
			row.ID, userID, row.LiabilityID, row.EventType, row.EffectiveDate, nullableText(row.BillingMonth),
			row.Amount.String(), row.PrincipalAmount.String(), row.InterestAmount.String(),
			row.RateAfter, nullableMoney(row.EMIAfter), nullableText(row.RecalcMode), nullableMoney(row.BalanceAfter), row.Note); err != nil {
			return err
		}
	}
	for _, row := range p.commitments {
		if _, err := tx.Exec(ctx, `
			INSERT INTO commitments (id, user_id, name, direction, amount, cadence, next_due, set_aside, active)
			VALUES ($1, $2, $3, $4, $5::numeric, $6, $7, $8::numeric, $9)`,
			row.ID, userID, row.Name, row.Direction, row.Amount.String(), row.Cadence, row.NextDue, row.SetAside.String(), row.Active); err != nil {
			return err
		}
	}
	for _, row := range p.lines {
		var startMonth any
		if row.StartMonth != "" {
			startMonth = row.StartMonth
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO template_lines (id, user_id, grp, name, amount, sort, start_month)
			VALUES ($1, $2, $3, $4, $5::numeric, $6, $7)`,
			row.ID, userID, row.Group, row.Name, row.Amount.String(), row.Sort, startMonth); err != nil {
			return err
		}
	}
	for _, row := range p.cards {
		if _, err := tx.Exec(ctx, `
			INSERT INTO credit_cards (
				id, user_id, name, card_limit, used, due_day, statement_day, min_pay, pay_mode, active,
				interest_rate, lender, auto_pay, auto_pay_since
			)
			VALUES (
				$1, $2, $3, $4::numeric, $5::numeric, $6, $7, $8::numeric, $9, $10,
				$11::numeric, $12, $13, $14::date
			)`,
			row.ID, userID, row.Name, row.Limit.String(), row.Used.String(), row.DueDay, row.StatementDay, row.MinPay.String(), row.PayMode, row.Active,
			row.InterestRate, row.Lender, row.AutoPay, nullableText(row.AutoPaySince)); err != nil {
			return err
		}
		if err := recordBalance(ctx, tx, userID, "credit_card", row.ID, "used", row.Used, nil, now, "import"); err != nil {
			return err
		}
	}
	for _, row := range p.subscriptions {
		if _, err := tx.Exec(ctx, `
			INSERT INTO subscriptions (
				id, user_id, name, amount, cadence, custom_days, next_due, active,
				auto_pay, auto_pay_since, app_tag, paid_via
			)
			VALUES (
				$1, $2, $3, $4::numeric, $5, $6, $7::date, $8,
				$9, $10::date, $11, $12
			)`,
			row.ID, userID, row.Name, row.Amount, row.Cadence, row.CustomDays, row.NextDue, row.Active,
			row.AutoPay, nullableText(row.AutoPaySince), row.AppTag, row.PaidVia); err != nil {
			return err
		}
	}
	for _, row := range p.scenarios {
		if _, err := tx.Exec(ctx, `
			INSERT INTO scenarios (id, user_id, name, pinned) VALUES ($1, $2, $3, $4)`,
			row.ID, userID, row.Name, row.Pinned); err != nil {
			return err
		}
	}
	for _, row := range p.overrides {
		if _, err := tx.Exec(ctx, `
			INSERT INTO month_overrides (user_id, line_id, month, amount) VALUES ($1, $2, $3, $4::numeric)`,
			userID, row.lineID, row.month, row.amount); err != nil {
			return err
		}
	}
	for _, row := range p.actuals {
		if _, err := tx.Exec(ctx, `
			INSERT INTO month_actuals (user_id, line_id, month, amount) VALUES ($1, $2, $3, $4::numeric)`,
			userID, row.lineID, row.month, row.amount); err != nil {
			return err
		}
	}
	for _, row := range p.placements {
		if _, err := tx.Exec(ctx, `
			INSERT INTO scenario_placements (user_id, scenario_id, commitment_id, month)
			VALUES ($1, $2, $3, $4)`, userID, row.scenarioID, row.commitmentID, row.month); err != nil {
			return err
		}
	}
	for _, row := range p.spends {
		if _, err := tx.Exec(ctx, `
			INSERT INTO spends (user_id, spent_on, line_id, amount, note, app_tag, paid_via)
			VALUES ($1, $2::date, $3, $4::numeric, $5, $6, $7)`,
			userID, row.spentOn, row.lineID, row.amount, row.note, row.appTag, row.paidVia); err != nil {
			return err
		}
	}
	if p.hasPinned {
		if _, err := tx.Exec(ctx, `UPDATE scenarios SET pinned = (id = $2), updated_at = now() WHERE user_id = $1`, userID, p.pinned); err != nil {
			return err
		}
	}
	return nil
}
