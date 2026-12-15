package store

import (
	"math"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

var categoryKeyRE = regexp.MustCompile(`^[a-z][a-z0-9_]{0,31}$`)

func validateCategoryKey(key string) error {
	if !categoryKeyRE.MatchString(key) {
		return bad("Category key is invalid.")
	}
	return nil
}

func validateCategoryInput(in LineCategoryInput) (LineCategoryInput, error) {
	label, err := requireName(in.Label)
	if err != nil {
		return LineCategoryInput{}, err
	}
	kind := strings.TrimSpace(strings.ToLower(in.Kind))
	if kind == "" {
		kind = "expense"
	}
	if err := oneOf(kind, []string{"income", "expense"}, "Kind"); err != nil {
		return LineCategoryInput{}, err
	}
	in.Label = label
	in.Kind = kind
	if key := strings.TrimSpace(in.Key); key != "" {
		if err := validateCategoryKey(key); err != nil {
			return LineCategoryInput{}, err
		}
		in.Key = key
	}
	return in, nil
}

func requireName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", bad("Name is required.")
	}
	if utf8.RuneCountInString(name) > 200 {
		return "", bad("Name is too long.")
	}
	return name, nil
}

func oneOf(value string, allowed []string, label string) error {
	for _, item := range allowed {
		if value == item {
			return nil
		}
	}
	return bad(label + " is invalid.")
}

func optionalMonth(value, label string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	if err := plan.ParseMonth(value); err != nil {
		return "", bad(label + " must look like 2026-11.")
	}
	return value, nil
}

func normalizePaidVia(value string) (string, error) {
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > 40 {
		return "", bad("Paid via is too long.")
	}
	return value, nil
}

func normalizeOptionalTag(value, label string, max int) (string, error) {
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > max {
		return "", bad(label + " is too long.")
	}
	return value, nil
}

func validatePosition(in PositionInput) (PositionInput, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return PositionInput{}, err
	}
	if err := oneOf(in.Kind, []string{"mutual_fund", "stock", "gold", "property"}, "Kind"); err != nil {
		return PositionInput{}, err
	}
	in.Name = name
	return in, nil
}

func validateRetirement(in RetirementInput) (RetirementInput, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return RetirementInput{}, err
	}
	in.Name = name
	return in, nil
}

type resolvedLiability struct {
	ID                   string
	Name                 string
	Paid                 money.Money
	Balance              money.Money
	EMI                  money.Money
	Closed               bool
	LoanType             string
	RateType             string
	Lender               string
	OriginalPrincipal    *money.Money
	InterestRate         *float64
	StartMonth           string
	EMIDay               *int
	OriginalTenureMonths *int
	BalanceAsOfMonth     string
	ClosedMonth          string
	PriorEMIsPaid        int
	PriorPrincipalPaid   money.Money
	PriorInterestPaid    money.Money
	AutoPay              bool
	AutoPaySince         string
}

