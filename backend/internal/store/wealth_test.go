package store

import (
	"testing"
	"time"
)

func TestWealthTimelineKeepsWithdrawnValueInThePriorYear(t *testing.T) {
	fund := "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
	deposit := "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
	events := []WealthEvent{
		{
			ID: "1", EntityType: "position", EntityID: fund, EventType: "open",
			EffectiveDate: "2025-01-10", Amount: mustMoney(t, "100000"), BalanceAfter: mustMoney(t, "100000"),
			CreatedAt: time.Date(2025, 1, 10, 0, 0, 0, 0, time.UTC),
		},
		{
			ID: "2", EntityType: "savings", EntityID: deposit, EventType: "open",
			EffectiveDate: "2025-01-10", Amount: mustMoney(t, "50000"), BalanceAfter: mustMoney(t, "50000"),
			CreatedAt: time.Date(2025, 1, 10, 1, 0, 0, 0, time.UTC),
		},
		{
			ID: "3", EntityType: "position", EntityID: fund, EventType: "withdrawal",
			EffectiveDate: "2026-06-01", Amount: mustMoney(t, "100000"), BalanceAfter: mustMoney(t, "0"),
			CreatedAt: time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC),
		},
	}
	labels := map[string]wealthName{
		wealthKey("position", fund):   {Name: "Index fund", Kind: "mutual_fund"},
		wealthKey("savings", deposit): {Name: "SBI FD", Kind: "fd"},
	}
	timeline, err := BuildWealthTimeline(events, labels, "2026-12-16")
	if err != nil {
		t.Fatal(err)
	}
	year2025 := findPoint(t, timeline.Years, "2025")
	year2026 := findPoint(t, timeline.Years, "2026")
	if year2025.Total.String() != "150000.00" {
		t.Fatalf("2025 total = %s, want 150000.00", year2025.Total.String())
	}
	if year2026.Total.String() != "50000.00" {
		t.Fatalf("2026 total = %s, want 50000.00 after the fund left", year2026.Total.String())
	}
	may := findPoint(t, timeline.Months, "2026-05")
	june := findPoint(t, timeline.Months, "2026-06")
	if lineAmount(t, may, fund).String() != "100000.00" {
		t.Fatalf("May fund = %s", lineAmount(t, may, fund).String())
	}
	if lineAmount(t, june, fund).String() != "0.00" {
		t.Fatalf("June fund = %s, want 0.00", lineAmount(t, june, fund).String())
	}
	if lineAmount(t, june, deposit).String() != "50000.00" {
		t.Fatalf("June FD = %s, want 50000.00", lineAmount(t, june, deposit).String())
	}
}

func TestRenewFDMovesValueOntoTheNewDeposit(t *testing.T) {
	tenure := 12
	rate := 7.1
	account := SavingsAccount{
		ID: "fd-1", Kind: "fd", Name: "SBI FD", Status: "active",
		Principal: mustMoney(t, "100000"), Deposited: mustMoney(t, "100000"), Current: mustMoney(t, "107000"),
		Rate: &rate, Compounding: "quarterly", Payout: "cumulative", TenureMonths: &tenure,
		StartDate: "2025-01-01", MaturityDate: "2026-01-01",
	}
	next, ev, opened, err := applySavingsEvent(account, WealthEventInput{EventType: "renew", EffectiveDate: "2026-01-01"}, "2026-01-01")
	if err != nil {
		t.Fatal(err)
	}
	if next.Status != "renewed" || next.Current.Paise() != 0 {
		t.Fatalf("old deposit = status %s current %s", next.Status, next.Current.String())
	}
	if opened == nil || opened.Current.String() != "107000.00" || opened.Status != "active" {
		t.Fatalf("opened = %#v", opened)
	}
	if ev.BalanceAfter.Paise() != 0 || ev.Amount.String() != "107000.00" {
		t.Fatalf("event amount %s balance %s", ev.Amount.String(), ev.BalanceAfter.String())
	}
	if opened.RenewedFromID != account.ID {
		t.Fatalf("renewed from %s", opened.RenewedFromID)
	}
}

