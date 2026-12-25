package mcp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// MaxBodyBytes caps a request body (64 KB: the largest write, a 50,000-character note, fits).
const MaxBodyBytes = 64 * 1024

// MaxBatch is the most JSON-RPC messages one request may carry.
const MaxBatch = 20

const (
	rateLogEvery = time.Minute
	touchEvery   = 60 * time.Second
)

// Principal is who a request acts for: an agent token and its owner.
type Principal struct {
	TokenID    string
	UserID     string
	ClientName string
	Scope      string
	ExpiresAt  *string
}

// TokenLookup finds an agent token by the SHA-256 hex of its secret. It
// returns nil, nil when there is none; an error means the backend failed (503).
type TokenLookup interface {
	LookupAgentToken(ctx context.Context, sha256Hex string) (*agent.TokenRow, error)
}

// TokenToucher records that a token was used (agent_tokens.last_used_at),
// at most once a minute per token. Errors are ignored.
type TokenToucher interface {
	TouchAgentToken(ctx context.Context, tokenID, userID string, at time.Time) error
}

// AuditWriter writes mcp_audit_log rows for one user, after the reply.
// Errors are logged, never shown to the client.
type AuditWriter interface {
	WriteAudit(ctx context.Context, userID string, rows []AuditRow) error
}

// RateLimiter is the per-token brake (key "mcp:<token id>"). Optional: nil
// lets everything through, as the Worker does without its binding.
type RateLimiter interface {
	Allow(key string) bool
}

// Services are the stores one request's tools run over, already scoped to
// the principal's user. Write and Capture may be nil for a read token.
type Services struct {
	Read    agent.ReadStore
	Write   agent.WriteStore
	Capture agent.Capturer
}

// ServiceFactory builds a request's stores for its principal.
type ServiceFactory func(ctx context.Context, p Principal) (Services, error)

// Config wires a Handler to storage. Tokens, Audit and Services are required.
type Config struct {
	Tokens   TokenLookup
	Touch    TokenToucher
	Audit    AuditWriter
	Limiter  RateLimiter
	Services ServiceFactory
	// Now is the clock (tests); default time.Now.
	Now    func() time.Time
	Logger *slog.Logger
	// Background runs audit writes and token touches in goroutines (Wait
	// blocks until they finish). Otherwise the touch runs at once, after auth,
	// and audit writes run after the reply has been written and flushed,
	// before ServeHTTP returns.
	Background bool
}

// Handler serves /mcp: POST JSON-RPC, OPTIONS for CORS; GET and DELETE get 405.
type Handler struct {
	cfg        Config
	wg         sync.WaitGroup
	mu         sync.Mutex
	rateLogged map[string]time.Time
}

// NewHandler builds the /mcp handler.
func NewHandler(cfg Config) *Handler {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	return &Handler{cfg: cfg, rateLogged: map[string]time.Time{}}
}

// Wait blocks until background audit writes and touches have finished.
func (h *Handler) Wait() { h.wg.Wait() }

// CORS is the headers every /mcp reply carries.
var CORS = [][2]string{
	{"Access-Control-Allow-Origin", "*"},
	{"Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS"},
	{"Access-Control-Allow-Headers", "Content-Type, Authorization, Accept, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID"},
	{"Access-Control-Expose-Headers", "Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate, Retry-After"},
	{"Access-Control-Max-Age", "86400"},
}

// reply is a complete HTTP answer, built before it is written so the audit
// can read it.
type reply struct {
	status  int
	headers [][2]string
	body    string
}

func (rp reply) write(w http.ResponseWriter) {
	h := w.Header()
	for _, kv := range CORS {
		h.Set(kv[0], kv[1])
	}
	for _, kv := range rp.headers {
		h.Set(kv[0], kv[1])
	}
	w.WriteHeader(rp.status)
	if rp.body != "" {
		_, _ = io.WriteString(w, rp.body)
	}
	if f, ok := w.(http.Flusher); ok {
		f.Flush()
	}
}

func (rp reply) contentType() string {
	for _, kv := range rp.headers {
		if strings.EqualFold(kv[0], "Content-Type") {
			return kv[1]
		}
	}
	return ""
}

// rpcError is handler.ts's rpcError: a JSON-RPC error outside any request.
func rpcError(status, code int, message string, headers ...[2]string) reply {
	body := jscompat.MustStringify(jscompat.Object{
		{K: "jsonrpc", V: "2.0"}, {K: "id", V: nil},
		{K: "error", V: jscompat.Object{{K: "code", V: code}, {K: "message", V: message}}},
	})
	return reply{status: status, headers: append([][2]string{{"Content-Type", "application/json"}}, headers...), body: body}
}

