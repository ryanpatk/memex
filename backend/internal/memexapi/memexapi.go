// Package memexapi serves memex-api's routes (api/src/index.ts) from
// memexd, with the same URLs, bodies and status codes:
//
//	POST   /api/share              the iOS Shortcut (share.go)
//	POST   /api/capture            capture one link (201 new, 200 duplicate)
//	POST   /api/capture/batch      a resync: up to 25 links, no page reads
//	DELETE /api/links/{id}         undo a capture (the tombstone is the database's)
//	POST   /api/links/{id}/spaces  { spaceId }: file a saved link in a space
//	GET    /api/lookup?url=        the saved link that is the same thing as url
//	GET    /api/spaces, /api/tags  [{ id, name }]
//	POST   /mcp                    hosted MCP for agents (internal/mcp)
//	POST   /agent-tokens           a new agent token, shown once (tokens.go)
//	POST   /deck-shares            a new deck share link, shown once (tokens.go)
//	GET    /share/decks/<token>    public deck (Config.Share; fork D)
//
// /api/* authenticates with an extension / Shortcut token (mx_…), found by
// its hash; /agent-tokens and /deck-shares with the app's Supabase session,
// checked by the same auth.Verifier as /v1 (memex-api asked Supabase Auth).
// Every non-OPTIONS request first meets the per-IP brake, before any
// database work. CORS stays wide open here, as memex-api's did: these
// routes are token-gated, and the extension calls them from any origin.
package memexapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
	"github.com/ryanpatk/memex/backend/internal/pgstore"
)

// Limiter is a rate limiter (internal/ratelimit). Nil means no limit.
type Limiter interface {
	Allow(key string) bool
}

// Enqueuer is what a capture's EnrichLater calls: it hands the read of the
// page behind a new link to the job queue (fork E's internal/jobs). It must
// not block and never fails the capture.
type Enqueuer interface {
	EnqueueEnrich(ctx context.Context, userID string, job capture.EnrichJob)
}

// NoopEnqueuer reads nothing behind a capture.
type NoopEnqueuer struct{}

// EnqueueEnrich implements Enqueuer.
func (NoopEnqueuer) EnqueueEnrich(context.Context, string, capture.EnrichJob) {}

// Config builds a Handler.
type Config struct {
	DB       *pgstore.DB
	Verifier auth.Verifier // the app's session, for /agent-tokens and /deck-shares
	// Enqueuer takes the page reads behind captures; default NoopEnqueuer.
	Enqueuer Enqueuer
	// MCP serves /mcp (NewMCP); nil answers 404.
	MCP http.Handler
	// Share serves /share/decks and /share/decks/<token> (fork D's
	// decks.Handler); nil answers the share route's 404.
	Share http.Handler
	// ShareTooMany writes the share route's 429 for the per-IP brake; default
	// the shape publicDeck.ts' shareTooMany writes.
	ShareTooMany func(http.ResponseWriter)

	IPLimiter    Limiter // IP_RATE_LIMITER: "ip:<address>", every route
	TokenLimiter Limiter // RATE_LIMITER: an mx_ token's id, "agent-tokens:<user>", "deck-shares:<user>"

	Now    func() time.Time
	Logger *slog.Logger
}

// Handler serves memex-api's routes.
type Handler struct {
	cfg Config
	wg  sync.WaitGroup
}

