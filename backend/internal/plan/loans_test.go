package plan

import "testing"

func rupees(r int64) int64 { return r * 100 }

func TestCalculateEMIAndSimulateLoan(t *testing.T) {
	// ₹50,00,000 home loan @ 8.50% p.a. for 240 months -> exact PMT ₹43,391.16 -> ceiling ₹43,392
	principal := rupees(5000000)
	emi := CalculateEMI(principal, 8.5, 240)
	if emi != rupees(43392) {
		t.Fatalf("expected EMI ₹43,392 (4339200 paise), got %d paise", emi)
	}

	sched := SimulateLoan(principal, emi, 8.5)
	if sched.NegativeAmortization {
		t.Fatalf("unexpected negative amortization")
	}
	if sched.RemainingMonths != 240 {
		t.Fatalf("expected 240 months, got %d", sched.RemainingMonths)
	}
	if sched.RemainingPrincipalPaise != principal {
		t.Fatalf("expected principal %d, got %d", principal, sched.RemainingPrincipalPaise)
	}
	if sched.TotalRemainingPayable != sched.RemainingPrincipalPaise+sched.RemainingInterestPaise {
		t.Fatalf("total payable must equal principal + interest")
	}
	// First month interest on ₹50L @ 8.5% = 50,00,000 * 8.5 / 1200 = ₹35,416.67
	if sched.MonthlyInterestNowPaise != 3541667 {
		t.Fatalf("expected first month interest 3541667 paise, got %d", sched.MonthlyInterestNowPaise)
	}
}

func TestZeroInterestAndFinalFractionalEMI(t *testing.T) {
	sched := SimulateLoan(rupees(100000), rupees(30000), 0)
	if sched.RemainingMonths != 4 {
		t.Fatalf("expected 4 months, got %d", sched.RemainingMonths)
	}
	if sched.RemainingInterestPaise != 0 {
		t.Fatalf("expected 0 interest, got %d", sched.RemainingInterestPaise)
	}
	if sched.FinalEMIPaise != rupees(10000) {
		t.Fatalf("expected final EMI ₹10,000, got %d", sched.FinalEMIPaise)
	}
}

func TestRateCutAndHikeKeepEMI(t *testing.T) {
	// ₹40L remaining, EMI ₹40,000, 9.0% -> 8.25% keeping EMI same
	bal := rupees(4000000)
	emi := rupees(40000)
	cut := PreviewRateChange(bal, emi, 9.0, 8.25, "keep_emi")
	if cut.NegativeAmortization {
		t.Fatalf("unexpected negative amortization on rate cut")
	}
	if cut.NewEMIPaise != emi {
		t.Fatalf("expected EMI unchanged at %d, got %d", emi, cut.NewEMIPaise)
	}
	if cut.MonthsDelta >= 0 {
		t.Fatalf("expected rate cut to save months, got delta %d", cut.MonthsDelta)
	}
	if cut.InterestDeltaPaise >= 0 {
		t.Fatalf("expected rate cut to save interest, got delta %d", cut.InterestDeltaPaise)
	}

	// Rate hike 8.5% -> 9.5% keeping EMI same adds months and interest
	hike := PreviewRateChange(bal, emi, 8.5, 9.5, "keep_emi")
	if hike.NegativeAmortization {
		t.Fatalf("unexpected negative amortization at 9.5%% (monthly interest ~31.6k < 40k)")
	}
	if hike.MonthsDelta <= 0 {
		t.Fatalf("expected rate hike to extend tenure, got delta %d", hike.MonthsDelta)
	}
	if hike.InterestDeltaPaise <= 0 {
		t.Fatalf("expected rate hike to add interest, got delta %d", hike.InterestDeltaPaise)
	}
}