func TestPrematureWithdrawalClearsTheDeposit(t *testing.T) {
	account := SavingsAccount{
		ID: "fd-1", Kind: "fd", Name: "HDFC FD", Status: "active",
		Principal: mustMoney(t, "50000"), Current: mustMoney(t, "52000"), Deposited: mustMoney(t, "50000"),
	}
	next, ev, opened, err := applySavingsEvent(account, WealthEventInput{
		EventType: "premature_withdrawal", EffectiveDate: "2026-03-01", Amount: mustMoney(t, "51000"),
	}, "2026-03-01")
	if err != nil {
		t.Fatal(err)
	}
	if opened != nil {
		t.Fatal("premature close should not open another deposit")
	}
	if next.Status != "withdrawn" || next.Current.Paise() != 0 || next.ClosedOn != "2026-03-01" {
		t.Fatalf("next = status %s current %s closed %s", next.Status, next.Current.String(), next.ClosedOn)
	}
	if ev.Amount.String() != "51000.00" || ev.BalanceAfter.Paise() != 0 {
		t.Fatalf("event amount %s balance %s", ev.Amount.String(), ev.BalanceAfter.String())
	}
}

func TestRecurringInstallmentIncreasesBalance(t *testing.T) {
	day := 5
	account := SavingsAccount{
		ID: "rd-1", Kind: "rd", Name: "SBI RD", Status: "active",
		Installment: mustMoney(t, "5000"), Deposited: mustMoney(t, "5000"), Current: mustMoney(t, "5000"),
		InstallmentDay: &day,
	}
	next, ev, _, err := applySavingsEvent(account, WealthEventInput{EventType: "installment", EffectiveDate: "2026-02-05"}, "2026-02-05")
	if err != nil {
		t.Fatal(err)
	}
	if next.Current.String() != "10000.00" || next.Deposited.String() != "10000.00" {
		t.Fatalf("current %s deposited %s", next.Current.String(), next.Deposited.String())
	}
	if ev.Amount.String() != "5000.00" {
		t.Fatalf("installment amount %s", ev.Amount.String())
	}
}

func TestPositionWithdrawalZeroesTheHolding(t *testing.T) {
	pos := Position{
		ID: "p1", Kind: "mutual_fund", Name: "Index fund", Status: "active",
		Invested: mustMoney(t, "80000"), Current: mustMoney(t, "100000"),
	}
	next, ev, err := applyPositionEvent(pos, WealthEventInput{
		EventType: "withdrawal", EffectiveDate: "2026-06-01", Amount: mustMoney(t, "100000"),
	}, "2026-06-01")
	if err != nil {
		t.Fatal(err)
	}
	if next.Status != "withdrawn" || next.Current.Paise() != 0 || next.Invested.Paise() != 0 {
		t.Fatalf("next status %s current %s invested %s", next.Status, next.Current.String(), next.Invested.String())
	}
	if ev.BalanceAfter.Paise() != 0 || ev.Amount.String() != "100000.00" {
		t.Fatalf("event %+v", ev)
	}
}

func TestResolveFDRequiresBankFacts(t *testing.T) {
	_, err := resolveSavings(SavingsInput{Kind: "fd", Name: "SBI"}, "2026-12-16")
	if err == nil {
		t.Fatal("expected principal, rate, and tenure to be required")
	}
}

func findPoint(t *testing.T, points []WealthPoint, period string) WealthPoint {
	t.Helper()
	for _, point := range points {
		if point.Period == period {
			return point
		}
	}
	t.Fatalf("missing %s", period)
	return WealthPoint{}
}

func lineAmount(t *testing.T, point WealthPoint, entityID string) moneyAmount {
	t.Helper()
	for _, line := range point.Lines {
		if line.EntityID == entityID {
			return moneyAmount{line.Amount}
		}
	}
	t.Fatalf("missing line %s", entityID)
	return moneyAmount{}
}

type moneyAmount struct {
	value interface{ String() string }
}

func (m moneyAmount) String() string { return m.value.String() }