// New makes a Handler.
func New(cfg Config) *Handler {
	if cfg.Enqueuer == nil {
		cfg.Enqueuer = NoopEnqueuer{}
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	return &Handler{cfg: cfg}
}

// Wait blocks until background work (token touches) has finished.
func (h *Handler) Wait() { h.wg.Wait() }

var sharePathRE = regexp.MustCompile(`^/share/decks(/|$)`)

// Owns reports whether a path is memex-api's: memexd sends these here and
// everything else to /v1 (whose CORS allowlist doesn't apply here).
func (h *Handler) Owns(path string) bool { return Owns(path) }

// Owns is Handler.Owns.
func Owns(path string) bool {
	return path == "/mcp" || path == "/agent-tokens" || path == "/deck-shares" ||
		sharePathRE.MatchString(path) || strings.HasPrefix(path, "/api/") || path == "/api"
}

// ── answers ──────────────────────────────────────────────────────────────

var corsHeaders = [][2]string{
	{"Access-Control-Allow-Origin", "*"},
	{"Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS"},
	{"Access-Control-Allow-Headers", "Content-Type, Authorization"},
	{"Access-Control-Max-Age", "86400"},
}

func setHeaders(w http.ResponseWriter, headers [][2]string) {
	for _, kv := range headers {
		w.Header().Set(kv[0], kv[1])
	}
}

// writeJSON is json(): JSON.stringify'd body with the CORS headers.
func writeJSON(w http.ResponseWriter, status int, body any) {
	text, err := jscompat.Stringify(body)
	if err != nil {
		status, text = http.StatusInternalServerError, `{"success":false,"error":"memex couldn’t complete that request"}`
	}
	w.Header().Set("Content-Type", "application/json")
	setHeaders(w, corsHeaders)
	w.WriteHeader(status)
	_, _ = io.WriteString(w, text)
}

type failBody struct {
	Success bool   `json:"success"`
	Error   string `json:"error"`
}

type okBody struct {
	Success bool `json:"success"`
	Data    any  `json:"data"`
}

func fail(w http.ResponseWriter, msg string, status int) {
	writeJSON(w, status, failBody{Error: msg})
}

func ok(w http.ResponseWriter, data any, status int) {
	writeJSON(w, status, okBody{Success: true, Data: data})
}

var shareHeaders = [][2]string{
	{"Content-Type", "application/json"},
	{"Cache-Control", "no-store"},
	{"X-Robots-Tag", "noindex, nofollow"},
	{"Referrer-Policy", "no-referrer"},
	{"X-Content-Type-Options", "nosniff"},
	{"Access-Control-Allow-Origin", "*"},
	{"Access-Control-Allow-Methods", "GET, OPTIONS"},
}

func writeShareAnswer(w http.ResponseWriter, status int, body string, extra ...[2]string) {
	setHeaders(w, shareHeaders)
	setHeaders(w, extra)
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

// tooManyFromIp answers an address over its budget in the shape each
// route's clients expect.
func (h *Handler) tooManyFromIP(w http.ResponseWriter, path string) {
	if sharePathRE.MatchString(path) {
		if h.cfg.ShareTooMany != nil {
			h.cfg.ShareTooMany(w)
			return
		}
		writeShareAnswer(w, http.StatusTooManyRequests, `{"success":false,"error":"Too many requests, slow down"}`, [2]string{"Retry-After", "60"})
		return
	}
	w.Header().Set("Retry-After", "60")
	if path == "/mcp" {
		writeJSON(w, http.StatusTooManyRequests, jscompat.Object{
			{K: "jsonrpc", V: "2.0"}, {K: "id", V: nil},
			{K: "error", V: jscompat.Object{{K: "code", V: -32000}, {K: "message", V: "Too many requests from this address; slow down"}}},
		})
		return
	}
	fail(w, "Too many requests from this address, slow down", http.StatusTooManyRequests)
}

// ClientIP is limits.ts' clientIp, for a server that isn't behind
// Cloudflare too: CF-Connecting-IP, X-Real-IP, then the last X-Forwarded-For
// entry (the one the platform's proxy added; earlier ones are the client's
// word), then the connection's address.
func ClientIP(r *http.Request) string {
	if v := r.Header.Get("CF-Connecting-IP"); v != "" {
		return v
	}
	if v := r.Header.Get("X-Real-IP"); v != "" {
		return v
	}
	if v := r.Header.Values("X-Forwarded-For"); len(v) > 0 {
		parts := strings.Split(v[len(v)-1], ",")
		if last := strings.TrimSpace(parts[len(parts)-1]); last != "" {
			return last
		}
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil && host != "" {
		return host
	}
	return "unknown"
}

func allow(l Limiter, key string) bool {
	if l == nil {
		return true
	}
	return l.Allow(key)
}

// ── bodies ───────────────────────────────────────────────────────────────

const (
	// MaxBodyBytes is MAX_BODY_BYTES (64 KB).
	MaxBodyBytes = 64 * 1024
	// MaxBatchBodyBytes is MAX_BATCH_BODY_BYTES (256 KB).
	MaxBatchBodyBytes = 256 * 1024
)

// bodyTooLarge is BodyTooLargeError.
type bodyTooLarge struct{ limit int }

func (e *bodyTooLarge) Error() string {
	return fmt.Sprintf("Request body too large (limit %d KB)", int(math.Round(float64(e.limit)/1024)))
}

// readBody is readBodyLimited: at most max bytes, refusing a declared
// Content-Length over it before reading anything.
func readBody(r *http.Request, max int) ([]byte, error) {
	if r.ContentLength > int64(max) {
		return nil, &bodyTooLarge{max}
	}
	if r.Body == nil {
		return nil, nil
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, int64(max)+1))
	if err != nil {
		return nil, err
	}
	if len(b) > max {
		return nil, &bodyTooLarge{max}
	}
	return b, nil
}

// readJSON is index.ts' readJson: a parse error is a 400 CaptureError.
func readJSON(r *http.Request, max int) (any, error) {
	b, err := readBody(r, max)
	if err != nil {
		return nil, err
	}
	v, err := capture.DecodeBody(b)
	if err != nil {
		return nil, &capture.CaptureError{Message: "Invalid JSON body", Status: http.StatusBadRequest}
	}
	return v, nil
}

func sha256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// ── routing ──────────────────────────────────────────────────────────────

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := r.URL.EscapedPath()

	// Per-IP brake before anything touches the database.
	if r.Method != http.MethodOptions && !allow(h.cfg.IPLimiter, "ip:"+ClientIP(r)) {
		h.tooManyFromIP(w, path)
		return
	}

	switch {
	case path == "/mcp":
		if h.cfg.MCP == nil {
			fail(w, "Not found", http.StatusNotFound)
			return
		}
		h.cfg.MCP.ServeHTTP(w, r)
		return
	case path == "/agent-tokens":
		h.agentTokens(w, r)
		return
	case path == "/deck-shares":
		h.deckShares(w, r)
		return
	case sharePathRE.MatchString(path):
		if h.cfg.Share == nil {
			writeShareAnswer(w, http.StatusNotFound, `{"success":false,"error":"Not found"}`)
			return
		}
		h.cfg.Share.ServeHTTP(w, r)
		return
	}

	if r.Method == http.MethodOptions {
		setHeaders(w, corsHeaders)
		w.WriteHeader(http.StatusNoContent)
		return
	}

	token, err := h.authenticate(r)
	if err != nil {
		h.cfg.Logger.Warn("memex-api: token lookup failed", slog.String("err", err.Error()))
		fail(w, "Auth backend unavailable", http.StatusBadGateway)
		return
	}
	if token == nil {
		// The Shortcut shows `message` as it is.
		if path == "/api/share" {
			writeJSON(w, http.StatusUnauthorized, jscompat.Object{
				{K: "success", V: false}, {K: "error", V: "Missing or invalid token"},
				{K: "message", V: "Not saved: memex didn’t accept the token. Make a new one in memex → Settings → Access tokens."},
			})
			return
		}
		fail(w, "Missing or invalid token", http.StatusUnauthorized)
		return
	}
	if !allow(h.cfg.TokenLimiter, token.ID) {
		fail(w, "Too many requests, slow down", http.StatusTooManyRequests)
		return
	}
	h.route(w, r, path, token.UserID)
}

var (
	tokenRE      = regexp.MustCompile(`^mx_[A-Za-z0-9_-]{20,128}$`)
	linkSpacesRE = regexp.MustCompile(`^/api/links/([^/]+)/spaces$`)
	linkRE       = regexp.MustCompile(`^/api/links/([^/]+)$`)
)

// authenticate finds the mx_ token behind the request (nil when there is
// none) and records its use behind the answer.
func (h *Handler) authenticate(r *http.Request) (*pgstore.APIToken, error) {
	header := r.Header.Get("Authorization")
	token := ""
	if strings.HasPrefix(header, "Bearer ") {
		token = jscompat.Trim(header[len("Bearer "):])
	}
	if !tokenRE.MatchString(token) {
		return nil, nil
	}
	row, err := h.cfg.DB.LookupAPIToken(r.Context(), sha256Hex(token))
	if err != nil || row == nil || !auth.IsUUID(row.UserID) {
		return nil, err
	}
	h.wg.Add(1)
	go func() {
		defer h.wg.Done()
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 10*time.Second)
		defer cancel()
		_ = h.cfg.DB.TouchAPIToken(ctx, row.ID, row.UserID)
	}()
	return row, nil
}