func TestRateChangeKeepTenure(t *testing.T) {
	bal := rupees(4000000)
	emi := rupees(40000)
	cut := PreviewRateChange(bal, emi, 9.0, 8.0, "keep_tenure")
	if cut.NewEMIPaise >= emi {
		t.Fatalf("expected lower EMI on rate cut with keep_tenure, got %d vs %d", cut.NewEMIPaise, emi)
	}
	if cut.After.RemainingMonths != cut.Before.RemainingMonths && cut.After.RemainingMonths != cut.Before.RemainingMonths-1 {
		t.Fatalf("expected tenure roughly preserved (%d vs %d)", cut.After.RemainingMonths, cut.Before.RemainingMonths)
	}
	if cut.InterestDeltaPaise >= 0 {
		t.Fatalf("expected interest saved, got %d", cut.InterestDeltaPaise)
	}
}

func TestNegativeAmortizationDetection(t *testing.T) {
	// ₹50L @ 12% -> ₹50,000/mo interest, EMI ₹45,000 -> negative amortization
	bal := rupees(5000000)
	emi := rupees(45000)
	sched := SimulateLoan(bal, emi, 12.0)
	if !sched.NegativeAmortization {
		t.Fatalf("expected negative amortization to be detected")
	}

	// Rate hike from 8.5% to 12.0% with keep_emi triggers negative amortization
	hike := PreviewRateChange(bal, emi, 8.5, 12.0, "keep_emi")
	if !hike.NegativeAmortization {
		t.Fatalf("expected rate hike to trigger negative amortization")
	}

	// Same hike with keep_tenure raises EMI so loan still amortizes cleanly
	hikeTenure := PreviewRateChange(bal, emi, 8.5, 12.0, "keep_tenure")
	if hikeTenure.NegativeAmortization {
		t.Fatalf("expected keep_tenure to raise EMI and avoid negative amortization")
	}
	if hikeTenure.NewEMIPaise <= rupees(50000) {
		t.Fatalf("expected new EMI > ₹50,000, got %d", hikeTenure.NewEMIPaise)
	}
}

func TestPrepaymentReduceTenureVsReduceEMI(t *testing.T) {
	bal := rupees(4000000)
	emi := rupees(40000)
	prepay := rupees(500000)

	reduceTenure := PreviewPrepayment(bal, emi, 8.5, prepay, "keep_emi")
	if reduceTenure.PaysOff {
		t.Fatalf("partial prepayment should not pay off full loan")
	}
	if reduceTenure.NewBalancePaise != rupees(3500000) {
		t.Fatalf("expected new balance ₹35L, got %d", reduceTenure.NewBalancePaise)
	}
	if reduceTenure.NewEMIPaise != emi {
		t.Fatalf("expected EMI unchanged under keep_emi")
	}
	if reduceTenure.MonthsSaved <= 0 || reduceTenure.InterestSavedPaise <= 0 {
		t.Fatalf("expected positive months and interest saved: %+v", reduceTenure)
	}

	reduceEMI := PreviewPrepayment(bal, emi, 8.5, prepay, "keep_tenure")
	if reduceEMI.NewEMIPaise >= emi {
		t.Fatalf("expected lower EMI under keep_tenure, got %d vs %d", reduceEMI.NewEMIPaise, emi)
	}
	if reduceEMI.InterestSavedPaise <= 0 {
		t.Fatalf("expected positive interest saved under keep_tenure")
	}
	// Reducing tenure saves more total interest than reducing EMI for the same prepayment.
	if reduceTenure.InterestSavedPaise <= reduceEMI.InterestSavedPaise {
		t.Fatalf("expected tenure reduction to save more interest (%d) than EMI reduction (%d)",
			reduceTenure.InterestSavedPaise, reduceEMI.InterestSavedPaise)
	}

	// Full payoff prepayment
	full := PreviewPrepayment(bal, emi, 8.5, rupees(4500000), "keep_emi")
	if !full.PaysOff || full.NewBalancePaise != 0 || full.InterestSavedPaise != full.Before.RemainingInterestPaise {
		t.Fatalf("expected full payoff preview, got %+v", full)
	}
}
