package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// Runner runs database work as one user (auth.UserTx).
type Runner interface {
	Read(ctx context.Context, userID string, fn func(pgx.Tx) error) error
}

// Server holds what the handlers need.
type Server struct {
	DB          Runner
	Verifier    auth.Verifier
	Ready       func(context.Context) error // /readyz: can the database answer?
	CORSOrigins []string
	Logger      *slog.Logger
}

type readFunc func(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error)

// read wraps a handler in one read-only, RLS-scoped transaction as the
// request's user and writes its result (or error) as JSON.
func (s *Server) read(fn readFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := auth.FromContext(r.Context())
		if !ok {
			writeError(w, r, errUnauthorized)
			return
		}
		var out any
		err := s.DB.Read(r.Context(), id.UserID, func(tx pgx.Tx) error {
			var err error
			out, err = fn(r.Context(), store.New(tx), r, id.UserID)
			return err
		})
		if err != nil {
			writeError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	}
}

// Handler is the whole HTTP surface.
func (s *Server) Handler() http.Handler {
	logger := s.Logger
	if logger == nil {
		logger = slog.Default()
	}
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if s.Ready != nil {
			if err := s.Ready(ctx); err != nil {
				logger.Warn("not ready", slog.String("err", err.Error()))
				writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
				return
			}
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
	})

	authed := requireAuth(s.Verifier)
	v1 := func(pattern string, fn readFunc) { mux.Handle(pattern, authed(s.read(fn))) }

	v1("GET /v1/counts", s.getCounts)
	v1("GET /v1/links", s.listLinks)
	v1("GET /v1/links/{id}", s.getLink)
	v1("GET /v1/link-deletions", s.listLinkDeletions)
	v1("GET /v1/notes", s.listNotes)
	v1("GET /v1/tasks", s.listTasks)
	v1("GET /v1/jots", s.listJots)
	v1("GET /v1/saved-views", s.listSavedViews)
	v1("GET /v1/tags", s.listTags)
	v1("GET /v1/tags/{id}", s.getTag)
	v1("GET /v1/tags/{id}/usage", s.getTagUsage)
	v1("GET /v1/spaces", s.listSpaces)
	v1("GET /v1/spaces/{id}", s.getSpace)
	v1("GET /v1/spaces/{id}/links", s.listSpaceLinks)
	v1("GET /v1/space-links", s.listSpaceLinkMemberships)
	v1("GET /v1/space-notes", s.listSpaceNoteMemberships)
	v1("GET /v1/space-tasks", s.listSpaceTaskMemberships)
	v1("GET /v1/decks", s.listDecks)
	v1("GET /v1/decks/{id}/links", s.listDeckLinksForDeck)
	v1("GET /v1/deck-links", s.listDeckLinks)
	v1("GET /v1/deck-shares", s.listDeckShares)
	v1("GET /v1/api-tokens", s.listAPITokens)
	v1("GET /v1/agent-tokens", s.listAgentTokens)
	v1("GET /v1/inbox-proposals", s.listInboxProposals)
	v1("GET /v1/projects", s.listProjects)
	v1("GET /v1/projects/{id}", s.getProject)

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, notFound("no such endpoint"))
	})

	// Outermost first: request id → log line → recover → CORS → routes.
	var h http.Handler = mux
	h = withCORS(s.CORSOrigins)(h)
	h = withRecover(h)
	h = withLogging(h)
	h = withRequestID(logger)(h)
	return h
}
