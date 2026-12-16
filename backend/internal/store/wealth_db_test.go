package store

import (
	"context"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

func TestSavingsWithdrawalKeepsLastYearsWealth(t *testing.T) {
	ctx := context.Background()
	pool := testPool(t)
	st := New(pool)
	when := time.Date(2025, 1, 10, 8, 0, 0, 0, time.UTC)
	st.now = func() time.Time { return when }

	email := "wealth-trail-e2e@quack.local"
	_, _ = pool.Exec(ctx, `DELETE FROM users WHERE email = ?`, email)
	hashBytes, err := bcrypt.GenerateFromPassword([]byte("wealth-secret-123"), BcryptCost)
	if err != nil {
		t.Fatal(err)
	}
	_, tokHash, err := GenerateSessionToken()
	if err != nil {
		t.Fatal(err)
	}
	user, err := st.RegisterUser(ctx, email, string(hashBytes), tokHash, when.Add(SessionDuration))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = st.DeleteUser(ctx, user.ID) }()

	rate := 7.1
	tenure := 12
	fd, err := st.CreateSavings(ctx, user.ID, SavingsInput{
		Kind: "fd", Name: "SBI FD", Institution: "SBI", IFSC: "SBIN0001234",
		HolderName: "Asha Rao", Nominee: "Ravi Rao", AccountRef: "FD9981",
		Principal: mustMoney(t, "100000"), Rate: &rate, TenureMonths: &tenure,
		StartDate: "2025-01-10", Compounding: "quarterly", Payout: "cumulative",
		TaxSaver: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if fd.Current.String() != "100000.00" || fd.MaturityDate != "2026-01-10" {
		t.Fatalf("fd current %s maturity %s", fd.Current.String(), fd.MaturityDate)
	}
	fund, err := st.CreatePosition(ctx, user.ID, PositionInput{
		Kind: "mutual_fund", Name: "Index fund",
		Invested: mustMoney(t, "40000"), Current: mustMoney(t, "40000"),
	})
	if err != nil {
		t.Fatal(err)
	}

	st.now = func() time.Time { return time.Date(2026, 12, 16, 8, 0, 0, 0, time.UTC) }
	if _, err := st.CreatePositionEvent(ctx, user.ID, fund.ID, WealthEventInput{
		EventType: "withdrawal", EffectiveDate: "2026-06-01", Amount: mustMoney(t, "40000"), Note: "Sold the fund",
	}); err != nil {
		t.Fatal(err)
	}
	renewed, err := st.CreateSavingsEvent(ctx, user.ID, fd.ID, WealthEventInput{
		EventType: "renew", EffectiveDate: "2026-01-10",
	})
	if err != nil {
		t.Fatal(err)
	}
	if renewed.Opened == nil || renewed.Opened.Current.String() == "0.00" {
		t.Fatalf("expected the renewed deposit to carry the value, got %#v", renewed.Opened)
	}

	book, err := st.Books(ctx, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	year2025 := findPoint(t, book.WealthTimeline.Years, "2025")
	year2026 := findPoint(t, book.WealthTimeline.Years, "2026")
	if lineAmount(t, year2025, fund.ID).String() != "40000.00" {
		t.Fatalf("2025 fund = %s", lineAmount(t, year2025, fund.ID).String())
	}
	if lineAmount(t, year2026, fund.ID).String() != "0.00" {
		t.Fatalf("2026 fund = %s, want 0.00", lineAmount(t, year2026, fund.ID).String())
	}
	if lineAmount(t, year2025, fd.ID).String() != "100000.00" {
		t.Fatalf("2025 FD = %s", lineAmount(t, year2025, fd.ID).String())
	}
	if lineAmount(t, year2026, fd.ID).String() != "0.00" {
		t.Fatalf("2026 old FD = %s, want 0.00 after renewal", lineAmount(t, year2026, fd.ID).String())
	}
	if renewed.Opened != nil && lineAmount(t, year2026, renewed.Opened.ID).String() == "0.00" {
		t.Fatal("the new deposit should still count in 2026")
	}
}
