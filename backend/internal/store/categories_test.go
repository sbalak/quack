package store

import (
	"context"
	"errors"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"quack/server/internal/money"
)

func TestEnsureDefaultCategoriesAndCreate(t *testing.T) {
	ctx := context.Background()
	pool := testPool(t)

	now := time.Now().UTC().Truncate(time.Second)
	st := New(pool)
	st.now = func() time.Time { return now }

	email := "category-seed-e2e@quack.local"
	_, _ = pool.Exec(ctx, `DELETE FROM users WHERE email = ?`, email)
	hashBytes, err := bcrypt.GenerateFromPassword([]byte("category-secret-123"), BcryptCost)
	if err != nil {
		t.Fatalf("bcrypt: %v", err)
	}
	_, tokHash, err := GenerateSessionToken()
	if err != nil {
		t.Fatalf("GenerateSessionToken: %v", err)
	}
	user, err := st.RegisterUser(ctx, email, string(hashBytes), tokHash, now.Add(SessionDuration))
	if err != nil {
		t.Fatalf("RegisterUser: %v", err)
	}
	defer func() { _ = st.DeleteUser(ctx, user.ID) }()

	book, err := st.Books(ctx, user.ID)
	if err != nil {
		t.Fatalf("Books: %v", err)
	}
	if len(book.Categories) != 3 {
		t.Fatalf("expected 3 starter categories, got %d (%+v)", len(book.Categories), book.Categories)
	}
	byKey := map[string]LineCategory{}
	for _, cat := range book.Categories {
		byKey[cat.Key] = cat
	}
	income, ok := byKey["income"]
	if !ok || income.Label != "Income" || !income.Builtin || income.Kind != "income" {
		t.Fatalf("income category = %+v", income)
	}
	housing, ok := byKey["housing"]
	if !ok || housing.Label != "Housing" || housing.Builtin || housing.Kind != "expense" {
		t.Fatalf("housing sample = %+v", housing)
	}
	groceries, ok := byKey["groceries"]
	if !ok || groceries.Label != "Groceries" || groceries.Builtin || groceries.Kind != "expense" {
		t.Fatalf("groceries sample = %+v", groceries)
	}
	if _, ok := byKey["miscellaneous"]; ok {
		t.Fatalf("new users must not get a locked Misc expenses category")
	}
	lines := map[string]Line{}
	for _, line := range book.Lines {
		lines[line.Name] = line
	}
	if len(lines) != 3 {
		t.Fatalf("expected Salary, Rent, and Groceries, got %+v", book.Lines)
	}
	if lines["Salary"].Group != "income" || lines["Salary"].Amount.String() != "100000.00" {
		t.Fatalf("salary starter = %+v", lines["Salary"])
	}
	if lines["Rent"].Group != "housing" || lines["Rent"].Amount.String() != "25000.00" {
		t.Fatalf("rent starter = %+v", lines["Rent"])
	}
	if lines["Groceries"].Group != "groceries" || lines["Groceries"].Amount.String() != "8000.00" {
		t.Fatalf("groceries starter = %+v", lines["Groceries"])
	}

	created, err := st.CreateCategory(ctx, user.ID, LineCategoryInput{
		Label: "Work",
		Kind:  "expense",
		Sort:  5,
	})
	if err != nil {
		t.Fatalf("CreateCategory Work: %v", err)
	}
	if created.Key != "work" || created.Kind != "expense" || created.Builtin {
		t.Fatalf("unexpected created category: %+v", created)
	}

	lineAmt, err := money.Parse("0")
	if err != nil {
		t.Fatalf("money.Parse: %v", err)
	}
	if _, err := st.CreateLine(ctx, user.ID, LineInput{
		Group: "work", Name: "Lunch", Amount: lineAmt, Sort: 1,
	}); err != nil {
		t.Fatalf("CreateLine under Work: %v", err)
	}

	builtinID := ""
	for _, cat := range book.Categories {
		if cat.Key == "income" {
			builtinID = cat.ID
			break
		}
	}
	err = st.DeleteCategory(ctx, user.ID, builtinID)
	var se *Error
	if !errors.As(err, &se) || se.Status != 409 {
		t.Fatalf("expected 409 deleting builtin, got %v", err)
	}

	if err := st.DeleteCategory(ctx, user.ID, housing.ID); err != nil {
		t.Fatalf("sample expense category should be removable: %v", err)
	}
}

