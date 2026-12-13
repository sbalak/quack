package store

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"

	"quack/server/internal/db"
	"quack/server/internal/plan"
)

func TestAutoPayValidationAndSinceLifecycle(t *testing.T) {
	// 2026-11-04 20:00 UTC -> 2026-11-05 01:30 IST
	nov5IST := time.Date(2026, 11, 4, 20, 0, 0, 0, time.UTC)

	// Enabling autoPay without emiDay must fail.
	var missingDay LiabilityInput
	if err := json.Unmarshal([]byte(`{"name":"Car Loan","balance":500000,"emi":12000,"autoPay":true}`), &missingDay); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if _, err := resolveLiability(missingDay, nil, nov5IST); err == nil {
		t.Fatalf("expected error when autoPay is true without emiDay")
	}

	// Create with autoPay=true sets autoPaySince to todayIST.
	var createIn LiabilityInput
	if err := json.Unmarshal([]byte(`{"name":"Car Loan","balance":500000,"emi":12000,"emiDay":5,"autoPay":true}`), &createIn); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	created, err := resolveLiability(createIn, nil, nov5IST)
	if err != nil {
		t.Fatalf("resolveLiability create: %v", err)
	}
	if !created.AutoPay || created.AutoPaySince != "2026-11-05" {
		t.Fatalf("expected autoPay=true since 2026-11-05, got autoPay=%v since=%q", created.AutoPay, created.AutoPaySince)
	}

	// Legacy update omitting autoPay preserves existing AutoPay and AutoPaySince.
	existing := Liability{
		ID:           "11111111-1111-4111-8111-111111111111",
		Name:         "Car Loan",
		Balance:      mustMoney(t, "500000"),
		EMI:          mustMoney(t, "12000"),
		EMIDay:       ptr(5),
		AutoPay:      true,
		AutoPaySince: "2026-11-05",
	}
	var legacyIn LiabilityInput
	if err := json.Unmarshal([]byte(`{"name":"Car Loan","balance":490000,"emi":12000}`), &legacyIn); err != nil {
		t.Fatalf("unmarshal legacy: %v", err)
	}
	nov20IST := time.Date(2026, 11, 20, 6, 0, 0, 0, time.UTC)
	preserved, err := resolveLiability(legacyIn, &existing, nov20IST)
	if err != nil {
		t.Fatalf("resolveLiability legacy: %v", err)
	}
	if !preserved.AutoPay || preserved.AutoPaySince != "2026-11-05" {
		t.Fatalf("expected legacy update to preserve autoPay & autoPaySince, got autoPay=%v since=%q", preserved.AutoPay, preserved.AutoPaySince)
	}

	// Turning autoPay off clears autoPaySince.
	var offIn LiabilityInput
	if err := json.Unmarshal([]byte(`{"name":"Car Loan","balance":490000,"emi":12000,"autoPay":false}`), &offIn); err != nil {
		t.Fatalf("unmarshal off: %v", err)
	}
	turnedOff, err := resolveLiability(offIn, &existing, nov20IST)
	if err != nil {
		t.Fatalf("resolveLiability off: %v", err)
	}
	if turnedOff.AutoPay || turnedOff.AutoPaySince != "" {
		t.Fatalf("expected autoPay=false and empty autoPaySince, got autoPay=%v since=%q", turnedOff.AutoPay, turnedOff.AutoPaySince)
	}

	// Turning autoPay back on flips false->true and resets autoPaySince to todayIST.
	existingOff := existing
	existingOff.AutoPay = false
	existingOff.AutoPaySince = ""
	var onAgainIn LiabilityInput
	if err := json.Unmarshal([]byte(`{"name":"Car Loan","balance":490000,"emi":12000,"autoPay":true}`), &onAgainIn); err != nil {
		t.Fatalf("unmarshal onAgain: %v", err)
	}
	turnedOn, err := resolveLiability(onAgainIn, &existingOff, nov20IST)
	if err != nil {
		t.Fatalf("resolveLiability onAgain: %v", err)
	}
	if !turnedOn.AutoPay || turnedOn.AutoPaySince != "2026-11-20" {
		t.Fatalf("expected autoPay=true since 2026-11-20, got autoPay=%v since=%q", turnedOn.AutoPay, turnedOn.AutoPaySince)
	}
}

