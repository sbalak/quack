package store

import (
	"context"
	"encoding/base64"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"quack/server/internal/db"
	"quack/server/internal/money"
)

func TestNormalizeEmail(t *testing.T) {
	valid := []struct {
		in   string
		want string
	}{
		{"Alice@Example.COM", "alice@example.com"},
		{"  bob+tag@sub.example.co.in \t ", "bob+tag@sub.example.co.in"},
		{"autopay-e2e-test@quack.local", "autopay-e2e-test@quack.local"},
	}
	for _, tc := range valid {
		got, ok := NormalizeEmail(tc.in)
		if !ok || got != tc.want {
			t.Fatalf("NormalizeEmail(%q) = (%q, %v), want (%q, true)", tc.in, got, ok, tc.want)
		}
	}

	invalid := []string{
		"",
		"   ",
		"notanemail",
		"@example.com",
		"alice@",
		"alice@localhost",
		"alice@.example.com",
		"alice@example.com.",
		"alice@ex..ample.com",
		"a@b@c.com",
		"alice smith@example.com",
		"alice\n@example.com",
		strings.Repeat("a", 65) + "@example.com",
		"a@" + strings.Repeat("b", 252) + ".com",
	}
	for _, in := range invalid {
		if got, ok := NormalizeEmail(in); ok {
			t.Fatalf("NormalizeEmail(%q) = (%q, true), want invalid", in, got)
		}
	}
}

func TestValidatePassword(t *testing.T) {
	valid := []string{
		"12345678",
		"a very good passphrase",
		strings.Repeat("x", 72),
		strings.Repeat("é", 8),  // 8 runes, 16 bytes
		strings.Repeat("é", 36), // 36 runes, 72 bytes
	}
	for _, pw := range valid {
		if err := ValidatePassword(pw); err != nil {
			t.Fatalf("ValidatePassword(%q) unexpected error: %v", pw, err)
		}
	}

	invalid := []string{
		"",
		"1234567",
		strings.Repeat("é", 7),  // 7 runes, 14 bytes -> fails min char count
		strings.Repeat("x", 73), // 73 bytes -> exceeds bcrypt 72-byte limit
		strings.Repeat("é", 37), // 37 runes, 74 bytes -> exceeds bcrypt 72-byte limit
		strings.Repeat("🔒", 19), // 19 runes, 76 bytes -> exceeds bcrypt 72-byte limit
	}
	for _, pw := range invalid {
		err := ValidatePassword(pw)
		if err == nil {
			t.Fatalf("ValidatePassword(%q) expected error, got nil", pw)
		}
		var se *Error
		if !errors.As(err, &se) || se.Status != 400 {
			t.Fatalf("ValidatePassword(%q) error = %v, want 400 store.Error", pw, err)
		}
	}
}

func TestGenerateAndHashSessionToken(t *testing.T) {
	tok1, hash1, err := GenerateSessionToken()
	if err != nil {
		t.Fatalf("GenerateSessionToken 1: %v", err)
	}
	tok2, hash2, err := GenerateSessionToken()
	if err != nil {
		t.Fatalf("GenerateSessionToken 2: %v", err)
	}
	if tok1 == tok2 || hash1 == hash2 {
		t.Fatalf("expected unique tokens and hashes")
	}
	raw, err := base64.RawURLEncoding.DecodeString(tok1)
	if err != nil {
		t.Fatalf("DecodeString: %v", err)
	}
	if len(raw) != SessionTokenLen {
		t.Fatalf("decoded token length = %d, want %d", len(raw), SessionTokenLen)
	}
	if len(hash1) != 64 {
		t.Fatalf("sha256 hex length = %d, want 64", len(hash1))
	}
	if got := HashSessionToken(tok1); got != hash1 {
		t.Fatalf("HashSessionToken mismatch: %q vs %q", got, hash1)
	}
}

