package database

import (
	"context"
	"database/sql"
	"fmt"
	"io/fs"
	"sort"
	"strings"
	"time"

	"quack/server/migrations"
)

// ApplyMigrations runs embedded SQL files that are not yet recorded.
// The API process does not call this. cmd/migrate does.
func ApplyMigrations(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, `
		IF OBJECT_ID(N'dbo.SchemaMigrations', N'U') IS NULL
		BEGIN
			BEGIN TRY
				CREATE TABLE dbo.SchemaMigrations (
					Name nvarchar(200) NOT NULL CONSTRAINT PK_SchemaMigrations PRIMARY KEY,
					AppliedAtUtc datetime2 NOT NULL
				);
			END TRY
			BEGIN CATCH
				IF ERROR_NUMBER() <> 2714
					THROW;
			END CATCH
		END`); err != nil {
		return fmt.Errorf("schema migrations table: %w", err)
	}

	entries, err := fs.ReadDir(migrations.Files, ".")
	if err != nil {
		return fmt.Errorf("read migrations: %w", err)
	}
	var names []string
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		names = append(names, entry.Name())
	}
	sort.Strings(names)

	for _, name := range names {
		var found string
		err := db.QueryRowContext(ctx, `SELECT Name FROM dbo.SchemaMigrations WHERE Name = @name`, sql.Named("name", name)).Scan(&found)
		if err == nil {
			continue
		}
		if err != sql.ErrNoRows {
			return fmt.Errorf("check migration %s: %w", name, err)
		}

		body, err := fs.ReadFile(migrations.Files, name)
		if err != nil {
			return fmt.Errorf("read migration %s: %w", name, err)
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return fmt.Errorf("begin migration %s: %w", name, err)
		}
		if err := execScript(ctx, tx, string(body)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("apply migration %s: %w", name, err)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO dbo.SchemaMigrations (Name, AppliedAtUtc) VALUES (@name, @at)`,
			sql.Named("name", name), sql.Named("at", time.Now().UTC())); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("record migration %s: %w", name, err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("commit migration %s: %w", name, err)
		}
	}
	return nil
}

func execScript(ctx context.Context, tx *sql.Tx, script string) error {
	for _, statement := range splitSQL(script) {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return fmt.Errorf("%s: %w", statement[:min(80, len(statement))], err)
		}
	}
	return nil
}

func splitSQL(script string) []string {
	var stmts []string
	var b strings.Builder
	inSingle := false
	for i := 0; i < len(script); i++ {
		c := script[i]
		if c == '\'' {
			if inSingle && i+1 < len(script) && script[i+1] == '\'' {
				b.WriteString("''")
				i++
				continue
			}
			inSingle = !inSingle
			b.WriteByte(c)
			continue
		}
		if c == ';' && !inSingle {
			if stmt := strings.TrimSpace(b.String()); stmt != "" {
				stmts = append(stmts, stmt)
			}
			b.Reset()
			continue
		}
		b.WriteByte(c)
	}
	if stmt := strings.TrimSpace(b.String()); stmt != "" {
		stmts = append(stmts, stmt)
	}
	return stmts
}

// DropUserTables drops dbo foreign keys, then dbo tables, including SchemaMigrations.
func DropUserTables(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx, `
DECLARE @sql nvarchar(max) = N'';
SELECT @sql += N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id))
  + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';'
FROM sys.foreign_keys;
EXEC sp_executesql @sql;

SET @sql = N'';
SELECT @sql += N'DROP TABLE ' + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) + N';'
FROM sys.tables
WHERE schema_id = SCHEMA_ID(N'dbo');
EXEC sp_executesql @sql;
`)
	if err != nil {
		return fmt.Errorf("drop all: %w", err)
	}
	return nil
}
