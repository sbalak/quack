package store

import (
	"context"
	"math"
	"regexp"
	"strings"
	"unicode/utf8"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

var ifscPattern = regexp.MustCompile(`^[A-Z]{4}0[A-Z0-9]{6}$`)

func cloneInt(v *int) *int {
	if v == nil {
		return nil
	}
	n := *v
	return &n
}

func cloneFloat(v *float64) *float64 {
	if v == nil {
		return nil
	}
	n := *v
	return &n
}

func cleanRate(rate *float64) (*float64, error) {
	if rate == nil {
		return nil, nil
	}
	if math.IsNaN(*rate) || math.IsInf(*rate, 0) || *rate < 0 || *rate > 100 {
		return nil, bad("Interest rate must be between 0 and 100.")
	}
	rounded := math.Round(*rate*10000) / 10000
	return &rounded, nil
}

func cleanIFSC(raw string) (string, error) {
	raw = strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(raw), " ", ""))
	if raw == "" {
		return "", nil
	}
	if !ifscPattern.MatchString(raw) {
		return "", bad("IFSC should look like HDFC0001234.")
	}
	return raw, nil
}

func renewName(name string) string {
	const suffix = " (renewed)"
	base := strings.TrimSuffix(name, suffix)
	next := base + suffix
	if utf8.RuneCountInString(next) > 200 {
		return base
	}
	return next
}

func fillMaturity(item *SavingsAccount) error {
	if item.MaturityDate == "" && item.TenureMonths != nil && *item.TenureMonths > 0 && item.StartDate != "" {
		day, err := plan.AddMonthsDay(item.StartDate, *item.TenureMonths)
		if err != nil {
			return bad("Maturity date could not be calculated.")
		}
		item.MaturityDate = day
	}
	if item.MaturityAmount != nil && item.MaturityAmount.Paise() > 0 {
		return nil
	}
	if item.Rate == nil || item.TenureMonths == nil || *item.TenureMonths <= 0 {
		return nil
	}
	var (
		paise int64
		ok    bool
	)
	switch item.Kind {
	case "fd":
		paise, ok = plan.FDMaturityPaise(item.Principal.Paise(), *item.Rate, *item.TenureMonths, item.Compounding)
	case "rd", "recurring":
		if item.Installment.Paise() <= 0 {
			return nil
		}
		paise, ok = plan.RDMaturityPaise(item.Installment.Paise(), *item.Rate, *item.TenureMonths)
	default:
		return nil
	}
	if !ok {
		return bad("Maturity amount is out of range.")
	}
	amount, err := money.FromPaise(paise)
	if err != nil {
		return bad("Maturity amount is out of range.")
	}
	item.MaturityAmount = &amount
	return nil
}

