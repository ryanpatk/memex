package memexapi

import (
	"context"
	"log/slog"
	"time"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/mcp"
	"github.com/ryanpatk/memex/backend/internal/pgstore"
)

// MCPConfig builds the /mcp handler over Postgres.
type MCPConfig struct {
	DB       *pgstore.DB
	Limiter  mcp.RateLimiter // MCP_RATE_LIMITER: "mcp:<token id>"
	Enqueuer Enqueuer        // save_link's page read; default NoopEnqueuer
	Now      func() time.Time
	Logger   *slog.Logger
}

// NewMCP is api/src/mcp/handler.ts over pgstore: agent tokens, the audit
// log and last_used_at through auth.ServiceTx; a request's tools over the
// token owner's stores. A read token gets no write store or capturer.
// Audit rows and touches run in the background: call Wait on shutdown.
func NewMCP(cfg MCPConfig) *mcp.Handler {
	if cfg.Enqueuer == nil {
		cfg.Enqueuer = NoopEnqueuer{}
	}
	bookkeeping := pgstore.MCP{DB: cfg.DB}
	return mcp.NewHandler(mcp.Config{
		Tokens:  bookkeeping,
		Touch:   bookkeeping,
		Audit:   bookkeeping,
		Limiter: cfg.Limiter,
		Services: func(ctx context.Context, p mcp.Principal) (mcp.Services, error) {
			s := cfg.DB.Agent(p.UserID)
			out := mcp.Services{Read: s}
			if agent.ScopeAllows(p.Scope, agent.AccessWrite) {
				bg := context.WithoutCancel(ctx)
				userID := p.UserID
				svc := capture.NewService(cfg.DB.Capture(userID), capture.Options{
					EnrichLater: func(job capture.EnrichJob) { cfg.Enqueuer.EnqueueEnrich(bg, userID, job) },
				})
				out.Write = s
				out.Capture = &pgstore.Capturer{Service: svc, Now: cfg.Now}
			}
			return out, nil
		},
		Now:        cfg.Now,
		Logger:     cfg.Logger,
		Background: true,
	})
}
