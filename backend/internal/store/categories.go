package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"unicode"

	"quack/server/internal/plan"
)

const categoryCols = `LOWER(CONVERT(varchar(36), id)), [key], label, kind, sort, builtin, created_at, updated_at`

func scanCategory(row scanner) (LineCategory, error) {
	var item LineCategory
	err := row.Scan(&item.ID, &item.Key, &item.Label, &item.Kind, &item.Sort, &item.Builtin, &item.CreatedAt, &item.UpdatedAt)
	if noRows(err) {
		return LineCategory{}, missing()
	}
	if err != nil {
		return LineCategory{}, err
	}
	return item, nil
}

func loadCategories(ctx context.Context, q querier, userID string) ([]LineCategory, error) {
	rows, err := q.Query(ctx, `
		SELECT `+categoryCols+`
		FROM line_categories
		WHERE user_id = ?
		ORDER BY sort, created_at, id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []LineCategory
	for rows.Next() {
		item, err := scanCategory(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func ensureDefaultCategories(ctx context.Context, tx sqlTx, userID string) error {
	_, err := tx.Exec(ctx, `
		IF NOT EXISTS (SELECT 1 FROM line_categories WHERE user_id = ? AND [key] = 'income')
			INSERT INTO line_categories (user_id, [key], label, kind, sort, builtin)
			VALUES (?, 'income', 'Income', 'income', 0, 1);`, userID, userID)
	return err
}

type starterLine struct {
	Name   string
	Group  string
	Amount string
	Sort   int
}

type sampleExpense struct {
	Key      string
	Label    string
	Sort     int
	LineName string
	Amount   string
}

const starterSalaryAmount = "100000"

// Income stays a built-in bucket. Expense samples are ordinary categories so a
// new book can rename, remove, and replace them.
var starterLines = []starterLine{
	{"Salary", "income", starterSalaryAmount, 1},
}

var sampleExpenses = []sampleExpense{
	{Key: "housing", Label: "Housing", Sort: 1, LineName: "Rent", Amount: "25000"},
	{Key: "groceries", Label: "Groceries", Sort: 2, LineName: "Groceries", Amount: "8000"},
}

func seedStarterTemplate(ctx context.Context, tx sqlTx, userID, startMonth string) error {
	if err := ensureDefaultCategories(ctx, tx, userID); err != nil {
		return err
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM template_lines WHERE user_id = ?`, userID).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	for _, row := range starterLines {
		if err := insertStarterLine(ctx, tx, userID, startMonth, row.Group, row.Name, row.Amount, row.Sort); err != nil {
			return err
		}
	}
	return insertSampleExpenses(ctx, tx, userID, startMonth)
}

func insertStarterLine(ctx context.Context, tx sqlTx, userID, startMonth, group, name, amount string, sort int) error {
	id, err := newID()
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO template_lines (id, user_id, grp, name, amount, sort, start_month)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id, userID, group, name, amount, sort, startMonth)
	return err
}