func resolveSavings(in SavingsInput, today string) (SavingsAccount, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return SavingsAccount{}, err
	}
	kind := strings.TrimSpace(strings.ToLower(in.Kind))
	if err := oneOf(kind, []string{"fd", "rd", "recurring"}, "Type"); err != nil {
		return SavingsAccount{}, err
	}
	start := strings.TrimSpace(in.StartDate)
	if start == "" {
		start = today
	}
	if err := plan.ParseDay(start); err != nil {
		return SavingsAccount{}, bad("Start date must look like 2026-12-16.")
	}
	maturity := strings.TrimSpace(in.MaturityDate)
	if maturity != "" {
		if err := plan.ParseDay(maturity); err != nil {
			return SavingsAccount{}, bad("Maturity date must look like 2026-12-16.")
		}
	}
	institution, err := normalizeOptionalTag(in.Institution, "Bank", 200)
	if err != nil {
		return SavingsAccount{}, err
	}
	branch, err := normalizeOptionalTag(in.Branch, "Branch", 200)
	if err != nil {
		return SavingsAccount{}, err
	}
	holder, err := normalizeOptionalTag(in.HolderName, "Holder name", 200)
	if err != nil {
		return SavingsAccount{}, err
	}
	nominee, err := normalizeOptionalTag(in.Nominee, "Nominee", 200)
	if err != nil {
		return SavingsAccount{}, err
	}
	accountRef, err := normalizeOptionalTag(in.AccountRef, "Account or receipt number", 40)
	if err != nil {
		return SavingsAccount{}, err
	}
	ifsc, err := cleanIFSC(in.IFSC)
	if err != nil {
		return SavingsAccount{}, err
	}
	note, err := cleanNote(in.Note)
	if err != nil {
		return SavingsAccount{}, err
	}
	rate, err := cleanRate(in.Rate)
	if err != nil {
		return SavingsAccount{}, err
	}
	compounding := strings.TrimSpace(strings.ToLower(in.Compounding))
	if compounding == "" {
		compounding = "quarterly"
	}
	if err := oneOf(compounding, []string{"simple", "monthly", "quarterly", "half_yearly", "yearly"}, "Compounding"); err != nil {
		return SavingsAccount{}, err
	}
	payout := strings.TrimSpace(strings.ToLower(in.Payout))
	if payout == "" {
		payout = "cumulative"
	}
	if err := oneOf(payout, []string{"cumulative", "monthly", "quarterly", "half_yearly", "on_maturity"}, "Interest payout"); err != nil {
		return SavingsAccount{}, err
	}
	autoRenew := strings.TrimSpace(strings.ToLower(in.AutoRenew))
	if autoRenew == "" {
		autoRenew = "none"
	}
	if err := oneOf(autoRenew, []string{"none", "principal", "principal_interest"}, "Auto renew"); err != nil {
		return SavingsAccount{}, err
	}
	if in.Principal.Paise() < 0 || in.Installment.Paise() < 0 || in.Deposited.Paise() < 0 || in.Current.Paise() < 0 {
		return SavingsAccount{}, bad("Amounts cannot be negative.")
	}
	if in.MaturityAmount != nil && in.MaturityAmount.Paise() < 0 {
		return SavingsAccount{}, bad("Maturity amount cannot be negative.")
	}
	tenure := cloneInt(in.TenureMonths)
	if tenure != nil && (*tenure <= 0 || *tenure > 600) {
		return SavingsAccount{}, bad("Tenure must be between 1 and 600 months.")
	}
	day := cloneInt(in.InstallmentDay)
	if day != nil && (*day < 1 || *day > 31) {
		return SavingsAccount{}, bad("Installment day must be between 1 and 31.")
	}
	switch kind {
	case "fd":
		if in.Principal.Paise() <= 0 {
			return SavingsAccount{}, bad("Principal is required for a fixed deposit.")
		}
		if rate == nil {
			return SavingsAccount{}, bad("Interest rate is required for a fixed deposit.")
		}
		if tenure == nil {
			return SavingsAccount{}, bad("Tenure is required for a fixed deposit.")
		}
	case "rd":
		if in.Installment.Paise() <= 0 {
			return SavingsAccount{}, bad("Monthly installment is required for a recurring deposit.")
		}
		if rate == nil {
			return SavingsAccount{}, bad("Interest rate is required for a recurring deposit.")
		}
		if tenure == nil {
			return SavingsAccount{}, bad("Tenure is required for a recurring deposit.")
		}
		if day == nil {
			return SavingsAccount{}, bad("Installment day is required for a recurring deposit.")
		}
	case "recurring":
		if in.Installment.Paise() <= 0 {
			return SavingsAccount{}, bad("Monthly amount is required for recurring savings.")
		}
		if day == nil {
			return SavingsAccount{}, bad("Debit day is required for recurring savings.")
		}
	}
	item := SavingsAccount{
		Kind:           kind,
		Name:           name,
		Institution:    institution,
		Branch:         branch,
		IFSC:           ifsc,
		AccountRef:     accountRef,
		HolderName:     holder,
		Nominee:        nominee,
		Principal:      in.Principal,
		Installment:    in.Installment,
		InstallmentDay: day,
		Deposited:      in.Deposited,
		Current:        in.Current,
		Rate:           rate,
		Compounding:    compounding,
		Payout:         payout,
		StartDate:      start,
		TenureMonths:   tenure,
		MaturityDate:   maturity,
		TaxSaver:       in.TaxSaver,
		SeniorCitizen:  in.SeniorCitizen,
		AutoRenew:      autoRenew,
		Status:         "active",
		Note:           note,
	}
	if in.MaturityAmount != nil && in.MaturityAmount.Paise() > 0 {
		amount := *in.MaturityAmount
		item.MaturityAmount = &amount
	}
	if item.Kind == "fd" && item.Deposited.Paise() == 0 {
		item.Deposited = item.Principal
	}
	if item.Current.Paise() == 0 {
		if item.Kind == "fd" {
			item.Current = item.Principal
		} else if item.Deposited.Paise() > 0 {
			item.Current = item.Deposited
		}
	}
	if err := fillMaturity(&item); err != nil {
		return SavingsAccount{}, err
	}
	return item, nil
}

