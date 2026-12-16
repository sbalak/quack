package store

import (
	"context"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

type wealthName struct {
	Name string
	Kind string
}

func wealthKey(entityType, entityID string) string {
	return entityType + ":" + entityID
}

func cleanNote(note string) (string, error) {
	note = strings.TrimSpace(note)
	if utf8.RuneCountInString(note) > 500 {
		return "", bad("Note is too long.")
	}
	return note, nil
}

func cleanDay(value, today, label string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		value = today
	}
	if err := plan.ParseDay(value); err != nil {
		return "", bad(label + " must look like 2026-12-16.")
	}
	return value, nil
}

func dayTime(day string) time.Time {
	parsed, err := time.ParseInLocation("2006-01-02", day, plan.ISTLocation)
	if err != nil {
		return time.Now().In(plan.ISTLocation)
	}
	return parsed.Add(12 * time.Hour)
}

func nullableFloat(v *float64) any {
	if v == nil {
		return nil
	}
	return *v
}

func nullableInt(v *int) any {
	if v == nil {
		return nil
	}
	return *v
}

func insertWealthEvent(ctx context.Context, tx sqlTx, userID string, ev WealthEvent) (WealthEvent, error) {
	if ev.ID == "" {
		id, err := newID()
		if err != nil {
			return WealthEvent{}, err
		}
		ev.ID = id
	}
	row := tx.QueryRow(ctx, `
		INSERT INTO wealth_events (
			id, user_id, entity_type, entity_id, event_type, effective_date,
			amount, balance_after, rate_after, maturity_date_after, opened_savings_id, note
		)
		OUTPUT `+insertedCols(wealthEventCols)+`
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ev.ID, userID, ev.EntityType, ev.EntityID, ev.EventType, ev.EffectiveDate,
		ev.Amount.String(), ev.BalanceAfter.String(), nullableFloat(ev.RateAfter),
		nullableText(ev.MaturityDateAfter), nullableText(ev.OpenedSavingsID), ev.Note)
	return scanWealthEvent(row)
}

// ensureOpeningBalance records the balance we already had, dated when the row
// was created, the first time that holding changes. Later months can then show
// the drop without erasing the earlier figure.
func ensureOpeningBalance(ctx context.Context, tx sqlTx, userID, entityType, entityID string, createdAt time.Time, previous money.Money, notAfter string) error {
	var n int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM wealth_events
		WHERE user_id = ? AND entity_type = ? AND entity_id = ?`,
		userID, entityType, entityID).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	if createdAt.IsZero() {
		createdAt = time.Now()
	}
	openDay := plan.CurrentDay(createdAt)
	if notAfter != "" && openDay > notAfter {
		openDay = notAfter
	}
	_, err := insertWealthEvent(ctx, tx, userID, WealthEvent{
		EntityType:    entityType,
		EntityID:      entityID,
		EventType:     "open",
		EffectiveDate: openDay,
		Amount:        previous,
		BalanceAfter:  previous,
	})
	return err
}

func (s *Store) deleteWealthEntity(ctx context.Context, userID, id, entityType, deleteSQL string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		if _, err := tx.Exec(ctx, `
			DELETE FROM wealth_events
			WHERE user_id = ? AND entity_type = ? AND entity_id = ?`, userID, entityType, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, deleteSQL, id, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return clearHistory(ctx, tx, userID, entityType, id)
	})
}