func insertSampleExpenses(ctx context.Context, tx sqlTx, userID, startMonth string) error {
	for _, sample := range sampleExpenses {
		if _, err := tx.Exec(ctx, `
			IF NOT EXISTS (SELECT 1 FROM line_categories WHERE user_id = ? AND [key] = ?)
				INSERT INTO line_categories (user_id, [key], label, kind, sort, builtin)
				VALUES (?, ?, ?, 'expense', ?, 0);`,
			userID, sample.Key, userID, sample.Key, sample.Label, sample.Sort); err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM template_lines WHERE user_id = ? AND grp = ?`, userID, sample.Key).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			continue
		}
		if err := insertStarterLine(ctx, tx, userID, startMonth, sample.Key, sample.LineName, sample.Amount, 1); err != nil {
			return err
		}
	}
	return nil
}

// bookNeedsSampleExpenses is true only for the previous starter: Income, an empty
// Misc expenses bucket, and no expense lines. After samples are added, Misc is
// removed, so deleting Housing or Groceries later does not bring them back.
func bookNeedsSampleExpenses(book Book) bool {
	for _, line := range book.Lines {
		if line.Group != "income" {
			return false
		}
	}
	hasMisc := false
	hasHousing := false
	for _, cat := range book.Categories {
		if cat.Key == "miscellaneous" {
			hasMisc = true
		}
		if cat.Key == "housing" {
			hasHousing = true
		}
	}
	return hasMisc && !hasHousing
}

// applySampleExpenses fills an untouched book (income only, no expense lines)
// with the same samples a new registration gets, and sets a zero Salary line to
// the starter amount when that is the only income line.
func (s *Store) applySampleExpenses(ctx context.Context, userID string) error {
	startMonth := plan.CurrentMonth(s.clock())
	return s.tx(ctx, func(tx sqlTx) error {
		if err := tx.QueryRow(ctx, `
			SELECT LOWER(CONVERT(varchar(36), id))
			FROM users WITH (UPDLOCK, HOLDLOCK)
			WHERE id = ?`, userID).Scan(new(string)); err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM template_lines WHERE user_id = ? AND grp <> 'income'`, userID).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return nil
		}
		if err := insertSampleExpenses(ctx, tx, userID, startMonth); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			DELETE FROM line_categories
			WHERE user_id = ? AND [key] = 'miscellaneous'
				AND NOT EXISTS (
					SELECT 1 FROM template_lines WHERE user_id = ? AND grp = 'miscellaneous'
				)`, userID, userID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			UPDATE template_lines
			SET amount = ?, updated_at = SYSUTCDATETIME()
			WHERE user_id = ? AND grp = 'income' AND name = 'Salary' AND amount = 0
				AND (SELECT COUNT(*) FROM template_lines WHERE user_id = ? AND grp = 'income') = 1`,
			starterSalaryAmount, userID, userID)
		return err
	})
}

func slugifyCategoryKey(label string) string {
	var b strings.Builder
	lastUnderscore := false
	for _, r := range strings.ToLower(strings.TrimSpace(label)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			lastUnderscore = false
			continue
		}
		if !lastUnderscore && b.Len() > 0 {
			b.WriteByte('_')
			lastUnderscore = true
		}
	}
	key := strings.Trim(b.String(), "_")
	if key == "" {
		return ""
	}
	if len(key) > 32 {
		key = strings.TrimRight(key[:32], "_")
	}
	if key == "" || !unicode.IsLetter(rune(key[0])) {
		key = "c_" + key
		key = strings.TrimRight(key, "_")
		if len(key) > 32 {
			key = strings.TrimRight(key[:32], "_")
		}
	}
	return key
}

