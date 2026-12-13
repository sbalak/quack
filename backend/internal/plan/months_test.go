package plan

import (
	"testing"
	"time"
)

func TestTodayISTAndClampedDayInMonth(t *testing.T) {
	// 2026-11-04 18:29 UTC is 2026-11-04 23:59 IST
	beforeMidnight := time.Date(2026, 11, 4, 18, 29, 0, 0, time.UTC)
	if got := TodayIST(beforeMidnight); got != "2026-11-04" {
		t.Fatalf("expected 2026-11-04 IST, got %s", got)
	}
	// 2026-11-04 18:30 UTC is 2026-11-05 00:00 IST
	atMidnight := time.Date(2026, 11, 4, 18, 30, 0, 0, time.UTC)
	if got := TodayIST(atMidnight); got != "2026-11-05" {
		t.Fatalf("expected 2026-11-05 IST, got %s", got)
	}

	cases := []struct {
		month string
		day   int
		want  string
	}{
		{"2026-02", 31, "2026-02-28"}, // non-leap Feb clamped
		{"2026-02", 29, "2026-02-28"},
		{"2026-02", 28, "2026-02-28"},
		{"2028-02", 31, "2028-02-29"}, // leap Feb clamped
		{"2028-02", 29, "2028-02-29"},
		{"2026-04", 31, "2026-04-30"}, // 30-day month clamped
		{"2026-04", 30, "2026-04-30"},
		{"2026-01", 31, "2026-01-31"},
		{"2026-11", 5, "2026-11-05"},
	}
	for _, tc := range cases {
		got, err := ClampedDayInMonth(tc.month, tc.day)
		if err != nil {
			t.Fatalf("ClampedDayInMonth(%q, %d) unexpected err: %v", tc.month, tc.day, err)
		}
		if got != tc.want {
			t.Fatalf("ClampedDayInMonth(%q, %d) = %s, want %s", tc.month, tc.day, got, tc.want)
		}
	}
}
