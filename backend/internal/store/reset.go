package store

import (
	"context"

	"github.com/jackc/pgx/v5"

	"quack/server/internal/plan"
)

var resetBookTables = []string{
	"spends",
	"scenario_placements",
	"scenarios",
	"subscription_payments",
	"subscriptions",
	"credit_card_events",
	"credit_cards",
	"month_actuals",
	"month_overrides",
	"template_lines",
	"line_categories",
	"commitments",
	"liability_events",
	"liabilities",
	"retirement",
	"positions",
	"balance_events",
	"period_rollups",
}

func (s *Store) ResetBook(ctx context.Context, userID string) (ResetResult, error) {
	backup, err := s.Export(ctx, userID)
	if err != nil {
		return ResetResult{}, err
	}
	now := s.clock()
	startMonth := plan.CurrentMonth(now)
	err = s.tx(ctx, func(tx pgx.Tx) error {
		for _, table := range resetBookTables {
			if _, err := tx.Exec(ctx, `DELETE FROM `+table+` WHERE user_id = $1`, userID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET imported_at = NULL WHERE id = $1`, userID); err != nil {
			return err
		}
		if err := ensureDefaultCategories(ctx, tx, userID); err != nil {
			return err
		}
		return seedStarterTemplate(ctx, tx, userID, startMonth)
	})
	if err != nil {
		return ResetResult{}, err
	}
	book, err := s.Books(ctx, userID)
	if err != nil {
		return ResetResult{}, err
	}
	return ResetResult{Backup: backup, Book: book}, nil
}