func applyPositionEvent(pos Position, in WealthEventInput, today string) (Position, WealthEvent, error) {
	if pos.Status == "" {
		pos.Status = "active"
	}
	eventType := strings.TrimSpace(strings.ToLower(in.EventType))
	if err := oneOf(eventType, []string{"withdrawal", "contribution"}, "Action"); err != nil {
		return Position{}, WealthEvent{}, err
	}
	day, err := cleanDay(in.EffectiveDate, today, "Date")
	if err != nil {
		return Position{}, WealthEvent{}, err
	}
	note, err := cleanNote(in.Note)
	if err != nil {
		return Position{}, WealthEvent{}, err
	}
	if in.Amount.Paise() <= 0 {
		return Position{}, WealthEvent{}, bad("Amount must be greater than zero.")
	}
	next := pos
	ev := WealthEvent{
		EntityType:    "position",
		EntityID:      pos.ID,
		EventType:     eventType,
		EffectiveDate: day,
		Note:          note,
	}
	switch eventType {
	case "withdrawal":
		if pos.Status == "withdrawn" || pos.Current.Paise() == 0 {
			return Position{}, WealthEvent{}, bad("This holding is already withdrawn.")
		}
		if in.Amount.Paise() > pos.Current.Paise() {
			return Position{}, WealthEvent{}, bad("Withdrawal is larger than the current value.")
		}
		remaining, err := money.FromPaise(pos.Current.Paise() - in.Amount.Paise())
		if err != nil {
			return Position{}, WealthEvent{}, err
		}
		investedPaise := int64(0)
		if pos.Current.Paise() > 0 {
			investedPaise = pos.Invested.Paise() * remaining.Paise() / pos.Current.Paise()
		}
		invested, err := money.FromPaise(investedPaise)
		if err != nil {
			return Position{}, WealthEvent{}, err
		}
		next.Current = remaining
		next.Invested = invested
		if remaining.Paise() == 0 {
			next.Status = "withdrawn"
		}
		ev.Amount = in.Amount
		ev.BalanceAfter = remaining
	case "contribution":
		current, err := money.FromPaise(pos.Current.Paise() + in.Amount.Paise())
		if err != nil {
			return Position{}, WealthEvent{}, err
		}
		invested, err := money.FromPaise(pos.Invested.Paise() + in.Amount.Paise())
		if err != nil {
			return Position{}, WealthEvent{}, err
		}
		next.Current = current
		next.Invested = invested
		next.Status = "active"
		ev.Amount = in.Amount
		ev.BalanceAfter = current
	}
	return next, ev, nil
}

func (s *Store) CreatePositionEvent(ctx context.Context, userID, positionID string, in WealthEventInput) (PositionEventResult, error) {
	if !ValidID(positionID) {
		return PositionEventResult{}, missing()
	}
	today := plan.TodayIST(s.clock())
	var result PositionEventResult
	err := s.tx(ctx, func(tx sqlTx) error {
		pos, err := scanPosition(tx.QueryRow(ctx, `
			SELECT `+positionCols+` FROM positions WITH (UPDLOCK, ROWLOCK) WHERE id = ? AND user_id = ?`, positionID, userID))
		if err != nil {
			return err
		}
		next, ev, err := applyPositionEvent(pos, in, today)
		if err != nil {
			return err
		}
		if err := ensureOpeningBalance(ctx, tx, userID, "position", pos.ID, pos.CreatedAt, pos.Current, ev.EffectiveDate); err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			UPDATE positions
			SET invested = ?, [current] = ?, status = ?, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(positionCols)+`
			WHERE id = ? AND user_id = ?`,
			next.Invested.String(), next.Current.String(), next.Status, positionID, userID)
		result.Position, err = scanPosition(row)
		if err != nil {
			return err
		}
		result.Event, err = insertWealthEvent(ctx, tx, userID, ev)
		if err != nil {
			return err
		}
		return recordBalance(ctx, tx, userID, "position", positionID, "current", next.Current, &pos.Current, dayTime(ev.EffectiveDate), ev.EventType)
	})
	return result, err
}

// synthesizeUntouched shows holdings that have never been changed at the value
// they have now, starting from the day they were added. A later withdrawal
// stores the old figure first, so last year still shows it.
func synthesizeUntouched(events []WealthEvent, positions []Position, retirement []Retirement, savings []SavingsAccount, today string) []WealthEvent {
	seen := map[string]bool{}
	for _, ev := range events {
		seen[wealthKey(ev.EntityType, ev.EntityID)] = true
	}
	out := append([]WealthEvent(nil), events...)
	add := func(entityType, id, day string, amount money.Money, at time.Time) {
		if seen[wealthKey(entityType, id)] {
			return
		}
		if day == "" {
			day = today
		}
		out = append(out, WealthEvent{
			EntityType:    entityType,
			EntityID:      id,
			EventType:     "open",
			EffectiveDate: day,
			Amount:        amount,
			BalanceAfter:  amount,
			CreatedAt:     at,
		})
	}
	for _, item := range positions {
		add("position", item.ID, plan.CurrentDay(item.CreatedAt), item.Current, item.CreatedAt)
	}
	for _, item := range retirement {
		add("retirement", item.ID, plan.CurrentDay(item.CreatedAt), item.Balance, item.CreatedAt)
	}
	for _, item := range savings {
		add("savings", item.ID, item.StartDate, item.Current, item.CreatedAt)
	}
	return out
}

