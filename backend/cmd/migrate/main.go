// Command migrate applies migrations/*.sql to SQL Server.
// The API does not migrate on startup.
package main

import (
	"context"
	"log/slog"
	"os"
	"time"

	"quack/server/internal/config"
	"quack/server/internal/database"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("config", "err", err)
		os.Exit(1)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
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

	if err := database.ApplyMigrations(ctx, db); err != nil {
		slog.Error("migrate", "err", err)
		os.Exit(1)
	}
	slog.Info("migrations applied")
}
