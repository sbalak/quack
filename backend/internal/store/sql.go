package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	mssql "github.com/microsoft/go-mssqldb"

	"quack/server/internal/database"
)

type commandTag struct {
	n int64
}

func (c commandTag) RowsAffected() int64 { return c.n }

type sqlTx struct {
	tx *sql.Tx
}

func (t sqlTx) Query(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	return t.tx.QueryContext(ctx, database.RewritePlaceholders(query), args...)
}

func (t sqlTx) QueryRow(ctx context.Context, query string, args ...any) *sql.Row {
	return t.tx.QueryRowContext(ctx, database.RewritePlaceholders(query), args...)
}

func (t sqlTx) Exec(ctx context.Context, query string, args ...any) (commandTag, error) {
	res, err := t.tx.ExecContext(ctx, database.RewritePlaceholders(query), args...)
	if err != nil {
		return commandTag{}, err
	}
	n, _ := res.RowsAffected()
	return commandTag{n: n}, nil
}

func isUniqueViolation(err error) bool {
	var sqlErr mssql.Error
	if errors.As(err, &sqlErr) {
		return sqlErr.Number == 2627 || sqlErr.Number == 2601
	}
	return false
}

func noRows(err error) bool { return errors.Is(err, sql.ErrNoRows) }

func insertedCols(cols string) string {
	return prefixedCols(cols, "INSERTED")
}

func deletedCols(cols string) string {
	return prefixedCols(cols, "DELETED")
}

func prefixedCols(cols, prefix string) string {
	parts := splitSelectList(cols)
	for i, part := range parts {
		parts[i] = prefixInserted(part, prefix)
	}
	return strings.Join(parts, ", ")
}

func splitSelectList(cols string) []string {
	var parts []string
	depth := 0
	start := 0
	for i := 0; i < len(cols); i++ {
		switch cols[i] {
		case '(':
			depth++
		case ')':
			if depth > 0 {
				depth--
			}
		case ',':
			if depth == 0 {
				parts = append(parts, strings.TrimSpace(cols[start:i]))
				start = i + 1
			}
		}
	}
	if tail := strings.TrimSpace(cols[start:]); tail != "" {
		parts = append(parts, tail)
	}
	return parts
}

func prefixInserted(expr, prefix string) string {
	expr = strings.TrimSpace(expr)
	if expr == "" {
		return expr
	}
	var b strings.Builder
	i := 0
	for i < len(expr) {
		if expr[i] == '[' {
			j := i + 1
			for j < len(expr) && expr[j] != ']' {
				j++
			}
			if j < len(expr) {
				j++
			}
			b.WriteString(prefix)
			b.WriteByte('.')
			b.WriteString(expr[i:j])
			i = j
			continue
		}
		if isIdentStart(expr[i]) {
			j := i + 1
			for j < len(expr) && isIdentPart(expr[j]) {
				j++
			}
			ident := expr[i:j]
			upper := strings.ToUpper(ident)
			if isSQLKeyword(upper) || (j < len(expr) && expr[j] == '(') {
				b.WriteString(ident)
			} else {
				b.WriteString(prefix)
				b.WriteByte('.')
				b.WriteString(ident)
			}
			i = j
			continue
		}
		b.WriteByte(expr[i])
		i++
	}
	return b.String()
}

func isIdentStart(c byte) bool {
	return c == '_' || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
}

func isIdentPart(c byte) bool {
	return isIdentStart(c) || (c >= '0' && c <= '9')
}

func isSQLKeyword(upper string) bool {
	switch upper {
	case "CONVERT", "VARCHAR", "CHAR", "LOWER", "COALESCE", "NULLIF", "CAST", "AS", "ISNULL":
		return true
	default:
		return false
	}
}