func TestAutoPayNoBackfillOnEnableOrSameDay(t *testing.T) {
	rate := 8.5
	// Enabled on the debit day itself (Nov 5) -> must NOT post Nov 5.
	sameDayLoan := Liability{
		ID:           "loan-1",
		Name:         "Home Loan",
		Balance:      mustMoney(t, "4000000"),
		EMI:          mustMoney(t, "40000"),
		InterestRate: &rate,
		EMIDay:       ptr(5),
		AutoPay:      true,
		AutoPaySince: "2026-11-05",
	}
	if dues := dueAutoPayDates(sameDayLoan, nil, "2026-11-05"); len(dues) != 0 {
		t.Fatalf("expected no due dates on same day as enable, got %+v", dues)
	}
	if dues := dueAutoPayDates(sameDayLoan, nil, "2026-11-20"); len(dues) != 0 {
		t.Fatalf("expected no backfill of same-day EMI later in month, got %+v", dues)
	}
	if dues := dueAutoPayDates(sameDayLoan, nil, "2026-12-04"); len(dues) != 0 {
		t.Fatalf("expected no due dates before Dec 5, got %+v", dues)
	}
	dues := dueAutoPayDates(sameDayLoan, nil, "2026-12-05")
	if len(dues) != 1 || dues[0].BillingMonth != "2026-12" || dues[0].EffectiveDate != "2026-12-05" {
		t.Fatalf("expected single Dec 5 due date, got %+v", dues)
	}

	// Enabled after debit day (Nov 10 with emiDay=5) -> must NOT backfill Nov 5.
	afterDayLoan := sameDayLoan
	afterDayLoan.AutoPaySince = "2026-11-10"
	if dues := dueAutoPayDates(afterDayLoan, nil, "2026-11-30"); len(dues) != 0 {
		t.Fatalf("expected no backfill for past Nov 5 when enabled on Nov 10, got %+v", dues)
	}
	dues = dueAutoPayDates(afterDayLoan, nil, "2026-12-05")
	if len(dues) != 1 || dues[0].BillingMonth != "2026-12" {
		t.Fatalf("expected Dec 5 due date, got %+v", dues)
	}
}

func TestAutoPayClampingCatchUpAndAutoClosure(t *testing.T) {
	rate := 12.0 // 1%/month for clean exact math
	loan := Liability{
		ID:           "loan-clamp",
		Name:         "Short Loan",
		Balance:      mustMoney(t, "25000"),
		EMI:          mustMoney(t, "15000"),
		InterestRate: &rate,
		EMIDay:       ptr(31),
		AutoPay:      true,
		AutoPaySince: "2026-01-01",
	}

	dues := dueAutoPayDates(loan, nil, "2026-04-30")
	wantDates := []string{"2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"}
	if len(dues) != len(wantDates) {
		t.Fatalf("expected %d due dates, got %+v", len(wantDates), dues)
	}
	for i, want := range wantDates {
		if dues[i].EffectiveDate != want {
			t.Fatalf("due[%d] effectiveDate = %s, want %s", i, dues[i].EffectiveDate, want)
		}
	}

	// Chronological catch-up should pay off and close on month 2 (Feb 28) and stop before Mar/Apr.
	current := loan
	var posted []LiabilityEvent
	for _, due := range dues {
		next, ev, ok, err := applyAutoPayStep(current, due)
		if err != nil {
			t.Fatalf("applyAutoPayStep %+v: %v", due, err)
		}
		if !ok {
			break
		}
		posted = append(posted, ev)
		current = next
		if current.Closed || current.Balance.Paise() == 0 {
			break
		}
	}

	if len(posted) != 2 {
		t.Fatalf("expected 2 auto-pay events before auto-closure, got %d", len(posted))
	}
	if posted[0].Note != "Auto-pay" || posted[0].EffectiveDate != "2026-01-31" || posted[0].Amount.String() != "15000.00" {
		t.Fatalf("unexpected first auto-pay event: %+v", posted[0])
	}
	if posted[0].InterestAmount.String() != "250.00" || posted[0].PrincipalAmount.String() != "14750.00" {
		t.Fatalf("unexpected first split: int=%s prin=%s", posted[0].InterestAmount, posted[0].PrincipalAmount)
	}
	// Second month: remaining balance 10250 -> interest 102.50, principal 10250.00, final EMI 10352.50 -> closed.
	if posted[1].Note != "Auto-pay" || posted[1].EffectiveDate != "2026-02-28" {
		t.Fatalf("unexpected second auto-pay event: %+v", posted[1])
	}
	if posted[1].InterestAmount.String() != "102.50" || posted[1].PrincipalAmount.String() != "10250.00" || posted[1].Amount.String() != "10352.50" {
		t.Fatalf("unexpected final fractional EMI: amt=%s int=%s prin=%s", posted[1].Amount, posted[1].InterestAmount, posted[1].PrincipalAmount)
	}
	if !current.Closed || current.Balance.Paise() != 0 || current.ClosedMonth != "2026-02" {
		t.Fatalf("expected closed loan at 0 balance in 2026-02, got %+v", current)
	}

	// Idempotent after closure.
	if rem := dueAutoPayDates(current, posted, "2026-04-30"); len(rem) != 0 {
		t.Fatalf("expected no due dates after auto-closure, got %+v", rem)
	}
}

