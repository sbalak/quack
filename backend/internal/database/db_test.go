package database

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
		"CREATE TABLE dbo.users",
		"password_hash nvarchar(100)",
		"auth_provider nvarchar(20) NOT NULL",
		"CREATE TABLE dbo.user_sessions",
		"CREATE TABLE dbo.book_members",
		"CREATE TABLE dbo.liability_events",
		"CREATE TABLE dbo.credit_card_events",
		"CREATE TABLE dbo.subscriptions",
		"CREATE TABLE dbo.subscription_payments",
		"CREATE TABLE dbo.line_categories",
		"app_tag nvarchar(80) NOT NULL",
		"paid_via nvarchar(40) NOT NULL",
		"grp nvarchar(32) NOT NULL",
		"start_month nvarchar(7)",
	}
	for _, want := range required {
		if !strings.Contains(script, want) {
			t.Fatalf("migration missing expected clause %q", want)
		}
	}

	forbidden := []string{
		"CREATE TABLE accounts",
		"CREATE TABLE dbo.accounts",
		"gen_random_uuid",
		"timestamptz",
		"CREATE TABLE dbo.SchemaMigrations",
	}
	for _, bad := range forbidden {
		if strings.Contains(script, bad) {
			t.Fatalf("migration must not contain %q", bad)
		}
	}
}

func TestRewritePlaceholders(t *testing.T) {
	got := RewritePlaceholders(`SELECT '?' FROM users WHERE id = ? AND email = ?`)
	want := `SELECT '?' FROM users WHERE id = @p1 AND email = @p2`
	if got != want {
		t.Fatalf("got %q want %q", got, want)
	}
}

func TestPipeNameFromInfo(t *testing.T) {
	info := "Name:               MSSQLLocalDB\r\nInstance pipe name: np:\\\\.\\pipe\\LOCALDB#ABC\\tsql\\query\r\n"
	got := pipeNameFromInfo(info)
	if got != `np:\\.\pipe\LOCALDB#ABC\tsql\query` {
		t.Fatalf("pipe = %q", got)
	}
}
