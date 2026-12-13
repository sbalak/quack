package plan

import (
	"reflect"
	"testing"
)

func TestMonthsToFreezeSinceStopsBeforeMinMonth(t *testing.T) {
	got, err := MonthsToFreezeSince("2026-11", "2026-09", map[string]struct{}{}, 36)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []string{"2026-10", "2026-09"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestMonthsToFreezeSinceEmptyWhenStartedThisMonth(t *testing.T) {
	got, err := MonthsToFreezeSince("2026-11", "2026-11", map[string]struct{}{}, 36)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("expected no frozen months when line starts in current month, got %v", got)
	}
}

func TestMonthsToFreezeSinceSkipsExistingOverrides(t *testing.T) {
	existing := map[string]struct{}{"2026-10": {}}
	got, err := MonthsToFreezeSince("2026-11", "2026-08", existing, 36)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []string{"2026-09", "2026-08"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}