func TestAutoPaySkipsNegativeAmortization(t *testing.T) {
	rate := 12.0 // Monthly interest on 50,00,000 = 50,000 > 40,000 EMI
	loan := Liability{
		ID:           "loan-neg",
		Name:         "Neg Amort Loan",
		Balance:      mustMoney(t, "5000000"),
		EMI:          mustMoney(t, "40000"),
		InterestRate: &rate,
		EMIDay:       ptr(5),
		AutoPay:      true,
		AutoPaySince: "2026-10-01",
	}
	if dues := dueAutoPayDates(loan, nil, "2026-11-10"); len(dues) != 0 {
		t.Fatalf("expected negative amortization loan to be skipped, got %+v", dues)
	}
	_, _, ok, err := applyAutoPayStep(loan, autoPayDue{BillingMonth: "2026-11", EffectiveDate: "2026-11-05"})
	if err != nil || ok {
		t.Fatalf("expected applyAutoPayStep to skip negative amortization, ok=%v err=%v", ok, err)
	}
}

func TestAutoPayIdempotencyAndUndoProtection(t *testing.T) {
	rate := 8.5
	loan := Liability{
		ID:           "loan-undo",
		Name:         "Home Loan",
		Balance:      mustMoney(t, "4000000"),
		EMI:          mustMoney(t, "40000"),
		InterestRate: &rate,
		EMIDay:       ptr(5),
		AutoPay:      true,
		AutoPaySince: "2026-11-01",
	}

	// Nov 5 arrives -> posts once.
	dues := dueAutoPayDates(loan, nil, "2026-11-05")
	if len(dues) != 1 || dues[0].BillingMonth != "2026-11" {
		t.Fatalf("expected Nov 5 due, got %+v", dues)
	}
	afterNov, novEv, ok, err := applyAutoPayStep(loan, dues[0])
	if err != nil || !ok {
		t.Fatalf("applyAutoPayStep failed: ok=%v err=%v", ok, err)
	}

	// Repeated loads on Nov 5 and Nov 20 are idempotent.
	if again := dueAutoPayDates(afterNov, []LiabilityEvent{novEv}, "2026-11-05"); len(again) != 0 {
		t.Fatalf("expected idempotent reload on Nov 5, got %+v", again)
	}
	if again := dueAutoPayDates(afterNov, []LiabilityEvent{novEv}, "2026-11-20"); len(again) != 0 {
		t.Fatalf("expected idempotent reload on Nov 20, got %+v", again)
	}

	// Undo Nov EMI -> advances AutoPaySince to 2026-11-05 so Nov does NOT re-post.
	afterUndo, err := reverseLiabilityEventTransition(afterNov, novEv, nil)
	if err != nil {
		t.Fatalf("reverseLiabilityEventTransition: %v", err)
	}
	if !afterUndo.Balance.Equal(loan.Balance) {
		t.Fatalf("expected balance restored to %s, got %s", loan.Balance, afterUndo.Balance)
	}
	if afterUndo.AutoPaySince != "2026-11-05" {
		t.Fatalf("expected AutoPaySince advanced to 2026-11-05, got %q", afterUndo.AutoPaySince)
	}
	if repost := dueAutoPayDates(afterUndo, nil, "2026-11-20"); len(repost) != 0 {
		t.Fatalf("expected undone Nov EMI not to re-post on Nov 20, got %+v", repost)
	}

	// Future month (Dec 5) still auto-posts normally.
	decDues := dueAutoPayDates(afterUndo, nil, "2026-12-05")
	if len(decDues) != 1 || decDues[0].BillingMonth != "2026-12" || decDues[0].EffectiveDate != "2026-12-05" {
		t.Fatalf("expected Dec 5 to auto-post after Nov undo, got %+v", decDues)
	}
}