func resolveLiability(in LiabilityInput, existing *Liability, now time.Time) (resolvedLiability, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return resolvedLiability{}, err
	}
	if in.Balance.Paise() < 0 {
		return resolvedLiability{}, bad("Balance cannot be negative.")
	}
	if in.EMI.Paise() < 0 {
		return resolvedLiability{}, bad("EMI cannot be negative.")
	}
	if in.Paid.Paise() < 0 {
		return resolvedLiability{}, bad("Paid amount cannot be negative.")
	}

	out := resolvedLiability{
		ID:       in.ID,
		Name:     name,
		Paid:     in.Paid,
		Balance:  in.Balance,
		EMI:      in.EMI,
		Closed:   in.Closed,
		LoanType: "other",
		RateType: "floating",
	}
	if existing != nil {
		out.LoanType = existing.LoanType
		out.RateType = existing.RateType
		out.Lender = existing.Lender
		out.OriginalPrincipal = existing.OriginalPrincipal
		out.InterestRate = existing.InterestRate
		out.StartMonth = existing.StartMonth
		out.EMIDay = existing.EMIDay
		out.OriginalTenureMonths = existing.OriginalTenureMonths
		out.BalanceAsOfMonth = existing.BalanceAsOfMonth
		out.ClosedMonth = existing.ClosedMonth
		out.PriorEMIsPaid = existing.PriorEMIsPaid
		out.PriorPrincipalPaid = existing.PriorPrincipalPaid
		out.PriorInterestPaid = existing.PriorInterestPaid
		out.AutoPay = existing.AutoPay
		out.AutoPaySince = existing.AutoPaySince
	}

	if in.LoanType.Set {
		if in.LoanType.Value == nil || strings.TrimSpace(*in.LoanType.Value) == "" {
			out.LoanType = "other"
		} else {
			v := strings.TrimSpace(*in.LoanType.Value)
			if err := oneOf(v, []string{"home", "car", "personal", "education", "gold", "other"}, "Loan type"); err != nil {
				return resolvedLiability{}, err
			}
			out.LoanType = v
		}
	}
	if in.RateType.Set {
		if in.RateType.Value == nil || strings.TrimSpace(*in.RateType.Value) == "" {
			out.RateType = "floating"
		} else {
			v := strings.TrimSpace(*in.RateType.Value)
			if err := oneOf(v, []string{"floating", "fixed"}, "Rate type"); err != nil {
				return resolvedLiability{}, err
			}
			out.RateType = v
		}
	}
	if in.Lender.Set {
		if in.Lender.Value == nil {
			out.Lender = ""
		} else {
			lender := strings.TrimSpace(*in.Lender.Value)
			if utf8.RuneCountInString(lender) > 120 {
				return resolvedLiability{}, bad("Lender name is too long.")
			}
			out.Lender = lender
		}
	}
	if in.OriginalPrincipal.Set {
		if in.OriginalPrincipal.Value == nil {
			out.OriginalPrincipal = nil
		} else {
			if in.OriginalPrincipal.Value.Paise() < 0 {
				return resolvedLiability{}, bad("Original loan amount cannot be negative.")
			}
			v := *in.OriginalPrincipal.Value
			out.OriginalPrincipal = &v
		}
	}
	if in.InterestRate.Set {
		if in.InterestRate.Value == nil {
			out.InterestRate = nil
		} else {
			r := *in.InterestRate.Value
			if math.IsNaN(r) || math.IsInf(r, 0) || r < 0 || r > 100 {
				return resolvedLiability{}, bad("Interest rate must be between 0 and 100.")
			}
			rounded := math.Round(r*10000) / 10000
			out.InterestRate = &rounded
		}
	}
	if in.StartMonth.Set {
		raw := ""
		if in.StartMonth.Value != nil {
			raw = *in.StartMonth.Value
		}
		m, err := optionalMonth(raw, "Start month")
		if err != nil {
			return resolvedLiability{}, err
		}
		out.StartMonth = m
	}
	if in.EMIDay.Set {
		if in.EMIDay.Value == nil {
			out.EMIDay = nil
		} else {
			d := *in.EMIDay.Value
			if d < 1 || d > 31 {
				return resolvedLiability{}, bad("EMI day must be from 1 to 31.")
			}
			out.EMIDay = &d
		}
	}
	if in.OriginalTenureMonths.Set {
		if in.OriginalTenureMonths.Value == nil {
			out.OriginalTenureMonths = nil
		} else {
			t := *in.OriginalTenureMonths.Value
			if t <= 0 || t > 600 {
				return resolvedLiability{}, bad("Original tenure must be between 1 and 600 months.")
			}
			out.OriginalTenureMonths = &t
		}
	}
	if in.BalanceAsOfMonth.Set {
		raw := ""
		if in.BalanceAsOfMonth.Value != nil {
			raw = *in.BalanceAsOfMonth.Value
		}
		m, err := optionalMonth(raw, "Balance as-of month")
		if err != nil {
			return resolvedLiability{}, err
		}
		out.BalanceAsOfMonth = m
	}
	if in.ClosedMonth.Set {
		raw := ""
		if in.ClosedMonth.Value != nil {
			raw = *in.ClosedMonth.Value
		}
		m, err := optionalMonth(raw, "Closed month")
		if err != nil {
			return resolvedLiability{}, err
		}
		out.ClosedMonth = m
	} else {
		if out.Closed && out.ClosedMonth == "" {
			out.ClosedMonth = plan.CurrentMonth(now)
		} else if !out.Closed && existing != nil && existing.Closed {
			out.ClosedMonth = ""
		}
	}
	if in.PriorEMIsPaid.Set {
		if in.PriorEMIsPaid.Value == nil {
			out.PriorEMIsPaid = 0
		} else {
			n := *in.PriorEMIsPaid.Value
			if n < 0 || n > 600 {
				return resolvedLiability{}, bad("Prior EMIs paid must be between 0 and 600.")
			}
			out.PriorEMIsPaid = n
		}
	}
	if in.PriorPrincipalPaid.Set {
		if in.PriorPrincipalPaid.Value == nil {
			out.PriorPrincipalPaid = money.Zero()
		} else {
			if in.PriorPrincipalPaid.Value.Paise() < 0 {
				return resolvedLiability{}, bad("Prior principal paid cannot be negative.")
			}
			out.PriorPrincipalPaid = *in.PriorPrincipalPaid.Value
		}
	}
	if in.PriorInterestPaid.Set {
		if in.PriorInterestPaid.Value == nil {
			out.PriorInterestPaid = money.Zero()
		} else {
			if in.PriorInterestPaid.Value.Paise() < 0 {
				return resolvedLiability{}, bad("Prior interest paid cannot be negative.")
			}
			out.PriorInterestPaid = *in.PriorInterestPaid.Value
		}
	}
	if in.AutoPay.Set {
		if in.AutoPay.Value == nil {
			out.AutoPay = false
		} else {
			out.AutoPay = *in.AutoPay.Value
		}
	}
	if out.AutoPay {
		if out.EMIDay == nil || *out.EMIDay < 1 || *out.EMIDay > 31 {
			return resolvedLiability{}, bad("EMI day (1 to 31) is required when Auto-pay is enabled.")
		}
		if existing == nil || !existing.AutoPay || out.AutoPaySince == "" {
			out.AutoPaySince = plan.TodayIST(now)
		}
	} else {
		out.AutoPaySince = ""
	}
	return out, nil
}