// after runs fn after the reply: in the background, or now.
func (h *Handler) after(fn func(ctx context.Context)) {
	ctx := context.Background()
	if h.cfg.Background {
		h.wg.Add(1)
		go func() {
			defer h.wg.Done()
			fn(ctx)
		}()
		return
	}
	fn(ctx)
}

func (h *Handler) writeAudit(p Principal, rows []AuditRow) func(context.Context) {
	return func(ctx context.Context) {
		if len(rows) == 0 {
			return
		}
		if err := h.cfg.Audit.WriteAudit(ctx, p.UserID, rows); err != nil {
			h.cfg.Logger.Error("mcp audit write failed", "err", err)
		}
	}
}

func (h *Handler) limited(tokenID string) bool {
	return h.cfg.Limiter != nil && !h.cfg.Limiter.Allow("mcp:"+tokenID)
}

type authResult struct {
	principal *Principal
	reason    string // missing · malformed · unknown · revoked · expired · invalid
	token     *agent.TokenRow
	touch     bool
}

func (h *Handler) authenticate(ctx context.Context, r *http.Request, now time.Time) (authResult, error) {
	header := r.Header.Get("Authorization")
	if len(r.Header.Values("Authorization")) == 0 {
		return authResult{reason: "missing"}, nil
	}
	token := agent.AgentBearerToken(header)
	if token == "" {
		return authResult{reason: "malformed"}, nil
	}
	sum := sha256.Sum256([]byte(token))
	row, err := h.cfg.Tokens.LookupAgentToken(ctx, hex.EncodeToString(sum[:]))
	if err != nil {
		return authResult{}, err
	}
	if row == nil {
		return authResult{reason: "unknown"}, nil
	}
	check := agent.CheckAgentToken(*row, now)
	if !check.OK {
		return authResult{reason: check.Reason, token: row}, nil
	}
	touch := row.LastUsedAt == nil || *row.LastUsedAt == ""
	if !touch {
		last, ok := agent.ParseDate(*row.LastUsedAt)
		touch = !ok || now.UnixMilli()-last > touchEvery.Milliseconds()
	}
	return authResult{
		principal: &Principal{TokenID: row.ID, UserID: row.UserID, ClientName: row.ClientName, Scope: check.Scope, ExpiresAt: row.ExpiresAt},
		touch:     touch,
	}, nil
}

// ServeHTTP is handleMcp.
func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		reply{status: http.StatusNoContent}.write(w)
		return
	}
	ctx := r.Context()
	now := h.cfg.Now()

	auth, err := h.authenticate(ctx, r, now)
	if err != nil {
		h.cfg.Logger.Error("mcp auth backend error", "err", err)
		rpcError(503, -32603, "Auth backend unavailable", [2]string{"Retry-After", "5"}).write(w)
		return
	}
	if auth.principal == nil {
		if auth.token != nil {
			// A real token that's revoked or expired: its owner is known, so the
			// refusal is audited (behind the rate limit).
			t := auth.token
			p := Principal{TokenID: t.ID, UserID: t.UserID, ClientName: t.ClientName, Scope: agent.ScopeRead, ExpiresAt: t.ExpiresAt}
			if !h.limited(t.ID) {
				defer h.after(h.writeAudit(p, []AuditRow{singleRow(p, "auth", agent.AuditDenied, "token "+auth.reason)}))
			}
		}
		message := "Invalid token"
		switch auth.reason {
		case "missing":
			message = "Missing token: send Authorization: Bearer mxa_…"
		case "revoked":
			message = "This token has been revoked"
		case "expired":
			message = "This token has expired"
		}
		challenge := `Bearer realm="memex", error="invalid_token"`
		if auth.reason == "missing" {
			challenge = `Bearer realm="memex"`
		}
		rpcError(401, -32001, message, [2]string{"WWW-Authenticate", challenge}).write(w)
		return
	}
	p := *auth.principal
	if auth.touch && h.cfg.Touch != nil {
		// Started at once, as the Worker's waitUntil(touch) is: it isn't on the
		// reply's path in background mode.
		h.after(func(ctx context.Context) {
			_ = h.cfg.Touch.TouchAgentToken(ctx, p.TokenID, p.UserID, now)
		})
	}

	if h.limited(p.TokenID) {
		h.mu.Lock()
		last := h.rateLogged[p.TokenID]
		logIt := now.Sub(last) > rateLogEvery
		if logIt {
			h.rateLogged[p.TokenID] = now
		}
		h.mu.Unlock()
		if logIt {
			defer h.after(h.writeAudit(p, []AuditRow{singleRow(p, "rate_limit", agent.AuditRateLimited, "per-token limit reached")}))
		}
		rpcError(429, -32000, "Too many requests for this token; slow down", [2]string{"Retry-After", "60"}).write(w)
		return
	}

	// GET (a 2025 SSE stream) and DELETE (end a session) don't apply to a
	// stateless server; not an MCP message, so not audited.
	if r.Method != http.MethodPost {
		rpcError(405, -32000, "Method not allowed: this server is stateless, POST JSON-RPC messages", [2]string{"Allow", "POST, OPTIONS"}).write(w)
		return
	}

	raw, tooLarge, err := readLimited(r, MaxBodyBytes)
	if tooLarge {
		defer h.after(h.writeAudit(p, []AuditRow{singleRow(p, "(body)", agent.AuditInvalid, "body too large")}))
		rpcError(413, -32600, "Request body too large").write(w)
		return
	}
	var body any
	if err == nil {
		body, err = jscompat.Parse([]byte(jscompat.ValidUTF8(string(raw))))
	}
	if err != nil {
		defer h.after(h.writeAudit(p, []AuditRow{singleRow(p, "(body)", agent.AuditInvalid, "parse error")}))
		rpcError(400, -32700, "Parse error: the body must be JSON-RPC").write(w)
		return
	}
	messages, isBatch := body.([]any)
	if !isBatch {
		messages = []any{body}
	}
	if len(messages) == 0 || len(messages) > MaxBatch {
		defer h.after(h.writeAudit(p, []AuditRow{singleRow(p, "(batch)", agent.AuditInvalid, "batch of "+itoa(len(messages)))}))
		rpcError(400, -32600, "Send between 1 and 20 messages per request").write(w)
		return
	}

	ex := &exchange{h: h, p: p, now: now, ctx: ctx}
	rp := ex.serve(r, body)
	rp.write(w)
	rows := buildAuditRows(p, messages, responsesByID(rp.contentType(), rp.body), ex.outcomes)
	h.after(h.writeAudit(p, rows))
}

