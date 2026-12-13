package store

import (
	"encoding/json"
	"testing"
	"time"

	"quack/server/internal/money"
)

func mustMoney(t *testing.T, raw string) money.Money {
	t.Helper()
	m, err := money.Parse(raw)
	if err != nil {
		t.Fatalf("parse money %q: %v", raw, err)
	}
	return m
}

func ptr[T any](v T) *T { return &v }

func TestLegacyUpdatePreservesExtendedFields(t *testing.T) {
	rate := 8.55
	orig := mustMoney(t, "5000000")
	emiDay := 5
	existing := Liability{
		ID:                 "11111111-1111-4111-8111-111111111111",
		Name:               "Home Loan",
		Paid:               mustMoney(t, "600000"),
		Balance:            mustMoney(t, "4400000"),
		EMI:                mustMoney(t, "43391"),
		LoanType:           "home",
		RateType:           "floating",
		Lender:             "HDFC Bank",
		OriginalPrincipal:  &orig,
		InterestRate:       &rate,
		StartMonth:         "2024-06",
		EMIDay:             &emiDay,
		BalanceAsOfMonth:   "2026-10",
		PriorEMIsPaid:      28,
		PriorPrincipalPaid: mustMoney(t, "600000"),
		PriorInterestPaid:  mustMoney(t, "614948"),
	}

	// Legacy JSON omits all new fields.
	var in LiabilityInput
	if err := json.Unmarshal([]byte(`{"name":"Home Loan","paid":600000,"balance":4380000,"emi":43391,"closed":false}`), &in); err != nil {
		t.Fatalf("unmarshal legacy payload: %v", err)
	}
	resolved, err := resolveLiability(in, &existing, time.Date(2026, 11, 10, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("resolveLiability: %v", err)
	}
	if resolved.InterestRate == nil || *resolved.InterestRate != 8.55 {
		t.Fatalf("expected interest rate preserved, got %v", resolved.InterestRate)
	}
	if resolved.LoanType != "home" || resolved.Lender != "HDFC Bank" || resolved.PriorEMIsPaid != 28 {
		t.Fatalf("expected extended fields preserved: %+v", resolved)
	}

	// Explicit null clears interestRate.
	var clearIn LiabilityInput
	if err := json.Unmarshal([]byte(`{"name":"Home Loan","paid":600000,"balance":4380000,"emi":43391,"closed":false,"interestRate":null}`), &clearIn); err != nil {
		t.Fatalf("unmarshal clear payload: %v", err)
	}
	cleared, err := resolveLiability(clearIn, &existing, time.Date(2026, 11, 10, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("resolveLiability clear: %v", err)
	}
	if cleared.InterestRate != nil {
		t.Fatalf("expected explicit null to clear interestRate, got %v", *cleared.InterestRate)
	}
}

func TestLiabilityEventTransitionsAndUndo(t *testing.T) {
	rate := 8.5
	baseLoan := Liability{
		ID:           "11111111-1111-4111-8111-111111111111",
		Name:         "Home Loan",
		Paid:         mustMoney(t, "500000"),
		Balance:      mustMoney(t, "4000000"),
		EMI:          mustMoney(t, "40000"),
		LoanType:     "home",
		RateType:     "floating",
		InterestRate: &rate,
	}

	// 1. EMI payment auto-splits interest & principal and advances balanceAsOfMonth
	afterEMI, emiEv, err := applyLiabilityEventTransition(baseLoan, LiabilityEventInput{
		EventType:     "emi_payment",
		EffectiveDate: "2026-11-05",
	})
	if err != nil {
		t.Fatalf("emi_payment failed: %v", err)
	}
	if emiEv.BillingMonth != "2026-11" {
		t.Fatalf("expected billing month 2026-11, got %s", emiEv.BillingMonth)
	}
	// Monthly interest = 40,00,000 * 8.5 / 1200 = 28333.33 -> principal = 11666.67
	if emiEv.InterestAmount.String() != "28333.33" || emiEv.PrincipalAmount.String() != "11666.67" {
		t.Fatalf("unexpected P/I split: interest=%s principal=%s", emiEv.InterestAmount, emiEv.PrincipalAmount)
	}
	if afterEMI.Balance.String() != "3988333.33" {
		t.Fatalf("unexpected balance after EMI: %s", afterEMI.Balance)
	}
	if afterEMI.Paid.String() != "540000.00" || afterEMI.BalanceAsOfMonth != "2026-11" {
		t.Fatalf("unexpected paid/asOf after EMI: paid=%s asOf=%s", afterEMI.Paid, afterEMI.BalanceAsOfMonth)
	}

	// 2. Rate change (keep_emi default) updates rate only
	afterRateKeepEMI, rateEv, err := applyLiabilityEventTransition(afterEMI, LiabilityEventInput{
		EventType:     "rate_change",
		EffectiveDate: "2026-11-15",
		RateAfter:     ptr(8.25),
		Note:          "Bank conversion",
	})
	if err != nil {
		t.Fatalf("rate_change keep_emi failed: %v", err)
	}
	if rateEv.RecalcMode != "keep_emi" || *afterRateKeepEMI.InterestRate != 8.25 {
		t.Fatalf("expected rate 8.25 keep_emi, got rate=%v mode=%s", afterRateKeepEMI.InterestRate, rateEv.RecalcMode)
	}
	if !afterRateKeepEMI.EMI.Equal(afterEMI.EMI) {
		t.Fatalf("expected EMI unchanged under keep_emi")
	}

	// 3. Rate change (keep_tenure) auto-recalculates EMI
	afterRateKeepTenure, rateTenureEv, err := applyLiabilityEventTransition(afterEMI, LiabilityEventInput{
		EventType:     "rate_change",
		EffectiveDate: "2026-11-15",
		RateAfter:     ptr(8.0),
		RecalcMode:    "keep_tenure",
	})
	if err != nil {
		t.Fatalf("rate_change keep_tenure failed: %v", err)
	}
	if rateTenureEv.EMIAfter == nil || afterRateKeepTenure.EMI.Paise() >= afterEMI.EMI.Paise() {
		t.Fatalf("expected lower recalculated EMI, got %s", afterRateKeepTenure.EMI)
	}

	// 4. Prepayment (reduce tenure vs reduce EMI)
	afterPrepay, prepayEv, err := applyLiabilityEventTransition(afterRateKeepEMI, LiabilityEventInput{
		EventType:     "prepayment",
		EffectiveDate: "2026-11-20",
		Amount:        mustMoney(t, "200000"),
		RecalcMode:    "keep_emi",
	})
	if err != nil {
		t.Fatalf("prepayment keep_emi failed: %v", err)
	}
	if prepayEv.PrincipalAmount.String() != "200000.00" || afterPrepay.Balance.String() != "3788333.33" {
		t.Fatalf("unexpected balance after prepayment: %s", afterPrepay.Balance)
	}

	afterPrepayReduceEMI, prepayEMIEv, err := applyLiabilityEventTransition(afterRateKeepEMI, LiabilityEventInput{
		EventType:     "prepayment",
		EffectiveDate: "2026-11-20",
		Amount:        mustMoney(t, "500000"),
		RecalcMode:    "keep_tenure",
	})
	if err != nil {
		t.Fatalf("prepayment keep_tenure failed: %v", err)
	}
	if prepayEMIEv.EMIAfter == nil || afterPrepayReduceEMI.EMI.Paise() >= afterRateKeepEMI.EMI.Paise() {
		t.Fatalf("expected lower EMI after keep_tenure prepayment, got %s", afterPrepayReduceEMI.EMI)
	}

	// 5. EMI step-up
	afterEMIChange, _, err := applyLiabilityEventTransition(afterPrepay, LiabilityEventInput{
		EventType:     "emi_change",
		EffectiveDate: "2026-12-01",
		EMIAfter:      ptr(mustMoney(t, "45000")),
	})
	if err != nil {
		t.Fatalf("emi_change failed: %v", err)
	}
	if afterEMIChange.EMI.String() != "45000.00" {
		t.Fatalf("expected EMI 45000.00, got %s", afterEMIChange.EMI)
	}

	// 6. Closure + Undo restores balance and reopens loan
	afterClosure, closureEv, err := applyLiabilityEventTransition(afterEMIChange, LiabilityEventInput{
		EventType:     "closure",
		EffectiveDate: "2026-12-15",
	})
	if err != nil {
		t.Fatalf("closure failed: %v", err)
	}
	if !afterClosure.Closed || afterClosure.Balance.Paise() != 0 || afterClosure.ClosedMonth != "2026-12" {
		t.Fatalf("expected closed loan at 0 balance in 2026-12: %+v", afterClosure)
	}

	reopened, err := reverseLiabilityEventTransition(afterClosure, closureEv, []LiabilityEvent{prepayEv, rateEv, emiEv})
	if err != nil {
		t.Fatalf("reverse closure failed: %v", err)
	}
	if reopened.Closed || reopened.ClosedMonth != "" || !reopened.Balance.Equal(afterEMIChange.Balance) {
		t.Fatalf("expected reopened loan with restored balance %s, got closed=%v bal=%s", afterEMIChange.Balance, reopened.Closed, reopened.Balance)
	}

	// Undo prepayment restores balance & paid
	afterUndoPrepay, err := reverseLiabilityEventTransition(afterPrepay, prepayEv, []LiabilityEvent{rateEv, emiEv})
	if err != nil {
		t.Fatalf("reverse prepayment failed: %v", err)
	}
	if !afterUndoPrepay.Balance.Equal(afterRateKeepEMI.Balance) || !afterUndoPrepay.Paid.Equal(afterRateKeepEMI.Paid) {
		t.Fatalf("expected restored balance/paid after undo prepayment")
	}
}
