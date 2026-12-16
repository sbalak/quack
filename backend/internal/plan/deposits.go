package plan

import "math"

// FDMaturityPaise estimates an Indian fixed deposit at maturity.
// annualPercent is the nominal annual rate, months is the tenure,
// and compounding is simple, monthly, quarterly, half_yearly, or yearly.
// Quarterly compounding is the usual bank convention.
func FDMaturityPaise(principal int64, annualPercent float64, months int, compounding string) (int64, bool) {
	if principal <= 0 || months <= 0 {
		return principal, principal >= 0
	}
	if annualPercent == 0 {
		return principal, true
	}
	years := float64(months) / 12
	rate := annualPercent / 100
	var factor float64
	if n := compoundsPerYear(compounding); n == 0 {
		factor = 1 + rate*years
	} else {
		factor = math.Pow(1+rate/float64(n), float64(n)*years)
	}
	return roundPaise(float64(principal) * factor)
}

// RDMaturityPaise estimates a recurring deposit: one installment at the
// start of each month, compounded on each quarter end (the usual RD rule).
func RDMaturityPaise(installment int64, annualPercent float64, months int) (int64, bool) {
	if installment <= 0 || months <= 0 {
		return 0, installment >= 0 && months >= 0
	}
	balance := float64(0)
	quarterly := annualPercent / 400
	for month := 1; month <= months; month++ {
		balance += float64(installment)
		if month%3 == 0 && quarterly != 0 {
			balance += balance * quarterly
		}
	}
	return roundPaise(balance)
}

func compoundsPerYear(compounding string) int {
	switch compounding {
	case "monthly":
		return 12
	case "quarterly":
		return 4
	case "half_yearly":
		return 2
	case "yearly":
		return 1
	default:
		return 0
	}
}

func roundPaise(value float64) (int64, bool) {
	if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 || value > 99999999999999 {
		return 0, false
	}
	return int64(math.Round(value)), true
}
