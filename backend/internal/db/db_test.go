package db

import (
	"io/fs"
	"strings"
	"testing"

	"quack/server/migrations"
)

func TestMVPMigrationIsEmbedded(t *testing.T) {
	entries, err := fs.ReadDir(migrations.Files, ".")
	if err != nil {
		t.Fatalf("read migrations embed: %v", err)
	}
	var sqlFiles []string
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".sql") {
			sqlFiles = append(sqlFiles, entry.Name())
		}
	}
	if len(sqlFiles) != 1 || sqlFiles[0] != "0001_mvp.sql" {
		t.Fatalf("expected only 0001_mvp.sql, got %v", sqlFiles)
	}

	body, err := fs.ReadFile(migrations.Files, "0001_mvp.sql")
	if err != nil {
		t.Fatalf("read 0001_mvp.sql: %v", err)
	}
	script := string(body)

	required := []string{
		"CREATE TABLE users",
		"password_hash text",
		"auth_provider text NOT NULL DEFAULT 'email'",
		"CREATE TABLE user_sessions",
		"CREATE TABLE book_members",
		"CREATE TABLE liability_events",
		"CREATE TABLE credit_card_events",
		"CREATE TABLE subscriptions",
		"CREATE TABLE subscription_payments",
		"CREATE TABLE line_categories",
		"app_tag text NOT NULL DEFAULT ''",
		"paid_via text NOT NULL DEFAULT ''",
		"grp text NOT NULL",
		"start_month text",
	}
	for _, want := range required {
		if !strings.Contains(script, want) {
			t.Fatalf("migration missing expected clause %q", want)
		}
	}

	forbidden := []string{
		"CREATE TABLE accounts",
		"CHECK (grp IN ('income', 'housing', 'family', 'miscellaneous'))",
		"'account'",
	}
	for _, bad := range forbidden {
		if strings.Contains(script, bad) {
			t.Fatalf("migration must not contain %q", bad)
		}
	}
}