func uniqueCategoryKey(ctx context.Context, tx sqlTx, userID, base string) (string, error) {
	key := base
	for n := 1; ; n++ {
		if err := validateCategoryKey(key); err != nil {
			return "", bad("Category label cannot be turned into a valid key.")
		}
		var one int
		err := tx.QueryRow(ctx, `SELECT 1 FROM line_categories WHERE user_id = ? AND [key] = ?`, userID, key).Scan(&one)
		if errors.Is(err, sql.ErrNoRows) {
			return key, nil
		}
		if err != nil {
			return "", err
		}
		suffix := "_" + itoa(n+1)
		trim := 32 - len(suffix)
		if trim < 1 {
			return "", conflict("A category with this label already exists.")
		}
		prefix := base
		if len(prefix) > trim {
			prefix = strings.TrimRight(prefix[:trim], "_")
		}
		key = prefix + suffix
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var digits [20]byte
	i := len(digits)
	for n > 0 {
		i--
		digits[i] = byte('0' + n%10)
		n /= 10
	}
	return string(digits[i:])
}

func categoryExists(ctx context.Context, q querier, userID, key string) (bool, error) {
	var one int
	err := q.QueryRow(ctx, `SELECT 1 FROM line_categories WHERE user_id = ? AND [key] = ?`, userID, key).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func requireCategory(ctx context.Context, q querier, userID, key string) error {
	ok, err := categoryExists(ctx, q, userID, key)
	if err != nil {
		return err
	}
	if !ok {
		return bad("Unknown category.")
	}
	return nil
}

func (s *Store) CreateCategory(ctx context.Context, userID string, in LineCategoryInput) (LineCategory, error) {
	in, err := validateCategoryInput(in)
	if err != nil {
		return LineCategory{}, err
	}
	var out LineCategory
	err = s.tx(ctx, func(tx sqlTx) error {
		key := strings.TrimSpace(in.Key)
		if key == "" {
			base := slugifyCategoryKey(in.Label)
			if base == "" {
				return bad("Category label cannot be turned into a valid key.")
			}
			key, err = uniqueCategoryKey(ctx, tx, userID, base)
			if err != nil {
				return err
			}
		} else if err := validateCategoryKey(key); err != nil {
			return err
		}
		id, err := newID()
		if err != nil {
			return err
		}
		row := tx.QueryRow(ctx, `
			INSERT INTO line_categories (id, user_id, [key], label, kind, sort, builtin)
			OUTPUT `+insertedCols(categoryCols)+`
			VALUES (?, ?, ?, ?, ?, ?, 0)`,
			id, userID, key, in.Label, in.Kind, in.Sort)
		var scanErr error
		out, scanErr = scanCategory(row)
		if scanErr != nil && isUniqueViolation(scanErr) {
			return conflict("A category with this key already exists.")
		}
		return scanErr
	})
	return out, err
}

func (s *Store) UpdateCategory(ctx context.Context, userID, id string, in LineCategoryInput) (LineCategory, error) {
	if !ValidID(id) {
		return LineCategory{}, missing()
	}
	label, err := requireName(in.Label)
	if err != nil {
		return LineCategory{}, err
	}
	var out LineCategory
	err = s.tx(ctx, func(tx sqlTx) error {
		row := tx.QueryRow(ctx, `
			UPDATE line_categories
			SET label = ?, sort = ?, updated_at = SYSUTCDATETIME()
			OUTPUT `+insertedCols(categoryCols)+`
			WHERE id = ? AND user_id = ?`, label, in.Sort, id, userID)
		var scanErr error
		out, scanErr = scanCategory(row)
		return scanErr
	})
	return out, err
}

func (s *Store) DeleteCategory(ctx context.Context, userID, id string) error {
	if !ValidID(id) {
		return missing()
	}
	return s.tx(ctx, func(tx sqlTx) error {
		var catKey string
		var builtin bool
		err := tx.QueryRow(ctx, `SELECT [key], builtin FROM line_categories WHERE user_id = ? AND id = ?`, userID, id).Scan(&catKey, &builtin)
		if errors.Is(err, sql.ErrNoRows) {
			return missing()
		}
		if err != nil {
			return err
		}
		if builtin {
			return conflict("Built-in categories cannot be removed.")
		}
		var blocked int
		err = tx.QueryRow(ctx, `
			SELECT TOP 1 1
			FROM spends s
			JOIN template_lines t ON t.user_id = s.user_id AND t.id = s.line_id
			WHERE s.user_id = ? AND t.grp = ?`, userID, catKey).Scan(&blocked)
		if err == nil {
			return conflict("Remove or re-tag spends in this category before deleting it.")
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if _, err := tx.Exec(ctx, `
			DELETE FROM month_overrides
			WHERE user_id = ? AND line_id IN (SELECT id FROM template_lines WHERE user_id = ? AND grp = ?)`, userID, userID, catKey); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			DELETE FROM month_actuals
			WHERE user_id = ? AND line_id IN (SELECT id FROM template_lines WHERE user_id = ? AND grp = ?)`, userID, userID, catKey); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM template_lines WHERE user_id = ? AND grp = ?`, userID, catKey); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM line_categories WHERE user_id = ? AND id = ?`, userID, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return missing()
		}
		return nil
	})
}
