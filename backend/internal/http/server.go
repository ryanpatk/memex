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
	Write(ctx context.Context, userID string, fn func(pgx.Tx) error) error
}

// Server holds what the handlers need.
type Server struct {
	DB          Runner
	Verifier    auth.Verifier
	Ready       func(context.Context) error // /readyz: can the database answer?
	CORSOrigins []string
	Logger      *slog.Logger
	// API serves memex-api's routes (/api/*, /mcp, /agent-tokens,
	// /deck-shares, /share/decks/…; internal/memexapi) beside /v1. They keep
	// their own wide-open CORS: CORSOrigins applies to /v1 and health only.
	API APIHandler
}

// APIHandler is a handler that claims some paths (internal/memexapi.Handler).
type APIHandler interface {
	http.Handler
	Owns(path string) bool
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

	// Writes (writes.go, writes_decks.go): one read-write transaction each.
	w := func(pattern string, fn writeFunc) { mux.Handle(pattern, authed(s.write(fn))) }

	w("POST /v1/links", s.createLink)
	w("POST /v1/links/batch", s.createLinks)
	w("POST /v1/links/reorder", s.reorderLinks)
	w("PATCH /v1/links/{id}", s.updateLink)
	w("DELETE /v1/links/{id}", s.deleteLink)
	w("PUT /v1/links/{id}/tags", s.setLinkTags)
	w("POST /v1/notes", s.createNote)
	w("PATCH /v1/notes/{id}", s.updateNote)
	w("DELETE /v1/notes/{id}", s.deleteNote)
	w("PUT /v1/notes/{id}/tags", s.setNoteTags)
	w("POST /v1/tasks", s.createTask)
	w("PATCH /v1/tasks/{id}", s.updateTask)
	w("DELETE /v1/tasks/{id}", s.deleteTask)
	w("PUT /v1/tasks/{id}/tags", s.setTaskTags)
	w("POST /v1/tags", s.createTag)
	w("PATCH /v1/tags/{id}", s.updateTag)
	w("DELETE /v1/tags/{id}", s.deleteTag)
	w("POST /v1/jots", s.createJot)
	w("PATCH /v1/jots/{id}", s.updateJot)
	w("DELETE /v1/jots/{id}", s.deleteJot)
	w("POST /v1/spaces", s.createSpace)
	w("PATCH /v1/spaces/{id}", s.updateSpace)
	w("DELETE /v1/spaces/{id}", s.deleteSpace)
	w("POST /v1/spaces/{id}/links", addSpaceLinks)
	w("DELETE /v1/spaces/{id}/links/{itemId}", removeSpaceLink)
	w("PATCH /v1/spaces/{id}/links/{itemId}/pin", s.setSpaceLinkPin)
	w("POST /v1/spaces/{id}/notes", addSpaceNotes)
	w("DELETE /v1/spaces/{id}/notes/{itemId}", removeSpaceNote)
	w("POST /v1/spaces/{id}/tasks", addSpaceTasks)
	w("DELETE /v1/spaces/{id}/tasks/{itemId}", removeSpaceTask)
	w("POST /v1/saved-views", s.createSavedView)
	w("PATCH /v1/saved-views/{id}", s.updateSavedView)
	w("DELETE /v1/saved-views/{id}", s.deleteSavedView)
	w("POST /v1/decks", s.createDeck)
	w("PATCH /v1/decks/{id}", s.updateDeck)
	w("DELETE /v1/decks/{id}", s.deleteDeck)
	w("POST /v1/decks/{id}/links", s.addDeckLinks)
	w("PATCH /v1/decks/{id}/links", s.reorderDeckLinks)
	w("DELETE /v1/decks/{id}/links/{linkId}", s.removeDeckLink)
	w("POST /v1/deck-shares/{id}/revoke", s.revokeDeckShare)
	w("POST /v1/api-tokens", s.createApiToken)
	w("DELETE /v1/api-tokens/{id}", s.deleteApiToken)
	w("POST /v1/agent-tokens/{id}/revoke", s.revokeAgentToken)
	w("POST /v1/agent-tokens/revoke-all", s.revokeAllAgentTokens)
	w("POST /v1/inbox-proposals/{id}/decide", s.decideProposal)
	w("POST /v1/projects", s.createProject)
	w("PATCH /v1/projects/{id}", s.updateProject)
	w("DELETE /v1/projects/{id}", s.deleteProject)

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, notFound("no such endpoint"))
	})

	// Outermost first: request id → log line → recover → CORS → routes; the
	// memex-api routes skip the CORS allowlist (they set their own headers).
	routes := withCORS(s.CORSOrigins)(mux)
	var h http.Handler = routes
	if api := s.API; api != nil {
		h = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if api.Owns(r.URL.EscapedPath()) {
				api.ServeHTTP(w, r)
				return
			}
			routes.ServeHTTP(w, r)
		})
	}
	h = withRecover(h)
	h = withLogging(h)
	h = withRequestID(logger)(h)
	return h
}