func TestStoreAutoPayEndToEndPostgres(t *testing.T) {
	dbURL := os.Getenv("QUACK_TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("QUACK_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := db.Connect(ctx, dbURL)
	if err != nil {
		t.Fatalf("db.Connect: %v", err)
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	st := New(pool)
	nowIST := time.Date(2026, 11, 1, 10, 0, 0, 0, plan.ISTLocation)
	st.now = func() time.Time { return nowIST }

	_, tokenHash, err := GenerateSessionToken()
	if err != nil {
		t.Fatalf("GenerateSessionToken: %v", err)
	}
	user, err := st.RegisterUser(ctx, "autopay-e2e-test@quack.local", "$2a$12$testplaceholderhashvalue00000000000000000000000000000", tokenHash, nowIST.Add(SessionDuration))
	if err != nil {
		t.Fatalf("RegisterUser: %v", err)
	}
	defer func() { _ = st.DeleteUser(ctx, user.ID) }()

	rate := 12.0
	day := 5
	autoPay := true
	loan, err := st.CreateLiability(ctx, user.ID, LiabilityInput{
		Name:         "E2E Auto-pay Loan",
		Balance:      mustMoney(t, "100000"),
		EMI:          mustMoney(t, "10000"),
		InterestRate: Opt[float64]{Set: true, Value: &rate},
		EMIDay:       Opt[int]{Set: true, Value: &day},
		AutoPay:      Opt[bool]{Set: true, Value: &autoPay},
	})
	if err != nil {
		t.Fatalf("CreateLiability: %v", err)
	}

	// Before debit day (Nov 4): no events posted.
	nowIST = time.Date(2026, 11, 4, 23, 59, 0, 0, plan.ISTLocation)
	book, err := st.Books(ctx, user.ID)
	if err != nil {
		t.Fatalf("Books Nov 4: %v", err)
	}
	if len(book.LiabilityEvents) != 0 {
		t.Fatalf("expected 0 events on Nov 4, got %d", len(book.LiabilityEvents))
	}

	// On debit day (Nov 5): auto-posts once.
	nowIST = time.Date(2026, 11, 5, 0, 5, 0, 0, plan.ISTLocation)
	book, err = st.Books(ctx, user.ID)
	if err != nil {
		t.Fatalf("Books Nov 5: %v", err)
	}
	if len(book.LiabilityEvents) != 1 || book.LiabilityEvents[0].Note != "Auto-pay" || book.LiabilityEvents[0].BillingMonth != "2026-11" {
		t.Fatalf("expected 1 Auto-pay event for 2026-11, got %+v", book.LiabilityEvents)
	}
	if book.Liabilities[0].Balance.String() != "91000.00" {
		t.Fatalf("expected balance 91000.00 after Nov EMI, got %s", book.Liabilities[0].Balance)
	}

	// Reload on Nov 5 is idempotent.
	book, err = st.Books(ctx, user.ID)
	if err != nil {
		t.Fatalf("Books reload Nov 5: %v", err)
	}
	if len(book.LiabilityEvents) != 1 {
		t.Fatalf("expected idempotent 1 event, got %d", len(book.LiabilityEvents))
	}

	// Undo Nov EMI -> balance restored and does NOT re-post on Nov 20.
	if _, err := st.DeleteLiabilityEvent(ctx, user.ID, loan.ID, book.LiabilityEvents[0].ID); err != nil {
		t.Fatalf("DeleteLiabilityEvent: %v", err)
	}
	nowIST = time.Date(2026, 11, 20, 12, 0, 0, 0, plan.ISTLocation)
	book, err = st.Books(ctx, user.ID)
	if err != nil {
		t.Fatalf("Books Nov 20 after undo: %v", err)
	}
	if len(book.LiabilityEvents) != 0 || book.Liabilities[0].Balance.String() != "100000.00" {
		t.Fatalf("expected undone Nov EMI not to re-post, events=%d bal=%s", len(book.LiabilityEvents), book.Liabilities[0].Balance)
	}

	// Dec 5 arrives -> future month auto-posts normally.
	nowIST = time.Date(2026, 12, 5, 9, 0, 0, 0, plan.ISTLocation)
	book, err = st.Books(ctx, user.ID)
	if err != nil {
		t.Fatalf("Books Dec 5: %v", err)
	}
	if len(book.LiabilityEvents) != 1 || book.LiabilityEvents[0].BillingMonth != "2026-12" {
		t.Fatalf("expected Dec 5 auto-pay event, got %+v", book.LiabilityEvents)
	}
}
