package plan

import "math"

// MaxLoanMonths caps amortization simulation at 50 years so pathological inputs cannot loop forever.
const MaxLoanMonths = 600

// EMISplit is the interest and principal breakdown for a single reducing-balance monthly payment.
type EMISplit struct {
	InterestPaise        int64
	PrincipalPaise       int64
	TotalPaise           int64
	BalanceAfterPaise    int64
	NegativeAmortization bool
}

// LoanSchedule summarizes a forward reducing-balance loan projection.
type LoanSchedule struct {
	RemainingMonths          int
	RemainingPrincipalPaise  int64
	RemainingInterestPaise   int64
	TotalRemainingPayable    int64
	FinalEMIPaise            int64
	MonthlyInterestNowPaise  int64
	NegativeAmortization     bool
	Capped                   bool
}

// RateChangePreview compares remaining schedule before and after an interest rate update.
type RateChangePreview struct {
	Before               LoanSchedule
	After                LoanSchedule
	NewEMIPaise          int64
	MonthsDelta          int   // negative means months saved
	InterestDeltaPaise   int64 // negative means interest saved
	NegativeAmortization bool
}

// PrepaymentPreview compares remaining schedule before and after a lump-sum principal prepayment.
type PrepaymentPreview struct {
	Before             LoanSchedule
	After              LoanSchedule
	NewBalancePaise    int64
	NewEMIPaise        int64
	MonthsSaved        int
	InterestSavedPaise int64
	PaysOff            bool
}

// MonthlyInterestPaise computes one month of reducing-balance interest rounded half away from zero to paise.
func MonthlyInterestPaise(balancePaise int64, annualRate float64) int64 {
	if balancePaise <= 0 || annualRate <= 0 {
		return 0
	}
	return int64(math.Round(float64(balancePaise) * (annualRate / 1200.0)))
}

// SplitEMI splits a monthly payment into interest and principal for a reducing-balance loan.
func SplitEMI(balancePaise, paymentPaise int64, annualRate float64) EMISplit {
	if balancePaise <= 0 {
		return EMISplit{}
	}
	interest := MonthlyInterestPaise(balancePaise, annualRate)
	if paymentPaise <= 0 {
		return EMISplit{
			InterestPaise:        interest,
			BalanceAfterPaise:    balancePaise,
			NegativeAmortization: interest > 0,
		}
	}
	if paymentPaise <= interest {
		return EMISplit{
			InterestPaise:        interest,
			PrincipalPaise:       0,
			TotalPaise:           paymentPaise,
			BalanceAfterPaise:    balancePaise,
			NegativeAmortization: true,
		}
	}
	principal := paymentPaise - interest
	total := paymentPaise
	if principal >= balancePaise {
		principal = balancePaise
		total = principal + interest
	}
	return EMISplit{
		InterestPaise:     interest,
		PrincipalPaise:    principal,
		TotalPaise:        total,
		BalanceAfterPaise: balancePaise - principal,
	}
}

// CalculateEMI returns the standard monthly EMI (rounded up to whole rupees, stored in paise)
// required to amortize principalPaise over months at annualRate% p.a. without spilling into an extra month.
func CalculateEMI(principalPaise int64, annualRate float64, months int) int64 {
	if principalPaise <= 0 || months <= 0 {
		return 0
	}
	if annualRate <= 0 {
		rupees := math.Ceil(float64(principalPaise) / 100.0 / float64(months))
		return int64(rupees) * 100
	}
	r := annualRate / 1200.0
	factor := math.Pow(1+r, float64(months))
	emiPaise := float64(principalPaise) * r * factor / (factor - 1)
	// Round up to the next whole rupee so rounding never adds a tiny residual month N+1.
	return int64(math.Ceil(emiPaise/100.0)) * 100
}