func TestStoreAuthEndToEndPostgres(t *testing.T) {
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
	// Idempotent re-run must succeed cleanly.
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatalf("db.Migrate second run: %v", err)
	}

	now := time.Now().UTC().Truncate(time.Second)
	st := New(pool)
	st.now = func() time.Time { return now }

	// 1. Seed a legacy passwordless user with existing book data.
	legacyEmail := "legacy-auth-e2e@quack.local"
	_, _ = pool.Exec(ctx, `DELETE FROM users WHERE email = $1`, legacyEmail)
	var legacyID string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email) VALUES ($1) RETURNING id::text`, legacyEmail).Scan(&legacyID); err != nil {
		t.Fatalf("seed legacy user: %v", err)
	}
	defer func() { _ = st.DeleteUser(ctx, legacyID) }()

	if err := st.tx(ctx, func(tx pgx.Tx) error {
		return ensureDefaultCategories(ctx, tx, legacyID)
	}); err != nil {
		t.Fatalf("ensureDefaultCategories for legacy user: %v", err)
	}
	lineAmt, _ := money.Parse("5000.00")
	if _, err := st.CreateLine(ctx, legacyID, LineInput{
		Group: "miscellaneous", Name: "Legacy Line", Amount: lineAmt, Sort: 1,
	}); err != nil {
		t.Fatalf("CreateLine for legacy user: %v", err)
	}

	creds, found, err := st.FindUserForLogin(ctx, legacyEmail)
	if err != nil || !found || creds.PasswordHash != nil {
		t.Fatalf("expected legacy user with nil password_hash, got found=%v creds=%+v err=%v", found, creds, err)
	}

	// 2. Claim legacy user via RegisterUser -> preserves id & data.
	hashBytes, err := bcrypt.GenerateFromPassword([]byte("legacy-secret-123"), BcryptCost)
	if err != nil {
		t.Fatalf("bcrypt: %v", err)
	}
	_, tokHash1, err := GenerateSessionToken()
	if err != nil {
		t.Fatalf("GenerateSessionToken: %v", err)
	}
	claimed, err := st.RegisterUser(ctx, legacyEmail, string(hashBytes), tokHash1, now.Add(SessionDuration))
	if err != nil {
		t.Fatalf("RegisterUser claim legacy: %v", err)
	}
	if claimed.ID != legacyID {
		t.Fatalf("legacy claim changed user ID: got %s want %s", claimed.ID, legacyID)
	}
	book, err := st.Books(ctx, claimed.ID)
	if err != nil || len(book.Lines) != 1 || book.Lines[0].Name != "Legacy Line" {
		t.Fatalf("expected legacy line preserved, got %+v err=%v", book.Lines, err)
	}

	// 3. Duplicate register now conflicts (409).
	_, tokHashDup, _ := GenerateSessionToken()
	_, err = st.RegisterUser(ctx, legacyEmail, string(hashBytes), tokHashDup, now.Add(SessionDuration))
	var se *Error
	if !errors.As(err, &se) || se.Status != 409 {
		t.Fatalf("expected 409 conflict on duplicate register, got %v", err)
	}

	// 4. Session lookup works, expires after 30 days, and logout revokes it.
	u, valid, err := st.SessionUser(ctx, tokHash1)
	if err != nil || !valid || u.ID != legacyID {
		t.Fatalf("SessionUser valid: got (%+v, %v, %v)", u, valid, err)
	}
	now = now.Add(SessionDuration + time.Second)
	_, valid, err = st.SessionUser(ctx, tokHash1)
	if err != nil || valid {
		t.Fatalf("expected expired session invalid, got valid=%v err=%v", valid, err)
	}

	// Reset clock, create second session, delete user -> cascades user_sessions.
	now = time.Now().UTC().Truncate(time.Second)
	_, tokHash2, _ := GenerateSessionToken()
	if err := st.CreateSession(ctx, legacyID, tokHash2, now.Add(SessionDuration)); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if err := st.DeleteUser(ctx, legacyID); err != nil {
		t.Fatalf("DeleteUser: %v", err)
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM user_sessions WHERE user_id = $1`, legacyID).Scan(&count); err != nil {
		t.Fatalf("count user_sessions: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected user_sessions cascaded on DeleteUser, got %d rows", count)
	}
}
