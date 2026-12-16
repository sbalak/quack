package store

import (
	"context"
	"time"

	"quack/server/internal/money"
	"quack/server/internal/plan"
)

// recordBalance appends export history. GET /v1/books does not read these tables.
// An unchanged amount writes nothing.
func recordBalance(ctx context.Context, tx sqlTx, userID, entityType, entityID, field string, amount money.Money, previous *money.Money, at time.Time, source string) error {
	if previous != nil && previous.Equal(amount) {
		return nil
	}
	var prev any
	if previous != nil {
		prev = previous.String()
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO balance_events (user_id, entity_type, entity_id, field, amount, previous_amount, recorded_at, source)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		userID, entityType, entityID, field, amount.String(), prev, at.UTC(), source); err != nil {
		return err
	}
	periods := []struct {
		period string
		kind   string
	}{
		{plan.CurrentDay(at), "day"},
		{plan.CurrentMonth(at), "month"},
		{plan.CurrentYear(at), "year"},
	}
	for _, period := range periods {
		if _, err := tx.Exec(ctx, `
			MERGE period_rollups AS t
			USING (SELECT ? AS user_id, ? AS period, ? AS period_kind, ? AS entity_type, ? AS entity_id, ? AS metric) AS s
			ON t.user_id = s.user_id AND t.period = s.period AND t.period_kind = s.period_kind
			   AND t.entity_type = s.entity_type AND t.entity_id = s.entity_id AND t.metric = s.metric
			WHEN MATCHED THEN
				UPDATE SET amount = ?, updated_at = ?
			WHEN NOT MATCHED THEN
				INSERT (user_id, period, period_kind, entity_type, entity_id, metric, amount, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
			userID, period.period, period.kind, entityType, entityID, field,
			amount.String(), at.UTC(),
			userID, period.period, period.kind, entityType, entityID, field, amount.String(), at.UTC()); err != nil {
			return err
		}
	}
	return nil
}

func clearHistory(ctx context.Context, tx sqlTx, userID, entityType, entityID string) error {
	if _, err := tx.Exec(ctx, `DELETE FROM balance_events WHERE user_id = ? AND entity_type = ? AND entity_id = ?`, userID, entityType, entityID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `DELETE FROM period_rollups WHERE user_id = ? AND entity_type = ? AND entity_id = ?`, userID, entityType, entityID)
	return err
}

func listEvents(ctx context.Context, q querier, userID string) ([]BalanceEvent, error) {
	rows, err := q.Query(ctx, `
		SELECT LOWER(CONVERT(varchar(36), id)), entity_type, LOWER(CONVERT(varchar(36), entity_id)), field, amount, previous_amount, recorded_at, source
		FROM balance_events
		WHERE user_id = ?
		ORDER BY recorded_at DESC, id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BalanceEvent{}
	for rows.Next() {
		var event BalanceEvent
		var amount string
		var previous *string
		if err := rows.Scan(&event.ID, &event.EntityType, &event.EntityID, &event.Field, &amount, &previous, &event.RecordedAt, &event.Source); err != nil {
			return nil, err
		}
		parsed, err := money.Parse(amount)
		if err != nil {
			return nil, err
		}
		event.Amount = parsed
		if previous != nil {
			prev, err := money.Parse(*previous)
			if err != nil {
				return nil, err
			}
			event.PreviousAmount = &prev
		}
		out = append(out, event)
	}
	return out, rows.Err()
}

func listRollups(ctx context.Context, q querier, userID string) ([]PeriodRollup, error) {
	rows, err := q.Query(ctx, `
		SELECT period, period_kind, entity_type, LOWER(CONVERT(varchar(36), entity_id)), metric, amount, updated_at
		FROM period_rollups
		WHERE user_id = ?
		ORDER BY period DESC, entity_type, entity_id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PeriodRollup{}
	for rows.Next() {
		var roll PeriodRollup
		var amount string
		if err := rows.Scan(&roll.Period, &roll.PeriodKind, &roll.EntityType, &roll.EntityID, &roll.Metric, &amount, &roll.UpdatedAt); err != nil {
			return nil, err
		}
		parsed, err := money.Parse(amount)
		if err != nil {
			return nil, err
		}
		roll.Amount = parsed
		out = append(out, roll)
	}
	return out, rows.Err()
}
