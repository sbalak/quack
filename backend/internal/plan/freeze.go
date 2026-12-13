package plan

// FreezeWindow is how many past months keep the previous plan amount.
const FreezeWindow = 36

// MonthsToFreeze returns the past months, newest first, whose plan amount should be
// locked to the previous baseline. current itself is not included, and months that
// already have an override are left out so their amount is not rewritten.
// Future months are not included: they follow the new baseline.
func MonthsToFreeze(current string, existing map[string]struct{}, window int) ([]string, error) {
	return MonthsToFreezeSince(current, "", existing, window)
}

// MonthsToFreezeSince is like MonthsToFreeze, stopping before minMonth when non-empty
// so lines never backfill phantom overrides into months before they existed.
func MonthsToFreezeSince(current, minMonth string, existing map[string]struct{}, window int) ([]string, error) {
	if err := ParseMonth(current); err != nil {
		return nil, err
	}
	if minMonth != "" {
		if err := ParseMonth(minMonth); err != nil {
			return nil, err
		}
	}
	if window < 0 {
		window = 0
	}
	out := make([]string, 0, window)
	for offset := 1; offset <= window; offset++ {
		month, err := ShiftMonth(current, -offset)
		if err != nil {
			return nil, err
		}
		if minMonth != "" && month < minMonth {
			break
		}
		if _, ok := existing[month]; ok {
			continue
		}
		out = append(out, month)
	}
	return out, nil
}