func BuildWealthTimeline(events []WealthEvent, labels map[string]wealthName, today string) (WealthTimeline, error) {
	out := WealthTimeline{Months: []WealthPoint{}, Years: []WealthPoint{}}
	if len(events) == 0 || len(today) < 7 {
		return out, nil
	}
	sorted := append([]WealthEvent(nil), events...)
	sort.SliceStable(sorted, func(i, j int) bool {
		if sorted[i].EffectiveDate != sorted[j].EffectiveDate {
			return sorted[i].EffectiveDate < sorted[j].EffectiveDate
		}
		if !sorted[i].CreatedAt.Equal(sorted[j].CreatedAt) {
			return sorted[i].CreatedAt.Before(sorted[j].CreatedAt)
		}
		return sorted[i].ID < sorted[j].ID
	})
	if len(sorted[0].EffectiveDate) < 7 {
		return out, nil
	}
	startMonth := sorted[0].EffectiveDate[:7]
	endMonth := today[:7]
	if startMonth > endMonth {
		endMonth = startMonth
	}
	months := monthsFrom(startMonth, endMonth)
	if len(months) > 240 {
		months = months[len(months)-240:]
	}
	for _, month := range months {
		point, err := snapshotAt(sorted, labels, month)
		if err != nil {
			return WealthTimeline{}, err
		}
		out.Months = append(out.Months, point)
	}
	startYear, err := strconv.Atoi(months[0][:4])
	if err != nil {
		return out, nil
	}
	endYear, err := strconv.Atoi(endMonth[:4])
	if err != nil {
		return out, nil
	}
	currentYear, err := strconv.Atoi(today[:4])
	if err != nil {
		currentYear = endYear
	}
	for year := startYear; year <= endYear; year++ {
		month := endMonth
		if year < currentYear {
			month = strconv.Itoa(year) + "-12"
		}
		point, err := snapshotAt(sorted, labels, month)
		if err != nil {
			return WealthTimeline{}, err
		}
		point.Period = strconv.Itoa(year)
		out.Years = append(out.Years, point)
	}
	return out, nil
}

func monthsFrom(start, end string) []string {
	var out []string
	cur := start
	for {
		out = append(out, cur)
		if cur >= end || len(out) > 600 {
			break
		}
		next, err := plan.ShiftMonth(cur, 1)
		if err != nil || next == cur {
			break
		}
		cur = next
	}
	return out
}

func snapshotAt(events []WealthEvent, labels map[string]wealthName, month string) (WealthPoint, error) {
	latest := map[string]WealthEvent{}
	var order []string
	for _, ev := range events {
		if len(ev.EffectiveDate) < 7 || ev.EffectiveDate[:7] > month {
			continue
		}
		key := wealthKey(ev.EntityType, ev.EntityID)
		if _, ok := latest[key]; !ok {
			order = append(order, key)
		}
		latest[key] = ev
	}
	lines := make([]WealthLine, 0, len(order))
	var total int64
	for _, key := range order {
		ev := latest[key]
		label := labels[key]
		name := label.Name
		if name == "" {
			name = "Holding"
		}
		kind := label.Kind
		if kind == "" {
			kind = ev.EntityType
		}
		lines = append(lines, WealthLine{
			EntityType: ev.EntityType,
			EntityID:   ev.EntityID,
			Name:       name,
			Kind:       kind,
			Amount:     ev.BalanceAfter,
		})
		total += ev.BalanceAfter.Paise()
	}
	sort.Slice(lines, func(i, j int) bool {
		if lines[i].Name != lines[j].Name {
			return lines[i].Name < lines[j].Name
		}
		return lines[i].EntityID < lines[j].EntityID
	})
	sum, err := money.FromPaise(total)
	if err != nil {
		return WealthPoint{}, err
	}
	if lines == nil {
		lines = []WealthLine{}
	}
	return WealthPoint{Period: month, Total: sum, Lines: lines}, nil
}