func savingsArgs(item SavingsAccount) []any {
	return []any{
		item.Kind, item.Name, item.Institution, item.Branch, item.IFSC, item.AccountRef, item.HolderName, item.Nominee,
		item.Principal.String(), item.Installment.String(), nullableInt(item.InstallmentDay), item.Deposited.String(), item.Current.String(), nullableFloat(item.Rate),
		item.Compounding, item.Payout, item.StartDate, nullableInt(item.TenureMonths), nullableText(item.MaturityDate), nullableMoney(item.MaturityAmount),
		item.TaxSaver, item.SeniorCitizen, item.AutoRenew, item.Status, nullableText(item.RenewedFromID), nullableText(item.ClosedOn), item.Note,
	}
}

func insertSavingsRow(ctx context.Context, tx sqlTx, userID string, item SavingsAccount) (SavingsAccount, error) {
	args := append([]any{item.ID, userID}, savingsArgs(item)...)
	row := tx.QueryRow(ctx, `
		INSERT INTO savings_accounts (
			id, user_id, kind, name, institution, branch, ifsc, account_ref, holder_name, nominee,
			principal, installment, installment_day, deposited, [current], rate,
			compounding, payout, start_date, tenure_months, maturity_date, maturity_amount,
			tax_saver, senior_citizen, auto_renew, status, renewed_from_id, closed_on, note
		)
		OUTPUT `+insertedCols(savingsCols)+`
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, args...)
	return scanSavings(row)
}

func updateSavingsRow(ctx context.Context, tx sqlTx, userID string, item SavingsAccount) (SavingsAccount, error) {
	args := append(savingsArgs(item), item.ID, userID)
	row := tx.QueryRow(ctx, `
		UPDATE savings_accounts
		SET kind = ?, name = ?, institution = ?, branch = ?, ifsc = ?, account_ref = ?, holder_name = ?, nominee = ?,
			principal = ?, installment = ?, installment_day = ?, deposited = ?, [current] = ?, rate = ?,
			compounding = ?, payout = ?, start_date = ?, tenure_months = ?, maturity_date = ?, maturity_amount = ?,
			tax_saver = ?, senior_citizen = ?, auto_renew = ?, status = ?, renewed_from_id = ?, closed_on = ?, note = ?,
			updated_at = SYSUTCDATETIME()
		OUTPUT `+insertedCols(savingsCols)+`
		WHERE id = ? AND user_id = ?`, args...)
	return scanSavings(row)
}

func (s *Store) CreateSavings(ctx context.Context, userID string, in SavingsInput) (SavingsAccount, error) {
	today := plan.TodayIST(s.clock())
	clean, err := resolveSavings(in, today)
	if err != nil {
		return SavingsAccount{}, err
	}
	id, err := newID()
	if err != nil {
		return SavingsAccount{}, err
	}
	clean.ID = id
	clean.Status = "active"
	var out SavingsAccount
	err = s.tx(ctx, func(tx sqlTx) error {
		var scanErr error
		out, scanErr = insertSavingsRow(ctx, tx, userID, clean)
		if scanErr != nil {
			return scanErr
		}
		if _, scanErr = insertWealthEvent(ctx, tx, userID, WealthEvent{
			EntityType:    "savings",
			EntityID:      id,
			EventType:     "open",
			EffectiveDate: clean.StartDate,
			Amount:        clean.Current,
			BalanceAfter:  clean.Current,
			Note:          clean.Note,
		}); scanErr != nil {
			return scanErr
		}
		return recordBalance(ctx, tx, userID, "savings", id, "current", clean.Current, nil, dayTime(clean.StartDate), "open")
	})
	return out, err
}

func (s *Store) UpdateSavings(ctx context.Context, userID, id string, in SavingsInput) (SavingsAccount, error) {
	if !ValidID(id) {
		return SavingsAccount{}, missing()
	}
	today := plan.TodayIST(s.clock())
	var out SavingsAccount
	err := s.tx(ctx, func(tx sqlTx) error {
		existing, err := scanSavings(tx.QueryRow(ctx, `
			SELECT `+savingsCols+` FROM savings_accounts WITH (UPDLOCK, ROWLOCK) WHERE id = ? AND user_id = ?`, id, userID))
		if err != nil {
			return err
		}
		clean, err := resolveSavings(in, today)
		if err != nil {
			return err
		}
		if existing.Status == "renewed" && !existing.Current.Equal(clean.Current) {
			return bad("This deposit was moved into a new one. Edit that account instead.")
		}
		clean.ID = existing.ID
		clean.Status = existing.Status
		clean.RenewedFromID = existing.RenewedFromID
		clean.ClosedOn = existing.ClosedOn
		if existing.Status == "withdrawn" && clean.Current.Paise() > 0 {
			clean.Status = "active"
			clean.ClosedOn = ""
		}
		out, err = updateSavingsRow(ctx, tx, userID, clean)
		if err != nil {
			return err
		}
		if existing.Current.Equal(clean.Current) {
			return nil
		}
		if err := ensureOpeningBalance(ctx, tx, userID, "savings", id, existing.CreatedAt, existing.Current, today); err != nil {
			return err
		}
		if _, err := insertWealthEvent(ctx, tx, userID, WealthEvent{
			EntityType:    "savings",
			EntityID:      id,
			EventType:     "value_update",
			EffectiveDate: today,
			Amount:        clean.Current,
			BalanceAfter:  clean.Current,
		}); err != nil {
			return err
		}
		return recordBalance(ctx, tx, userID, "savings", id, "current", clean.Current, &existing.Current, dayTime(today), "value_update")
	})
	return out, err
}

func (s *Store) DeleteSavings(ctx context.Context, userID, id string) error {
	return s.deleteWealthEntity(ctx, userID, id, "savings", `DELETE FROM savings_accounts WHERE id = ? AND user_id = ?`)
}

func addPaise(a, b money.Money) (money.Money, error) {
	return money.FromPaise(a.Paise() + b.Paise())
}

func subPaise(a, b money.Money) (money.Money, error) {
	return money.FromPaise(a.Paise() - b.Paise())
}

func applySavingsEvent(account SavingsAccount, in WealthEventInput, today string) (SavingsAccount, WealthEvent, *SavingsAccount, error) {
	if account.Status == "" {
		account.Status = "active"
	}
	if account.Status != "active" {
		return SavingsAccount{}, WealthEvent{}, nil, bad("This account is closed.")
	}
	eventType := strings.TrimSpace(strings.ToLower(in.EventType))
	if err := oneOf(eventType, []string{
		"installment", "interest", "topup", "partial_withdrawal",
		"premature_withdrawal", "maturity_keep", "maturity_withdraw", "renew",
	}, "Action"); err != nil {
		return SavingsAccount{}, WealthEvent{}, nil, err
	}
	day, err := cleanDay(in.EffectiveDate, today, "Date")
	if err != nil {
		return SavingsAccount{}, WealthEvent{}, nil, err
	}
	note, err := cleanNote(in.Note)
	if err != nil {
		return SavingsAccount{}, WealthEvent{}, nil, err
	}
	rate, err := cleanRate(in.RateAfter)
	if err != nil {
		return SavingsAccount{}, WealthEvent{}, nil, err
	}
	next := account
	ev := WealthEvent{
		EntityType:    "savings",
		EntityID:      account.ID,
		EventType:     eventType,
		EffectiveDate: day,
		Note:          note,
		RateAfter:     rate,
	}
	switch eventType {
	case "installment":
		if account.Kind == "fd" {
			return SavingsAccount{}, WealthEvent{}, nil, bad("A fixed deposit does not take a monthly installment. Use a top-up.")
		}
		amount := in.Amount
		if amount.Paise() == 0 {
			amount = account.Installment
		}
		if amount.Paise() <= 0 {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Installment must be greater than zero.")
		}
		deposited, err := addPaise(account.Deposited, amount)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		current, err := addPaise(account.Current, amount)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		next.Deposited = deposited
		next.Current = current
		ev.Amount = amount
		ev.BalanceAfter = current
	case "interest":
		if in.Amount.Paise() <= 0 {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Interest amount must be greater than zero.")
		}
		current, err := addPaise(account.Current, in.Amount)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		next.Current = current
		ev.Amount = in.Amount
		ev.BalanceAfter = current
	case "topup":
		if in.Amount.Paise() <= 0 {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Top-up must be greater than zero.")
		}
		deposited, err := addPaise(account.Deposited, in.Amount)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		current, err := addPaise(account.Current, in.Amount)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		next.Deposited = deposited
		next.Current = current
		if account.Kind == "fd" {
			principal, err := addPaise(account.Principal, in.Amount)
			if err != nil {
				return SavingsAccount{}, WealthEvent{}, nil, err
			}
			next.Principal = principal
		}
		ev.Amount = in.Amount
		ev.BalanceAfter = current
	case "partial_withdrawal":
		if in.Amount.Paise() <= 0 {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Withdrawal must be greater than zero.")
		}
		if in.Amount.Paise() > account.Current.Paise() {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Withdrawal is larger than the current value.")
		}
		current, err := subPaise(account.Current, in.Amount)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		drop := in.Amount.Paise()
		if drop > account.Deposited.Paise() {
			drop = account.Deposited.Paise()
		}
		deposited, err := money.FromPaise(account.Deposited.Paise() - drop)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		next.Current = current
		next.Deposited = deposited
		if account.Kind == "fd" {
			principalDrop := in.Amount.Paise()
			if principalDrop > account.Principal.Paise() {
				principalDrop = account.Principal.Paise()
			}
			principal, err := money.FromPaise(account.Principal.Paise() - principalDrop)
			if err != nil {
				return SavingsAccount{}, WealthEvent{}, nil, err
			}
			next.Principal = principal
		}
		if current.Paise() == 0 {
			next.Status = "withdrawn"
			next.ClosedOn = day
		}
		ev.Amount = in.Amount
		ev.BalanceAfter = current
	case "premature_withdrawal", "maturity_withdraw":
		amount := in.Amount
		if amount.Paise() == 0 {
			amount = account.Current
		}
		if amount.Paise() > account.Current.Paise() {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Payout is larger than the current value.")
		}
		zero, _ := money.FromPaise(0)
		next.Current = zero
		next.Status = "withdrawn"
		next.ClosedOn = day
		ev.Amount = amount
		ev.BalanceAfter = zero
	case "maturity_keep":
		tenure := account.TenureMonths
		if in.TenureMonths != nil && *in.TenureMonths > 0 {
			if *in.TenureMonths > 600 {
				return SavingsAccount{}, WealthEvent{}, nil, bad("Tenure must be between 1 and 600 months.")
			}
			tenure = cloneInt(in.TenureMonths)
		}
		if tenure == nil || *tenure <= 0 {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Add a tenure to roll this deposit forward.")
		}
		current := account.Current
		if in.Amount.Paise() > 0 {
			current, err = addPaise(account.Current, in.Amount)
			if err != nil {
				return SavingsAccount{}, WealthEvent{}, nil, err
			}
		}
		next.Current = current
		next.TenureMonths = tenure
		if account.Kind == "fd" {
			next.Principal = current
		}
		if rate != nil {
			next.Rate = rate
		}
		maturity, err := plan.AddMonthsDay(day, *tenure)
		if err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		next.MaturityDate = maturity
		next.StartDate = day
		if err := fillMaturity(&next); err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		ev.Amount = in.Amount
		ev.BalanceAfter = current
		ev.MaturityDateAfter = maturity
	case "renew":
		carried := in.Amount
		if carried.Paise() == 0 {
			carried = account.Current
		}
		if carried.Paise() <= 0 {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Nothing to move into a new deposit.")
		}
		if carried.Paise() > account.Current.Paise() {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Amount is larger than the current value.")
		}
		tenure := account.TenureMonths
		if in.TenureMonths != nil && *in.TenureMonths > 0 {
			if *in.TenureMonths > 600 {
				return SavingsAccount{}, WealthEvent{}, nil, bad("Tenure must be between 1 and 600 months.")
			}
			tenure = cloneInt(in.TenureMonths)
		}
		if account.Kind != "recurring" && (tenure == nil || *tenure <= 0) {
			return SavingsAccount{}, WealthEvent{}, nil, bad("Add a tenure for the new deposit.")
		}
		zero, _ := money.FromPaise(0)
		next.Current = zero
		next.Status = "renewed"
		next.ClosedOn = day
		opened := account
		opened.ID = ""
		opened.Name = renewName(account.Name)
		opened.AccountRef = ""
		opened.Status = "active"
		opened.RenewedFromID = account.ID
		opened.ClosedOn = ""
		opened.StartDate = day
		opened.Principal = carried
		opened.Deposited = carried
		opened.Current = carried
		opened.TenureMonths = tenure
		opened.MaturityDate = ""
		opened.MaturityAmount = nil
		if rate != nil {
			opened.Rate = rate
		}
		opened.Note = "Renewed from " + account.Name
		if utf8.RuneCountInString(opened.Note) > 500 {
			opened.Note = string([]rune(opened.Note)[:500])
		}
		if err := fillMaturity(&opened); err != nil {
			return SavingsAccount{}, WealthEvent{}, nil, err
		}
		ev.Amount = carried
		ev.BalanceAfter = zero
		ev.MaturityDateAfter = opened.MaturityDate
		return next, ev, &opened, nil
	}
	return next, ev, nil, nil
}

func (s *Store) CreateSavingsEvent(ctx context.Context, userID, savingsID string, in WealthEventInput) (SavingsEventResult, error) {
	if !ValidID(savingsID) {
		return SavingsEventResult{}, missing()
	}
	today := plan.TodayIST(s.clock())
	var result SavingsEventResult
	err := s.tx(ctx, func(tx sqlTx) error {
		account, err := scanSavings(tx.QueryRow(ctx, `
			SELECT `+savingsCols+` FROM savings_accounts WITH (UPDLOCK, ROWLOCK) WHERE id = ? AND user_id = ?`, savingsID, userID))
		if err != nil {
			return err
		}
		next, ev, opened, err := applySavingsEvent(account, in, today)
		if err != nil {
			return err
		}
		if err := ensureOpeningBalance(ctx, tx, userID, "savings", account.ID, account.CreatedAt, account.Current, ev.EffectiveDate); err != nil {
			return err
		}
		if opened != nil {
			id, err := newID()
			if err != nil {
				return err
			}
			opened.ID = id
			opened.RenewedFromID = account.ID
			saved, err := insertSavingsRow(ctx, tx, userID, *opened)
			if err != nil {
				return err
			}
			result.Opened = &saved
			ev.OpenedSavingsID = id
			if _, err := insertWealthEvent(ctx, tx, userID, WealthEvent{
				EntityType:    "savings",
				EntityID:      id,
				EventType:     "open",
				EffectiveDate: opened.StartDate,
				Amount:        opened.Current,
				BalanceAfter:  opened.Current,
				Note:          opened.Note,
			}); err != nil {
				return err
			}
			if err := recordBalance(ctx, tx, userID, "savings", id, "current", opened.Current, nil, dayTime(opened.StartDate), "open"); err != nil {
				return err
			}
		}
		result.Account, err = updateSavingsRow(ctx, tx, userID, next)
		if err != nil {
			return err
		}
		result.Event, err = insertWealthEvent(ctx, tx, userID, ev)
		if err != nil {
			return err
		}
		if account.Current.Equal(next.Current) {
			return nil
		}
		return recordBalance(ctx, tx, userID, "savings", savingsID, "current", next.Current, &account.Current, dayTime(ev.EffectiveDate), ev.EventType)
	})
	return result, err
}