func validateLiabilityEventFields(in LiabilityEventInput) (LiabilityEventInput, error) {
	if err := oneOf(in.EventType, []string{"emi_payment", "prepayment", "rate_change", "emi_change", "closure"}, "Event type"); err != nil {
		return LiabilityEventInput{}, err
	}
	in.EffectiveDate = strings.TrimSpace(in.EffectiveDate)
	if err := plan.ParseDay(in.EffectiveDate); err != nil {
		return LiabilityEventInput{}, bad("Effective date must look like 2026-11-24.")
	}
	billing, err := optionalMonth(in.BillingMonth, "Billing month")
	if err != nil {
		return LiabilityEventInput{}, err
	}
	in.BillingMonth = billing
	if in.Amount.Paise() < 0 || in.PrincipalAmount.Paise() < 0 || in.InterestAmount.Paise() < 0 {
		return LiabilityEventInput{}, bad("Event amounts cannot be negative.")
	}
	if in.RateAfter != nil {
		r := *in.RateAfter
		if math.IsNaN(r) || math.IsInf(r, 0) || r < 0 || r > 100 {
			return LiabilityEventInput{}, bad("Interest rate must be between 0 and 100.")
		}
		rounded := math.Round(r*10000) / 10000
		in.RateAfter = &rounded
	}
	if in.EMIAfter != nil && in.EMIAfter.Paise() < 0 {
		return LiabilityEventInput{}, bad("EMI cannot be negative.")
	}
	if in.BalanceAfter != nil && in.BalanceAfter.Paise() < 0 {
		return LiabilityEventInput{}, bad("Balance after event cannot be negative.")
	}
	in.RecalcMode = strings.TrimSpace(in.RecalcMode)
	if in.RecalcMode != "" {
		if err := oneOf(in.RecalcMode, []string{"keep_emi", "keep_tenure", "manual"}, "Recalculation mode"); err != nil {
			return LiabilityEventInput{}, err
		}
	}
	in.Note = strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(in.Note) > 500 {
		return LiabilityEventInput{}, bad("Note is too long.")
	}
	return in, nil
}

func validateCommitment(in CommitmentInput) (CommitmentInput, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return CommitmentInput{}, err
	}
	if err := oneOf(in.Direction, []string{"in", "out"}, "Direction"); err != nil {
		return CommitmentInput{}, err
	}
	if err := oneOf(in.Cadence, []string{"monthly", "quarterly", "half_yearly", "yearly", "once"}, "Cadence"); err != nil {
		return CommitmentInput{}, err
	}
	due, err := optionalMonth(in.NextDue, "Next due")
	if err != nil {
		return CommitmentInput{}, err
	}
	in.Name = name
	in.NextDue = due
	return in, nil
}

func validateLine(in LineInput) (LineInput, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return LineInput{}, err
	}
	if err := validateCategoryKey(in.Group); err != nil {
		return LineInput{}, bad("Group is invalid.")
	}
	startMonth, err := optionalMonth(in.StartMonth, "Start month")
	if err != nil {
		return LineInput{}, err
	}
	in.Name = name
	in.StartMonth = startMonth
	return in, nil
}

