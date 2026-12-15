package store

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestCardAutoPayRequiresLifecycle(t *testing.T) {
	now := time.Date(2026, 12, 2, 12, 0, 0, 0, time.UTC)
	var in CreditCardInput
	if err := json.Unmarshal([]byte(`{
		"name":"HDFC Regalia","limit":500000,"used":12000,"dueDay":7,"statementDay":18,
		"minPay":600,"payMode":"full","active":true,"autoPay":true,"interestRate":42,"lender":"HDFC"
	}`), &in); err != nil {
		t.Fatal(err)
	}
	clean, err := resolveCard(in, nil, now)
	if err != nil {
		t.Fatal(err)
	}
	if !clean.AutoPay || clean.AutoPaySince != "2026-12-02" {
		t.Fatalf("expected autoPay since today IST, got autoPay=%v since=%q", clean.AutoPay, clean.AutoPaySince)
	}
	if clean.InterestRate == nil || *clean.InterestRate != 42 {
		t.Fatalf("expected interest 42, got %#v", clean.InterestRate)
	}
	if clean.Lender != "HDFC" {
		t.Fatalf("expected lender HDFC, got %q", clean.Lender)
	}
}

func TestCardPaymentReducesUsed(t *testing.T) {
	used := mustMoney(t, "10000")
	card := CreditCard{ID: "c1", Used: used, PayMode: "full", MinPay: mustMoney(t, "500"), Active: true}
	next, ev, err := applyCardPayment(card, CreditCardEventInput{
		EventType: "payment", EffectiveDate: "2026-12-07", BillingMonth: "2026-12",
	})
	if err != nil {
		t.Fatal(err)
	}
	if next.Used.Paise() != 0 {
		t.Fatalf("expected used cleared, got %s", next.Used.String())
	}
	if ev.Amount.Paise() != 1000000 {
		t.Fatalf("expected full payment 10000, got %s", ev.Amount.String())
	}
}

func TestSubscriptionAdvanceCadences(t *testing.T) {
	custom := 14
	cases := []struct {
		cadence string
		days    *int
		want    string
	}{
		{"monthly", nil, "2027-01-02"},
		{"quarterly", nil, "2027-03-02"},
		{"half_yearly", nil, "2027-06-02"},
		{"yearly", nil, "2027-12-02"},
		{"custom", &custom, "2026-12-16"},
	}
	for _, tc := range cases {
		got, err := advanceSubscriptionDue("2026-12-02", tc.cadence, tc.days)
		if err != nil {
			t.Fatalf("%s: %v", tc.cadence, err)
		}
		if got != tc.want {
			t.Fatalf("%s: want %s got %s", tc.cadence, tc.want, got)
		}
	}
}

func TestResolveSubscriptionDefaultsEmptyNextDue(t *testing.T) {
	now := time.Date(2026, 12, 2, 12, 0, 0, 0, time.UTC)
	var in SubscriptionInput
	if err := json.Unmarshal([]byte(`{
		"name":"Netflix","amount":649,"cadence":"monthly","customDays":null,"nextDue":"",
		"active":true,"autoPay":false,"appTag":"","paidVia":""
	}`), &in); err != nil {
		t.Fatal(err)
	}
	clean, err := resolveSubscription(in, nil, now)
	if err != nil {
		t.Fatal(err)
	}
	if clean.NextDue != "2026-12-02" {
		t.Fatalf("expected today IST next due, got %q", clean.NextDue)
	}
}

func TestSpendAppAndRailValidation(t *testing.T) {
	ok, err := validateSpendFields(SpendInput{
		SpentOn: "2026-12-01", Amount: mustMoney(t, "199"), Note: "lunch", AppTag: "Swiggy", PaidVia: "gpay",
	})
	if err != nil {
		t.Fatal(err)
	}
	if ok.AppTag != "Swiggy" || ok.PaidVia != "gpay" {
		t.Fatalf("unexpected tags %#v", ok)
	}
	custom, err := validateSpendFields(SpendInput{
		SpentOn: "2026-12-01", Amount: mustMoney(t, "199"), PaidVia: "  PhonePe  ",
	})
	if err != nil || custom.PaidVia != "PhonePe" {
		t.Fatalf("custom paid via = %#v err=%v", custom.PaidVia, err)
	}
	if _, err := validateSpendFields(SpendInput{
		SpentOn: "2026-12-01", Amount: mustMoney(t, "199"), PaidVia: strings.Repeat("a", 41),
	}); err == nil {
		t.Fatal("expected paid via length error")
	}
}
