package plan

import "testing"

func TestFDMaturityYearlyIsSimpleCompoundOnce(t *testing.T) {
	got, ok := FDMaturityPaise(10_000_000, 8, 12, "yearly")
	if !ok {
		t.Fatal("expected a maturity amount")
	}
	if got != 10_800_000 {
		t.Fatalf("got %d paise, want 108000.00 rupees", got)
	}
}

func TestFDMaturityQuarterly(t *testing.T) {
	// 8% compounded quarterly for one year: (1.02)^4 = 1.08243216
	got, ok := FDMaturityPaise(10_000_000, 8, 12, "quarterly")
	if !ok {
		t.Fatal("expected a maturity amount")
	}
	if got != 10_824_322 {
		t.Fatalf("got %d paise, want 108243.22 rupees", got)
	}
}

func TestFDMaturitySimple(t *testing.T) {
	got, ok := FDMaturityPaise(10_000_000, 7, 12, "simple")
	if !ok || got != 10_700_000 {
		t.Fatalf("got %d ok=%v, want 107000.00", got, ok)
	}
}

func TestRDMaturityZeroRateIsInstallmentsOnly(t *testing.T) {
	got, ok := RDMaturityPaise(100_000, 0, 3)
	if !ok || got != 300_000 {
		t.Fatalf("got %d ok=%v, want 3000.00", got, ok)
	}
}

func TestRDMaturityCreditsQuarterlyInterest(t *testing.T) {
	got, ok := RDMaturityPaise(100_000, 6, 12)
	if !ok || got <= 1_200_000 {
		t.Fatalf("expected interest above 12000 rupees, got %d ok=%v", got, ok)
	}
}
