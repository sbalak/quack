// Package plan is the calendar used by freeze and from-logged month windows.
// Months are YYYY-MM. "Now" is the clock in Asia/Kolkata.
package plan

import (
	"fmt"
	_ "time/tzdata"

	"time"
)

// ISTLocation is fixed India Standard Time (UTC+05:30), independent of OS tzdata.
var ISTLocation = time.FixedZone("IST", 5*3600+30*60)

var india *time.Location

func init() {
	loc, err := time.LoadLocation("Asia/Kolkata")
	if err != nil {
		loc = ISTLocation
	}
	india = loc
}

func ParseMonth(month string) error {
	if len(month) != 7 {
		return errMonth
	}
	parsed, err := time.Parse("2006-01", month)
	if err != nil || parsed.Format("2006-01") != month {
		return errMonth
	}
	return nil
}

func ParseDay(day string) error {
	if len(day) != 10 {
		return errDay
	}
	parsed, err := time.Parse("2006-01-02", day)
	if err != nil || parsed.Format("2006-01-02") != day {
		return errDay
	}
	return nil
}

func ShiftMonth(month string, delta int) (string, error) {
	if err := ParseMonth(month); err != nil {
		return "", err
	}
	parsed, _ := time.Parse("2006-01", month)
	return parsed.AddDate(0, delta, 0).Format("2006-01"), nil
}

// CurrentMonth is the calendar month in India. Plan freezes use the same clock as the rupee books.
func CurrentMonth(now time.Time) string {
	return now.In(india).Format("2006-01")
}

func CurrentDay(now time.Time) string {
	return now.In(india).Format("2006-01-02")
}

func CurrentYear(now time.Time) string {
	return now.In(india).Format("2006")
}

// AddMonthsDay returns the calendar date months after day (YYYY-MM-DD).
func AddMonthsDay(day string, months int) (string, error) {
	if err := ParseDay(day); err != nil {
		return "", err
	}
	parsed, _ := time.Parse("2006-01-02", day)
	return parsed.AddDate(0, months, 0).Format("2006-01-02"), nil
}

// TodayIST returns the YYYY-MM-DD calendar date in fixed IST (UTC+05:30).
func TodayIST(now time.Time) string {
	return now.In(ISTLocation).Format("2006-01-02")
}

// ClampedDayInMonth returns YYYY-MM-DD for the given YYYY-MM month and 1..31 day,
// clamping day to the month's last calendar day (e.g. Feb 28/29, Apr 30).
func ClampedDayInMonth(month string, day int) (string, error) {
	if err := ParseMonth(month); err != nil {
		return "", err
	}
	parsed, _ := time.Parse("2006-01", month)
	year, m := parsed.Year(), parsed.Month()
	lastDay := time.Date(year, m+1, 0, 0, 0, 0, 0, time.UTC).Day()
	if day < 1 {
		day = 1
	} else if day > lastDay {
		day = lastDay
	}
	return fmt.Sprintf("%04d-%02d-%02d", year, int(m), day), nil
}

// MonthRange is the half-open date window [start, end) for a YYYY-MM.
func MonthRange(month string) (start, end string, err error) {
	if err = ParseMonth(month); err != nil {
		return "", "", err
	}
	next, err := ShiftMonth(month, 1)
	if err != nil {
		return "", "", err
	}
	return month + "-01", next + "-01", nil
}

type monthError string

func (e monthError) Error() string { return string(e) }

const (
	errMonth monthError = "Month must look like 2026-11."
	errDay   monthError = "Date must look like 2026-11-24."
)
