package store

import (
	"context"
	"os"
	"testing"

	"quack/server/internal/config"
	"quack/server/internal/database"
)

func testPool(t *testing.T) *database.Pool {
	t.Helper()
	cfg := config.Config{
		AppEnv:            "development",
		Port:              "8080",
		SQLServerAuth:     "windows",
		SQLServerHost:     `(localdb)\MSSQLLocalDB`,
		SQLServerPort:     "1433",
		SQLServerDatabase: "quack-db",
		SQLServerEncrypt:  false,
	}
	if host := os.Getenv("SQLSERVER_HOST"); host != "" {
		cfg.SQLServerHost = host
	}
	if dbName := os.Getenv("SQLSERVER_DATABASE"); dbName != "" {
		cfg.SQLServerDatabase = dbName
	}
	if auth := os.Getenv("SQLSERVER_AUTH"); auth != "" {
		cfg.SQLServerAuth = auth
	}
	if user := os.Getenv("SQLSERVER_USER"); user != "" {
		cfg.SQLServerUser = user
	}
	if pass := os.Getenv("SQLSERVER_PASSWORD"); pass != "" {
		cfg.SQLServerPassword = pass
	}

	ctx := context.Background()
	if err := database.EnsureLocalDatabase(ctx, cfg); err != nil {
		t.Skip("LocalDB is not available: " + err.Error())
	}
	db, err := database.Open(ctx, cfg)
	if err != nil {
		t.Skip("SQL Server is not available: " + err.Error())
	}
	if err := database.ApplyMigrations(ctx, db); err != nil {
		db.Close()
		t.Fatalf("migrate: %v", err)
	}
	db.Close()

	pool, err := database.NewPool(ctx, cfg)
	if err != nil {
		t.Fatalf("open pool: %v", err)
	}
	t.Cleanup(func() { _ = pool.Close() })
	return pool
}