func itoa(n int) string { return jscompat.NumberString(float64(n)) }

// readLimited reads at most max bytes of the body; tooLarge when there is more.
func readLimited(r *http.Request, max int64) ([]byte, bool, error) {
	if r.ContentLength > max {
		return nil, true, nil
	}
	if r.Body == nil {
		return nil, false, nil
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, max+1))
	if err != nil {
		return nil, false, err
	}
	if int64(len(b)) > max {
		return nil, true, nil
	}
	return b, false, nil
}

// ── tools ──────────────────────────────────────────────────────────────────

// counting wraps a request's stores to tell whether a tool touched storage
// (the TypeScript server answers such calls after quicker ones in a batch).
type counting struct {
	mu sync.Mutex
	n  int
}

func (c *counting) hit() { c.mu.Lock(); c.n++; c.mu.Unlock() }
func (c *counting) get() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.n
}

type countingRead struct {
	agent.ReadStore
	c *counting
}

func (s countingRead) ListItems(ctx context.Context, q agent.ItemQuery) ([]agent.Record, error) {
	s.c.hit()
	return s.ReadStore.ListItems(ctx, q)
}
func (s countingRead) GetItem(ctx context.Context, t, id string) (*agent.Record, error) {
	s.c.hit()
	return s.ReadStore.GetItem(ctx, t, id)
}
func (s countingRead) ListSpaces(ctx context.Context) ([]agent.SpaceRecord, error) {
	s.c.hit()
	return s.ReadStore.ListSpaces(ctx)
}
func (s countingRead) Activity(ctx context.Context, q agent.ActivityQuery) ([]agent.ActivityRecord, error) {
	s.c.hit()
	return s.ReadStore.Activity(ctx, q)
}

type countingWrite struct {
	agent.WriteStore
	c *counting
}

func (s countingWrite) GetSpace(ctx context.Context, id string) (*agent.SpaceRef, error) {
	s.c.hit()
	return s.WriteStore.GetSpace(ctx, id)
}
func (s countingWrite) GetEditable(ctx context.Context, t, id string) (*agent.EditableItem, error) {
	s.c.hit()
	return s.WriteStore.GetEditable(ctx, t, id)
}
func (s countingWrite) InsertJot(ctx context.Context, row agent.NewJot) (agent.CreatedRow, error) {
	s.c.hit()
	return s.WriteStore.InsertJot(ctx, row)
}
func (s countingWrite) InsertNote(ctx context.Context, row agent.NewNote) (agent.CreatedRow, error) {
	s.c.hit()
	return s.WriteStore.InsertNote(ctx, row)
}
func (s countingWrite) InsertTask(ctx context.Context, row agent.NewTask) (agent.CreatedRow, error) {
	s.c.hit()
	return s.WriteStore.InsertTask(ctx, row)
}
func (s countingWrite) ClaimKey(ctx context.Context, c agent.WriteKeyClaim) (agent.KeyClaim, error) {
	s.c.hit()
	return s.WriteStore.ClaimKey(ctx, c)
}

