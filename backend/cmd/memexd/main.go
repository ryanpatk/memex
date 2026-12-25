// memexd is HyperGarden's HTTP backend (Phase 1: the read side of the
// Repository over Postgres). Configuration is environment only
// (internal/config); see backend/README.md.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/config"
	httpapi "github.com/ryanpatk/memex/backend/internal/http"
)

func main() {
	if err := run(); err != nil {
		slog.Error("memexd stopped", slog.String("err", err.Error()))
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.FromEnv()
	if err != nil {
		return fmt.Errorf("config: %w", err)
	}
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: cfg.LogLevel}))
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := newPool(ctx, cfg)
	if err != nil {
		return err
	}
	defer pool.Close()

	verifier, err := newVerifier(cfg, logger)
	if err != nil {
		return err
	}

	srv := &httpapi.Server{
		DB:          auth.UserTx{Pool: pool, Role: cfg.RLSRole},
		Verifier:    verifier,
		Ready:       pool.Ping,
		CORSOrigins: cfg.CORSOrigins,
		Logger:      logger,
	}
	httpServer := &http.Server{
		Addr:              net.JoinHostPort("", cfg.Port),
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
		BaseContext:       func(net.Listener) context.Context { return ctx },
	}

	errc := make(chan error, 1)
	go func() {
		logger.Info("listening", slog.String("port", cfg.Port), slog.String("env", cfg.Env), slog.String("rls_role", cfg.RLSRole))
		errc <- httpServer.ListenAndServe()
	}()

	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		logger.Info("shutting down")
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()
	return httpServer.Shutdown(shutdownCtx)
}

func newPool(ctx context.Context, cfg config.Config) (*pgxpool.Pool, error) {
	pc, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		// Never echo the URL: it holds the password.
		return nil, errors.New("DATABASE_URL is not a valid Postgres URL")
	}
	pc.MaxConns = cfg.DBMaxConns
	pc.MaxConnIdleTime = 5 * time.Minute
	pc.ConnConfig.RuntimeParams["application_name"] = "memexd"
	// Timestamps leave Postgres in UTC, as Supabase's do.
	pc.ConnConfig.RuntimeParams["timezone"] = "UTC"
	pc.ConnConfig.RuntimeParams["statement_timeout"] = "15000"
	connectCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(connectCtx, pc)
	if err != nil {
		return nil, fmt.Errorf("database: %w", err)
	}
	if err := pool.Ping(connectCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("database: %w", err)
	}
	return pool, nil
}

func newVerifier(cfg config.Config, logger *slog.Logger) (auth.Verifier, error) {
	var chain auth.Chain
	if cfg.TestTokens != "" {
		tt, err := auth.ParseTestTokens(cfg.TestTokens)
		if err != nil {
			return nil, err
		}
		logger.Warn("AUTH_TEST_TOKENS is on: fixed test bearer tokens are accepted", slog.Int("tokens", tt.Len()))
		chain = append(chain, tt)
	}
	if cfg.SupabaseJWTSecret != "" || cfg.SupabaseJWKSURL != "" {
		sc := auth.SupabaseConfig{HS256Secret: []byte(cfg.SupabaseJWTSecret), Issuer: cfg.SupabaseIssuer}
		if cfg.SupabaseJWKSURL != "" {
			sc.JWKS = auth.NewJWKS(cfg.SupabaseJWKSURL)
		}
		v, err := auth.NewSupabaseVerifier(sc)
		if err != nil {
			return nil, err
		}
		chain = append(chain, v)
	}
	return chain, nil
}
