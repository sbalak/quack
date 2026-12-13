// Command resetdev wipes a local DEV database, then reapplies migrations.
//
// Safety: requires APP_ENV=development and RESET_DEV_DB=YES.
// Never point this at production.
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"quack/server/internal/config"
	"quack/server/internal/db"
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

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		slog.Error("database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	wipeCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()

	slog.Info("wiping DEV database objects")
	if _, err := pool.Exec(wipeCtx, `
DO $wipe$
DECLARE
	r record;
BEGIN
	FOR r IN (
		SELECT c.relname AS name
		FROM pg_class c
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public'
		  AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
	) LOOP
		EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', r.name);
		EXECUTE format('DROP VIEW IF EXISTS public.%I CASCADE', r.name);
		EXECUTE format('DROP MATERIALIZED VIEW IF EXISTS public.%I CASCADE', r.name);
		EXECUTE format('DROP SEQUENCE IF EXISTS public.%I CASCADE', r.name);
	END LOOP;
END
$wipe$`); err != nil {
		slog.Error("wipe failed", "err", err)
		os.Exit(1)
	}

	if err := db.Migrate(wipeCtx, pool); err != nil {
		slog.Error("migrate", "err", err)
		os.Exit(1)
	}
	slog.Info("DEV database reset and migrations applied")
}