// SimulateLoan runs a month-by-month reducing-balance amortization from the current principal.
func SimulateLoan(balancePaise, emiPaise int64, annualRate float64) LoanSchedule {
	if balancePaise <= 0 {
		return LoanSchedule{}
	}
	firstInterest := MonthlyInterestPaise(balancePaise, annualRate)
	if emiPaise <= 0 || emiPaise <= firstInterest {
		return LoanSchedule{
			RemainingPrincipalPaise: balancePaise,
			MonthlyInterestNowPaise: firstInterest,
			NegativeAmortization:    true,
		}
	}

	remaining := balancePaise
	var totalInterest int64
	var finalEMI int64
	months := 0
	for remaining > 0 && months < MaxLoanMonths {
		split := SplitEMI(remaining, emiPaise, annualRate)
		if split.NegativeAmortization || split.PrincipalPaise <= 0 {
			return LoanSchedule{
				RemainingPrincipalPaise: balancePaise,
				MonthlyInterestNowPaise: firstInterest,
				NegativeAmortization:    true,
			}
		}
		totalInterest += split.InterestPaise
		remaining = split.BalanceAfterPaise
		finalEMI = split.TotalPaise
		months++
	}

	return LoanSchedule{
		RemainingMonths:         months,
		RemainingPrincipalPaise: balancePaise,
		RemainingInterestPaise:  totalInterest,
		TotalRemainingPayable:   balancePaise + totalInterest,
		FinalEMIPaise:           finalEMI,
		MonthlyInterestNowPaise: firstInterest,
		Capped:                  remaining > 0,
	}
}

// PreviewRateChange models an interest rate update under keep_emi (adjust tenure) or keep_tenure (adjust EMI).
func PreviewRateChange(balancePaise, currentEMIPaise int64, oldRate, newRate float64, recalcMode string) RateChangePreview {
	before := SimulateLoan(balancePaise, currentEMIPaise, oldRate)
	newEMI := currentEMIPaise
	if recalcMode == "keep_tenure" && !before.NegativeAmortization && before.RemainingMonths > 0 {
		newEMI = CalculateEMI(balancePaise, newRate, before.RemainingMonths)
	}
	after := SimulateLoan(balancePaise, newEMI, newRate)
	return RateChangePreview{
		Before:               before,
		After:                after,
		NewEMIPaise:          newEMI,
		MonthsDelta:          after.RemainingMonths - before.RemainingMonths,
		InterestDeltaPaise:   after.RemainingInterestPaise - before.RemainingInterestPaise,
		NegativeAmortization: after.NegativeAmortization,
	}
}

// PreviewPrepayment models a lump-sum principal prepayment under keep_emi (reduce tenure) or keep_tenure (reduce EMI).
func PreviewPrepayment(balancePaise, currentEMIPaise int64, annualRate float64, prepayPaise int64, recalcMode string) PrepaymentPreview {
	before := SimulateLoan(balancePaise, currentEMIPaise, annualRate)
	if prepayPaise < 0 {
		prepayPaise = 0
	}
	newBalance := balancePaise - prepayPaise
	if newBalance <= 0 {
		return PrepaymentPreview{
			Before:             before,
			After:              LoanSchedule{},
			NewBalancePaise:    0,
			NewEMIPaise:        0,
			MonthsSaved:        before.RemainingMonths,
			InterestSavedPaise: before.RemainingInterestPaise,
			PaysOff:            true,
		}
	}
	newEMI := currentEMIPaise
	if recalcMode == "keep_tenure" && !before.NegativeAmortization && before.RemainingMonths > 0 {
		newEMI = CalculateEMI(newBalance, annualRate, before.RemainingMonths)
	}
	after := SimulateLoan(newBalance, newEMI, annualRate)
	return PrepaymentPreview{
		Before:             before,
		After:              after,
		NewBalancePaise:    newBalance,
		NewEMIPaise:        newEMI,
		MonthsSaved:        before.RemainingMonths - after.RemainingMonths,
		InterestSavedPaise: before.RemainingInterestPaise - after.RemainingInterestPaise,
		PaysOff:            false,
	}
}
