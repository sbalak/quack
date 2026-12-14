// Command resetdev drops Quack tables on a DEV database, then reapplies migrations.
//
// Safety: requires APP_ENV=development and RESET_DEV_DB=YES.
// Never point this at production.
package main

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"time"

	"quack/server/internal/config"
	"quack/server/internal/database"
)

func main() {
	if strings.TrimSpace(os.Getenv("RESET_DEV_DB")) != "YES" {
		slog.Error("refusing reset: set RESET_DEV_DB=YES to wipe a DEV database")
		os.Exit(1)
	}

	cfg, err := config.Load()
	if err != nil {
		slog.Error("config", "err", err)
		os.Exit(1)
	}
	if !strings.EqualFold(cfg.AppEnv, "development") {
		slog.Error("refusing reset: APP_ENV must be development", "appEnv", cfg.AppEnv)
		os.Exit(1)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()

	if err := database.EnsureLocalDatabase(ctx, cfg); err != nil {
		slog.Error("database", "err", err)
		os.Exit(1)
	}
	db, err := database.Open(ctx, cfg)
	if err != nil {
		slog.Error("database", "err", err)
		os.Exit(1)
	}
	defer db.Close()

	slog.Info("wiping DEV database", "host", cfg.SQLServerHost, "database", cfg.SQLServerDatabase)
	if err := database.DropUserTables(ctx, db); err != nil {
		slog.Error("wipe failed", "err", err)
		os.Exit(1)
	}
	if err := database.ApplyMigrations(ctx, db); err != nil {
		slog.Error("migrate", "err", err)
		os.Exit(1)
	}
	slog.Info("DEV database reset and migrations applied")
}