type resolvedCard struct {
	ID           string
	Name         string
	Limit        money.Money
	Used         money.Money
	DueDay       int
	StatementDay int
	MinPay       money.Money
	PayMode      string
	Active       bool
	InterestRate *float64
	Lender       string
	AutoPay      bool
	AutoPaySince string
}

func resolveCard(in CreditCardInput, existing *CreditCard, now time.Time) (resolvedCard, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return resolvedCard{}, err
	}
	if in.DueDay < 1 || in.DueDay > 31 || in.StatementDay < 1 || in.StatementDay > 31 {
		return resolvedCard{}, bad("Due day and statement day must be from 1 to 31.")
	}
	if err := oneOf(in.PayMode, []string{"minimum", "statement", "full"}, "Pay mode"); err != nil {
		return resolvedCard{}, err
	}
	if in.Used.Paise() < 0 || in.Limit.Paise() < 0 || in.MinPay.Paise() < 0 {
		return resolvedCard{}, bad("Card amounts cannot be negative.")
	}
	out := resolvedCard{
		ID:           in.ID,
		Name:         name,
		Limit:        in.Limit,
		Used:         in.Used,
		DueDay:       in.DueDay,
		StatementDay: in.StatementDay,
		MinPay:       in.MinPay,
		PayMode:      in.PayMode,
		Active:       in.Active,
	}
	if existing != nil {
		out.InterestRate = existing.InterestRate
		out.Lender = existing.Lender
		out.AutoPay = existing.AutoPay
		out.AutoPaySince = existing.AutoPaySince
	}
	if in.InterestRate.Set {
		if in.InterestRate.Value == nil {
			out.InterestRate = nil
		} else {
			r := *in.InterestRate.Value
			if math.IsNaN(r) || math.IsInf(r, 0) || r < 0 || r > 100 {
				return resolvedCard{}, bad("Interest rate must be between 0 and 100.")
			}
			rounded := math.Round(r*10000) / 10000
			out.InterestRate = &rounded
		}
	}
	if in.Lender.Set {
		if in.Lender.Value == nil {
			out.Lender = ""
		} else {
			lender := strings.TrimSpace(*in.Lender.Value)
			if utf8.RuneCountInString(lender) > 200 {
				return resolvedCard{}, bad("Lender is too long.")
			}
			out.Lender = lender
		}
	}
	if in.AutoPay.Set {
		if in.AutoPay.Value == nil {
			out.AutoPay = false
		} else {
			out.AutoPay = *in.AutoPay.Value
		}
	}
	if out.AutoPay {
		if existing == nil || !existing.AutoPay || out.AutoPaySince == "" {
			out.AutoPaySince = plan.TodayIST(now)
		}
	} else {
		out.AutoPaySince = ""
	}
	return out, nil
}

func validateCard(in CreditCardInput) (CreditCardInput, error) {
	_, err := resolveCard(in, nil, time.Now())
	if err != nil {
		return CreditCardInput{}, err
	}
	name, _ := requireName(in.Name)
	in.Name = name
	return in, nil
}

func validateCardEventFields(in CreditCardEventInput) (CreditCardEventInput, error) {
	if err := oneOf(in.EventType, []string{"payment"}, "Event type"); err != nil {
		return CreditCardEventInput{}, err
	}
	in.EffectiveDate = strings.TrimSpace(in.EffectiveDate)
	if err := plan.ParseDay(in.EffectiveDate); err != nil {
		return CreditCardEventInput{}, bad("Effective date must look like 2026-11-24.")
	}
	billing, err := optionalMonth(in.BillingMonth, "Billing month")
	if err != nil {
		return CreditCardEventInput{}, err
	}
	in.BillingMonth = billing
	if in.Amount.Paise() < 0 {
		return CreditCardEventInput{}, bad("Payment amount cannot be negative.")
	}
	in.PayMode = strings.TrimSpace(in.PayMode)
	if in.PayMode != "" {
		if err := oneOf(in.PayMode, []string{"minimum", "statement", "full"}, "Pay mode"); err != nil {
			return CreditCardEventInput{}, err
		}
	}
	in.Note = strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(in.Note) > 500 {
		return CreditCardEventInput{}, bad("Note is too long.")
	}
	return in, nil
}

