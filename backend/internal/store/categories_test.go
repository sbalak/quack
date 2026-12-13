package store

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"quack/server/internal/db"
	"quack/server/internal/money"
)

func TestEnsureDefaultCategoriesAndCreate(t *testing.T) {
	dbURL := os.Getenv("QUACK_TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("QUACK_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := db.Connect(ctx, dbURL)
	if err != nil {
		t.Fatalf("db.Connect: %v", err)
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	now := time.Now().UTC().Truncate(time.Second)
	st := New(pool)
	st.now = func() time.Time { return now }

	email := "category-seed-e2e@quack.local"
	_, _ = pool.Exec(ctx, `DELETE FROM users WHERE email = $1`, email)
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
	if len(book.Categories) != 2 {
		t.Fatalf("expected 2 default categories, got %d (%+v)", len(book.Categories), book.Categories)
	}
	keys := map[string]string{}
	for _, cat := range book.Categories {
		keys[cat.Key] = cat.Label
		if !cat.Builtin {
			t.Fatalf("default category %q should be builtin", cat.Key)
		}
	}
	if keys["income"] != "Income" || keys["miscellaneous"] != "Misc expenses" {
		t.Fatalf("unexpected defaults: %+v", keys)
	}
	for _, bad := range []string{"housing", "family"} {
		if _, ok := keys[bad]; ok {
			t.Fatalf("new users must not get %q category", bad)
		}
	}
	if len(book.Lines) != 1 || book.Lines[0].Name != "Salary" || book.Lines[0].Group != "income" {
		t.Fatalf("expected single Salary starter line, got %+v", book.Lines)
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
}