// service is the capture service for one user: a new link's page is read
// behind the answer, through the Enqueuer.
func (h *Handler) service(ctx context.Context, store *pgstore.CaptureStore, userID string) *capture.Service {
	bg := context.WithoutCancel(ctx)
	return capture.NewService(store, capture.Options{
		EnrichLater: func(job capture.EnrichJob) { h.cfg.Enqueuer.EnqueueEnrich(bg, userID, job) },
	})
}

func (h *Handler) route(w http.ResponseWriter, r *http.Request, path, userID string) {
	ctx := r.Context()
	store := h.cfg.DB.Capture(userID)
	svc := h.service(ctx, store, userID)
	now := func() int64 { return h.cfg.Now().UnixMilli() }

	err := func() error {
		switch {
		case r.Method == http.MethodPost && path == "/api/share":
			body, err := readJSON(r, MaxBodyBytes)
			if err != nil {
				return err
			}
			a, err := h.share(ctx, body, svc, userID)
			if err != nil {
				return err
			}
			writeJSON(w, a.status, a.body)
			return nil

		case r.Method == http.MethodPost && path == "/api/capture":
			body, err := readJSON(r, MaxBodyBytes)
			if err != nil {
				return err
			}
			in, msg := capture.ParseCaptureInput(body, capture.ParseOptions{
				DefaultCapturedBy: "api", AllowedCapturedBy: []string{"extension", "resync", "share", "api"}, Now: now(),
			})
			if msg != "" {
				fail(w, msg, http.StatusBadRequest)
				return nil
			}
			res, err := svc.Capture(ctx, in)
			if err != nil {
				return err
			}
			status := http.StatusCreated
			if res.Duplicate {
				status = http.StatusOK
			}
			ok(w, res, status)
			return nil

		case r.Method == http.MethodPost && path == "/api/capture/batch":
			// A resync never reads pages behind the answer.
			body, err := readJSON(r, MaxBatchBodyBytes)
			if err != nil {
				return err
			}
			batch, msg := capture.ParseCaptureBatch(body, capture.ParseOptions{
				DefaultCapturedBy: "resync", AllowedCapturedBy: []string{"resync", "extension"}, Now: now(),
			})
			if msg != "" {
				fail(w, msg, http.StatusBadRequest)
				return nil
			}
			res, err := capture.CaptureBatch(ctx, store, batch)
			if err != nil {
				return err
			}
			ok(w, res, http.StatusOK)
			return nil
		}

		if m := linkSpacesRE.FindStringSubmatch(path); m != nil && r.Method == http.MethodPost {
			body, err := readJSON(r, MaxBodyBytes)
			if err != nil {
				return err
			}
			spaceID := ""
			if b, isObj := body.(map[string]any); isObj && b["spaceId"] != nil {
				spaceID = jsString(b["spaceId"])
			}
			res, err := svc.AddToSpace(ctx, m[1], spaceID)
			if err != nil {
				return err
			}
			ok(w, res, http.StatusOK)
			return nil
		}

		if m := linkRE.FindStringSubmatch(path); m != nil && r.Method == http.MethodDelete {
			deleted, err := svc.Remove(ctx, m[1])
			if err != nil {
				return err
			}
			if !deleted {
				fail(w, "Link not found", http.StatusNotFound)
				return nil
			}
			ok(w, map[string]bool{"deleted": true}, http.StatusOK)
			return nil
		}

		switch {
		case r.Method == http.MethodGet && path == "/api/lookup":
			res, err := svc.Lookup(ctx, r.URL.Query().Get("url"))
			if err != nil {
				return err
			}
			ok(w, res, http.StatusOK)
		case r.Method == http.MethodGet && path == "/api/spaces":
			rows, err := h.cfg.DB.ListSpaces(ctx, userID)
			if err != nil {
				return err
			}
			ok(w, rows, http.StatusOK)
		case r.Method == http.MethodGet && path == "/api/tags":
			rows, err := h.cfg.DB.ListTags(ctx, userID)
			if err != nil {
				return err
			}
			ok(w, rows, http.StatusOK)
		default:
			fail(w, "Not found", http.StatusNotFound)
		}
		return nil
	}()
	if err == nil {
		return
	}

	// /api/share's answers always carry a `message` for the Shortcut to show.
	answer := func(msg string, status int) {
		if path == "/api/share" {
			writeJSON(w, status, jscompat.Object{{K: "success", V: false}, {K: "error", V: msg}, {K: "message", V: "Not saved: " + msg}})
			return
		}
		fail(w, msg, status)
	}
	var tooLarge *bodyTooLarge
	var ce *capture.CaptureError
	switch {
	case errors.As(err, &tooLarge):
		answer(tooLarge.Error(), http.StatusRequestEntityTooLarge)
	case errors.As(err, &ce):
		status := ce.Status
		if status == 0 {
			status = http.StatusBadRequest
		}
		answer(ce.Message, status)
	default:
		h.cfg.Logger.Error("memex-api error", slog.String("err", err.Error()))
		answer("memex couldn’t complete that request", http.StatusBadGateway)
	}
}

// jsString is String(v) for a JSON value.
func jsString(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case bool:
		if t {
			return "true"
		}
		return "false"
	case nil:
		return "null"
	case []any:
		parts := make([]string, len(t))
		for i, e := range t {
			if e != nil {
				parts[i] = jsString(e)
			}
		}
		return strings.Join(parts, ",")
	case map[string]any:
		return "[object Object]"
	}
	return fmt.Sprint(v)
}