type resolvedSubscription struct {
	ID           string
	Name         string
	Amount       money.Money
	Cadence      string
	CustomDays   *int
	NextDue      string
	Active       bool
	AutoPay      bool
	AutoPaySince string
	AppTag       string
	PaidVia      string
}

func resolveSubscription(in SubscriptionInput, existing *Subscription, now time.Time) (resolvedSubscription, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return resolvedSubscription{}, err
	}
	if err := oneOf(in.Cadence, []string{"monthly", "quarterly", "half_yearly", "yearly", "custom"}, "Cadence"); err != nil {
		return resolvedSubscription{}, err
	}
	in.NextDue = strings.TrimSpace(in.NextDue)
	if in.NextDue == "" {
		// Mobile create form often leaves next due blank; default to today IST.
		in.NextDue = plan.TodayIST(now)
	}
	if err := plan.ParseDay(in.NextDue); err != nil {
		return resolvedSubscription{}, bad("Next due must look like 2026-11-24.")
	}
	if in.Amount.Paise() < 0 {
		return resolvedSubscription{}, bad("Amount cannot be negative.")
	}
	out := resolvedSubscription{
		ID:      in.ID,
		Name:    name,
		Amount:  in.Amount,
		Cadence: in.Cadence,
		NextDue: in.NextDue,
		Active:  in.Active,
	}
	if existing != nil {
		out.CustomDays = existing.CustomDays
		out.AutoPay = existing.AutoPay
		out.AutoPaySince = existing.AutoPaySince
		out.AppTag = existing.AppTag
		out.PaidVia = existing.PaidVia
	}
	if in.CustomDays.Set {
		out.CustomDays = in.CustomDays.Value
	}
	if out.Cadence == "custom" {
		if out.CustomDays == nil || *out.CustomDays <= 0 {
			return resolvedSubscription{}, bad("Custom days must be greater than zero for custom cadence.")
		}
	} else {
		out.CustomDays = nil
	}
	if in.AppTag.Set {
		if in.AppTag.Value == nil {
			out.AppTag = ""
		} else {
			tag, err := normalizeOptionalTag(*in.AppTag.Value, "App tag", 80)
			if err != nil {
				return resolvedSubscription{}, err
			}
			out.AppTag = tag
		}
	}
	if in.PaidVia.Set {
		if in.PaidVia.Value == nil {
			out.PaidVia = ""
		} else {
			via, err := normalizePaidVia(*in.PaidVia.Value)
			if err != nil {
				return resolvedSubscription{}, err
			}
			out.PaidVia = via
		}
	}
	if in.AutoPay.Set {
		if in.AutoPay.Value == nil {
			out.AutoPay = false
		} else {
			out.AutoPay = *in.AutoPay.Value
		}
	}
	if out.AutoPay {
		if existing == nil || !existing.AutoPay || out.AutoPaySince == "" {
			out.AutoPaySince = plan.TodayIST(now)
		}
	} else {
		out.AutoPaySince = ""
	}
	return out, nil
}

func validateScenario(in ScenarioInput) (ScenarioInput, error) {
	name, err := requireName(in.Name)
	if err != nil {
		return ScenarioInput{}, err
	}
	in.Name = name
	return in, nil
}

func validateSpend(in SpendInput) (SpendInput, *string, error) {
	cleaned, err := validateSpendFields(in)
	if err != nil {
		return SpendInput{}, nil, err
	}
	var lineID *string
	if cleaned.LineID != nil && strings.TrimSpace(*cleaned.LineID) != "" {
		id := strings.TrimSpace(*cleaned.LineID)
		if !ValidID(id) {
			return SpendInput{}, nil, missing()
		}
		lineID = &id
	}
	return cleaned, lineID, nil
}

func validateSpendFields(in SpendInput) (SpendInput, error) {
	in.SpentOn = strings.TrimSpace(in.SpentOn)
	if err := plan.ParseDay(in.SpentOn); err != nil {
		return SpendInput{}, bad("Date must look like 2026-11-24.")
	}
	if in.Amount.Paise() <= 0 {
		return SpendInput{}, bad("Amount must be greater than zero.")
	}
	note := strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(note) > 2000 {
		return SpendInput{}, bad("Note is too long.")
	}
	in.Note = note
	appTag, err := normalizeOptionalTag(in.AppTag, "App tag", 80)
	if err != nil {
		return SpendInput{}, err
	}
	in.AppTag = appTag
	via, err := normalizePaidVia(in.PaidVia)
	if err != nil {
		return SpendInput{}, err
	}
	in.PaidVia = via
	return in, nil
}