func TestBackfillSampleExpensesOnUntouchedBook(t *testing.T) {
	ctx := context.Background()
	pool := testPool(t)
	st := New(pool)

	email := "category-backfill-e2e@quack.local"
	_, _ = pool.Exec(ctx, `DELETE FROM users WHERE email = ?`, email)
	var userID string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email) OUTPUT LOWER(CONVERT(varchar(36), INSERTED.id)) VALUES (?)`, email).Scan(&userID); err != nil {
		t.Fatalf("insert user: %v", err)
	}
	defer func() { _ = st.DeleteUser(ctx, userID) }()

	if err := st.tx(ctx, func(tx sqlTx) error {
		if err := ensureDefaultCategories(ctx, tx, userID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			IF NOT EXISTS (SELECT 1 FROM line_categories WHERE user_id = ? AND [key] = 'miscellaneous')
				INSERT INTO line_categories (user_id, [key], label, kind, sort, builtin)
				VALUES (?, 'miscellaneous', 'Misc expenses', 'expense', 1, 1);`, userID, userID)
		return err
	}); err != nil {
		t.Fatalf("ensure old starter categories: %v", err)
	}
	zero, err := money.Parse("0")
	if err != nil {
		t.Fatalf("money.Parse: %v", err)
	}
	if _, err := st.CreateLine(ctx, userID, LineInput{Group: "income", Name: "Salary", Amount: zero, Sort: 1}); err != nil {
		t.Fatalf("CreateLine salary: %v", err)
	}

	book, err := st.Books(ctx, userID)
	if err != nil {
		t.Fatalf("Books: %v", err)
	}
	lines := map[string]Line{}
	for _, line := range book.Lines {
		lines[line.Name] = line
	}
	if lines["Salary"].Amount.String() != "100000.00" || lines["Rent"].Group != "housing" || lines["Groceries"].Group != "groceries" {
		t.Fatalf("untouched book was not filled with samples: %+v", book.Lines)
	}
	if len(book.Lines) != 3 {
		t.Fatalf("expected 3 lines after backfill, got %d", len(book.Lines))
	}
	for _, cat := range book.Categories {
		if cat.Key == "miscellaneous" {
			t.Fatalf("empty Misc expenses should be dropped once samples exist")
		}
	}

	again, err := st.Books(ctx, userID)
	if err != nil {
		t.Fatalf("Books again: %v", err)
	}
	if len(again.Lines) != 3 {
		t.Fatalf("backfill ran twice, lines=%d", len(again.Lines))
	}

	var housingID, groceriesID string
	for _, cat := range again.Categories {
		if cat.Key == "housing" {
			housingID = cat.ID
		}
		if cat.Key == "groceries" {
			groceriesID = cat.ID
		}
	}
	if err := st.DeleteCategory(ctx, userID, housingID); err != nil {
		t.Fatalf("delete housing: %v", err)
	}
	if err := st.DeleteCategory(ctx, userID, groceriesID); err != nil {
		t.Fatalf("delete groceries: %v", err)
	}
	afterDelete, err := st.Books(ctx, userID)
	if err != nil {
		t.Fatalf("Books after delete: %v", err)
	}
	if len(afterDelete.Lines) != 1 || afterDelete.Lines[0].Name != "Salary" {
		t.Fatalf("deleted samples came back: %+v", afterDelete.Lines)
	}
}
