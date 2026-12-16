package store

import (
	"context"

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
	"wealth_events",
	"savings_accounts",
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
	err = s.tx(ctx, func(tx sqlTx) error {
		for _, table := range resetBookTables {
			if _, err := tx.Exec(ctx, `DELETE FROM `+table+` WHERE user_id = ?`, userID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET imported_at = NULL WHERE id = ?`, userID); err != nil {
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
