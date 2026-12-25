// memexd is HyperGarden's HTTP backend: the /v1 Repository API and
// memex-api's routes (/api/*, /mcp, /agent-tokens, /deck-shares,
// /share/decks/<token>) over Postgres, with River for background reads. Configuration is environment only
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
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/config"
	"github.com/ryanpatk/memex/backend/internal/decks"
	httpapi "github.com/ryanpatk/memex/backend/internal/http"
	"github.com/ryanpatk/memex/backend/internal/jobs"
	"github.com/ryanpatk/memex/backend/internal/memexapi"
	"github.com/ryanpatk/memex/backend/internal/pgstore"
	"github.com/ryanpatk/memex/backend/internal/ratelimit"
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

	// memex-api's routes (internal/memexapi). Rate limits are in memory, per
	// instance, and fail open, like the Worker's bindings.
	db := pgstore.New(pool, cfg.RLSRole, cfg.ServiceRole)
	// The page read behind a capture, on River (internal/jobs) in its own
	// schema. Inert (nothing enqueued, no client started) without
	// SCRAPER_URL. memexd never migrates River: cmd/rivermigrate does.
	jobsCfg := jobs.Config{
		Pool:       pool,
		Schema:     os.Getenv("RIVER_SCHEMA"),
		ScraperURL: cfg.ScraperURL,
		FetchedBy:  "api",
		Logger:     logger,
		Stores:     func(userID string) capture.EnrichStore { return db.Capture(userID) },
	}
	if cfg.JobsTestRetryDelay > 0 {
		logger.Warn("JOBS_TEST_RETRY_DELAY is on: jobs retry after a fixed wait", slog.Duration("delay", cfg.JobsTestRetryDelay))
		jobsCfg.RetryPolicy = jobs.FixedRetry(cfg.JobsTestRetryDelay)
	}
	runner, err := jobs.New(jobsCfg)
	if err != nil {
		return fmt.Errorf("jobs: %w", err)
	}
	if err := runner.Start(ctx); err != nil {
		return fmt.Errorf("jobs: %w", err)
	}
	defer func() {
		stopCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = runner.Stop(stopCtx)
	}()
	mcpHandler := memexapi.NewMCP(memexapi.MCPConfig{
		DB: db, Limiter: ratelimit.PerMinute(cfg.RateLimitMCP), Enqueuer: runner.As("mcp"), Logger: logger,
	})
	// The public deck reader, /share/decks/<token>.
	shareHandler := &decks.Handler{
		Store:   db.Shares(),
		Limiter: ratelimit.PerMinute(cfg.RateLimitShare),
		Logger:  logger,
	}
	api := memexapi.New(memexapi.Config{
		DB:           db,
		Verifier:     verifier,
		Enqueuer:     runner.As("api"),
		MCP:          mcpHandler,
		Share:        shareHandler,
		ShareTooMany: decks.ShareTooMany,
		IPLimiter:    ratelimit.PerMinute(cfg.RateLimitIP),
		TokenLimiter: ratelimit.PerMinute(cfg.RateLimitToken),
		Logger:       logger,
	})

	srv := &httpapi.Server{
		DB:          auth.UserTx{Pool: pool, Role: cfg.RLSRole},
		Verifier:    verifier,
		Ready:       pool.Ping,
		CORSOrigins: cfg.CORSOrigins,
		Logger:      logger,
		API:         api,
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
		logger.Info("listening", slog.String("port", cfg.Port), slog.String("env", cfg.Env), slog.String("rls_role", cfg.RLSRole), slog.String("service_role", cfg.ServiceRole))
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
	err = httpServer.Shutdown(shutdownCtx)
	// Audit rows and last_used_at writes still in flight.
	done := make(chan struct{})
	go func() {
		mcpHandler.Wait()
		api.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-shutdownCtx.Done():
		logger.Warn("shutdown: background writes still running")
	}
	return err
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
