// Package database opens the SQL Server connection pool.
package database

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"quack/server/internal/config"

	_ "github.com/microsoft/go-mssqldb"
	_ "github.com/microsoft/go-mssqldb/namedpipe"
)

// RewritePlaceholders turns ? markers into @p1, @p2, ... for go-mssqldb.
// Question marks inside quoted strings are left alone.
func RewritePlaceholders(query string) string {
	var b strings.Builder
	b.Grow(len(query) + 8)
	n := 0
	inSingle := false
	for i := 0; i < len(query); i++ {
		c := query[i]
		if c == '\'' {
			b.WriteByte(c)
			if inSingle && i+1 < len(query) && query[i+1] == '\'' {
				b.WriteByte('\'')
				i++
				continue
			}
			inSingle = !inSingle
			continue
		}
		if c == '?' && !inSingle {
			n++
			b.WriteString("@p")
			b.WriteString(strconv.Itoa(n))
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}

// Open connects with Windows authentication for LocalDB, or SQL authentication
// when the configuration says so. The pool is pinged before it is returned.
func Open(ctx context.Context, cfg config.Config) (*sql.DB, error) {
	server := cfg.SQLServerHost
	protocol := ""
	serverSPN := ""
	if instance, ok := config.LocalDBInstance(cfg.SQLServerHost); ok {
		pipe, err := localDBPipe(ctx, instance)
		if err != nil {
			return nil, err
		}
		server = strings.TrimPrefix(pipe, "np:")
		protocol = "np"
		host, err := os.Hostname()
		if err != nil || host == "" {
			return nil, fmt.Errorf("local machine name: %w", err)
		}
		serverSPN = "MSSQLSvc/" + host
	}

	dsn, err := cfg.SQLServerDSN(server, protocol, serverSPN)
	if err != nil {
		return nil, err
	}

	db, err := sql.Open("sqlserver", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sql server: %w", err)
	}
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(30 * time.Minute)
	db.SetConnMaxIdleTime(5 * time.Minute)

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := db.PingContext(pingCtx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping sql server: %w", err)
	}
	return db, nil
}

// EnsureLocalDatabase starts LocalDB and creates the configured database when missing.
func EnsureLocalDatabase(ctx context.Context, cfg config.Config) error {
	if _, ok := config.LocalDBInstance(cfg.SQLServerHost); !ok {
		return nil
	}
	master := cfg
	master.SQLServerDatabase = "master"
	db, err := Open(ctx, master)
	if err != nil {
		return err
	}
	defer db.Close()

	name := cfg.SQLServerDatabase
	var exists int
	err = db.QueryRowContext(ctx, `SELECT 1 FROM sys.databases WHERE name = @name`, sql.Named("name", name)).Scan(&exists)
	if err == nil {
		return nil
	}
	if err != sql.ErrNoRows {
		return fmt.Errorf("check database %s: %w", name, err)
	}
	quoted := "[" + strings.ReplaceAll(name, "]", "]]") + "]"
	if _, err := db.ExecContext(ctx, "CREATE DATABASE "+quoted); err != nil {
		return fmt.Errorf("create database %s: %w", name, err)
	}
	return nil
}
