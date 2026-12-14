// Command quack is the API process: load config, connect to SQL Server, serve HTTP.
// Schema changes are applied by cmd/migrate, not on API start.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"quack/server/internal/config"
	"quack/server/internal/database"
	"quack/server/internal/httpapi"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("config", "err", err)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	if err := database.EnsureLocalDatabase(ctx, cfg); err != nil {
		slog.Error("database", "err", err)
		os.Exit(1)
	}

	pool, err := connect(ctx, cfg)
	if err != nil {
		slog.Error("database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	server := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           httpapi.New(httpapi.Deps{Pool: pool}),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	slog.Info("listening", "port", cfg.Port, "appEnv", cfg.AppEnv, "database", cfg.SQLServerDatabase)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("server", "err", err)
		os.Exit(1)
	}
}

func connect(ctx context.Context, cfg config.Config) (*database.Pool, error) {
	var last error
	for attempt := 1; attempt <= 10; attempt++ {
		pool, err := database.NewPool(ctx, cfg)
		if err == nil {
			return pool, nil
		}
		last = err
		timer := time.NewTimer(time.Second)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, ctx.Err()
		case <-timer.C:
		}
	}
	return nil, last
}