type countingCapture struct {
	agent.Capturer
	c *counting
}

func (s countingCapture) CaptureLink(ctx context.Context, in agent.LinkCapture) (agent.CapturedLink, bool, error) {
	s.c.hit()
	return s.Capturer.CaptureLink(ctx, in)
}

// exchange is one POST's worth of JSON-RPC.
type exchange struct {
	h        *Handler
	p        Principal
	now      time.Time
	ctx      context.Context
	outcomes []*toolOutcome
	services *toolServices
	io       *counting
	svcErr   error
}

func (ex *exchange) toolServices() (*toolServices, error) {
	if ex.services != nil || ex.svcErr != nil {
		return ex.services, ex.svcErr
	}
	s, err := ex.h.cfg.Services(ex.ctx, ex.p)
	if err != nil {
		ex.svcErr = err
		return nil, err
	}
	ex.io = &counting{}
	clock := func() time.Time { return ex.now }
	ts := &toolServices{reads: agent.NewReadService(countingRead{s.Read, ex.io}, clock)}
	if agent.ScopeAllows(ex.p.Scope, agent.AccessWrite) && s.Write != nil {
		var capture agent.Capturer
		if s.Capture != nil {
			capture = countingCapture{s.Capture, ex.io}
		}
		ts.writes = agent.NewWriteService(countingWrite{s.Write, ex.io}, agent.Writer{ClientName: ex.p.ClientName, TokenID: ex.p.TokenID}, capture, clock)
	}
	ex.services = ts
	return ts, nil
}

func errorResult(message string) jscompat.Object {
	return jscompat.Object{{K: "content", V: []any{textContent(message)}}, {K: "isError", V: true}}
}

func textContent(text string) jscompat.Object {
	return jscompat.Object{{K: "type", V: "text"}, {K: "text", V: text}}
}

// userFacing reports whether an error's message is meant for the agent.
func userFacing(err error) bool {
	var in *agent.InputError
	var nf *agent.NotFoundError
	var ce *agent.CaptureInputError
	return errors.As(err, &in) || errors.As(err, &nf) || errors.As(err, &ce)
}

// callTool is runTool: scope check, run, count, fence. It reports whether
// the run touched storage.
func (ex *exchange) callTool(t *Tool, args jscompat.Object) (jscompat.Object, bool) {
	outcome := &toolOutcome{tool: t.Name, status: agent.AuditOK}
	ex.outcomes = append(ex.outcomes, outcome)
	started := ex.h.cfg.Now()
	defer func() { outcome.ms = ex.h.cfg.Now().Sub(started).Milliseconds() }()
	if !agent.ScopeAllows(ex.p.Scope, t.Access) {
		outcome.status = agent.AuditDenied
		outcome.err = strp("scope " + ex.p.Scope + " does not allow " + t.Access + " tools")
		return errorResult("This token (scope: " + ex.p.Scope + ") can't use " + t.Name + "."), false
	}
	fail := func(err error) (jscompat.Object, bool) {
		outcome.status = agent.AuditError
		if userFacing(err) {
			outcome.err = strp(clip(err.Error(), 200))
			return errorResult(err.Error()), true
		}
		ex.h.cfg.Logger.Error("mcp tool failed", "tool", t.Name, "err", err)
		outcome.err = strp("internal error")
		return errorResult("memex couldn’t complete that request. Try again shortly."), true
	}
	s, err := ex.toolServices()
	if err != nil {
		return fail(err)
	}
	before := ex.io.get()
	result, err := runTool(t.Name, *s, ex.ctx, args)
	touched := ex.io.get() > before
	if err != nil {
		r, _ := fail(err)
		return r, touched
	}
	n := toolCount(t.Name, result)
	outcome.count = &n
	if t.Access == agent.AccessWrite {
		outcome.ref = agent.WriteRef(result)
	}
	// Counts and refs come from the raw result; what the model reads has fetched text fenced.
	plain, err := jscompat.Parse([]byte(jscompat.MustStringify(result)))
	if err != nil {
		r, _ := fail(err)
		return r, touched
	}
	return jscompat.Object{{K: "content", V: []any{textContent(jscompat.MustStringify(FenceFetched(plain)))}}}, touched
}
