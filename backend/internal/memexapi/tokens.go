package memexapi

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// AgentTokenLimits is AGENT_TOKEN_LIMITS.
var AgentTokenLimits = struct{ MaxLive, MaxExpiryDays int }{25, 365}

// DeckShareLimits is DECK_SHARE_LIMITS (packages/core/src/decks.ts).
var DeckShareLimits = struct{ PerDeck, PerUser, LabelMax int }{5, 50, 80}

const tokenRouteMaxBody = 4096

var (
	jwtRE         = regexp.MustCompile(`^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$`)
	bearerRE      = regexp.MustCompile(`(?i)^Bearer\s+(\S+)$`)
	deckExpiries  = []float64{7, 30, 90}
	deckShareKeys = map[string]bool{"deckId": true, "label": true, "expiresInDays": true}
)

var tokenRouteCORS = [][2]string{
	{"Access-Control-Allow-Origin", "*"},
	{"Access-Control-Allow-Methods", "POST, OPTIONS"},
	{"Access-Control-Allow-Headers", "Content-Type, Authorization"},
	{"Access-Control-Max-Age", "86400"},
}

// tokenReply is agentTokens.ts / deckShares.ts reply(): no-store, its own CORS.
func tokenReply(w http.ResponseWriter, status int, body any) {
	text := jscompat.MustStringify(body)
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	setHeaders(w, tokenRouteCORS)
	w.WriteHeader(status)
	_, _ = io.WriteString(w, text)
}

func tokenFail(w http.ResponseWriter, msg string, status int) {
	tokenReply(w, status, failBody{Error: msg})
}

// randomToken is prefix + 32 random bytes, base64url without padding.
func randomToken(prefix string) string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return prefix + base64.RawURLEncoding.EncodeToString(b)
}

// sessionUser is the user behind the app's session token, or "" (checked
// with auth.Verifier, where memex-api asked Supabase Auth's /auth/v1/user).
// Agent (mxa_) and extension (mx_) tokens aren't JWT-shaped: refused.
func (h *Handler) sessionUser(ctx context.Context, header string) string {
	m := bearerRE.FindStringSubmatch(header)
	if m == nil || !jwtRE.MatchString(m[1]) || h.cfg.Verifier == nil {
		return ""
	}
	id, err := h.cfg.Verifier.Verify(ctx, m[1])
	if err != nil || !auth.IsUUID(id.UserID) {
		return ""
	}
	return id.UserID
}

// tokenRouteBody reads and parses a token route's body ("" is {}). It
// writes the failure itself and returns ok false.
func tokenRouteBody(w http.ResponseWriter, r *http.Request) (any, bool) {
	b, err := readBody(r, tokenRouteMaxBody)
	if err != nil {
		if _, tooLarge := err.(*bodyTooLarge); tooLarge {
			tokenFail(w, "Body too large", http.StatusRequestEntityTooLarge)
		} else {
			tokenFail(w, "Invalid JSON body", http.StatusBadRequest)
		}
		return nil, false
	}
	if len(b) == 0 {
		b = []byte("{}")
	}
	v, err := jscompat.Parse(b)
	if err != nil {
		tokenFail(w, "Invalid JSON body", http.StatusBadRequest)
		return nil, false
	}
	return v, true
}

// tokenRouteStart is what both token routes do first: OPTIONS, the method,
// the session and the per-user limit. It returns the user, or "" when it
// has answered.
func (h *Handler) tokenRouteStart(w http.ResponseWriter, r *http.Request, unauthorized, limitKey string) string {
	if r.Method == http.MethodOptions {
		setHeaders(w, tokenRouteCORS)
		w.WriteHeader(http.StatusNoContent)
		return ""
	}
	if r.Method != http.MethodPost {
		tokenFail(w, "Method not allowed", http.StatusMethodNotAllowed)
		return ""
	}
	userID := h.sessionUser(r.Context(), r.Header.Get("Authorization"))
	if userID == "" {
		tokenFail(w, unauthorized, http.StatusUnauthorized)
		return ""
	}
	if !allow(h.cfg.TokenLimiter, limitKey+userID) {
		tokenFail(w, "Too many requests, slow down", http.StatusTooManyRequests)
		return ""
	}
	return userID
}

func jsNumber(v any) (float64, bool) {
	n, isNum := v.(json.Number)
	if !isNum {
		return 0, false
	}
	f, err := strconv.ParseFloat(string(n), 64)
	return f, err == nil
}

// ── POST /agent-tokens ───────────────────────────────────────────────────

type createToken struct {
	name, scope   string
	expiresInDays *int
}

// parseCreateToken is agentTokens.ts parseCreateToken.
func parseCreateToken(body any) (createToken, string) {
	b, isObj := body.(jscompat.Object)
	if !isObj {
		return createToken{}, "Body must be a JSON object"
	}
	rawName, _ := b.Get("name")
	name, valid := agent.NormalizeClientName(rawName)
	if !valid || name == "" {
		return createToken{}, `name is required (1–80 characters), e.g. "Grok Bot: memex project"`
	}
	scope := agent.ScopeRead
	if v, has := b.Get("scope"); has && v != nil {
		s, isStr := v.(string)
		if !isStr || !agent.IsScope(s) {
			return createToken{}, "scope must be " + agent.ScopeRead + " or " + agent.ScopeReadWrite
		}
		scope = s
	}
	out := createToken{name: name, scope: scope}
	if v, has := b.Get("expires_in_days"); has && v != nil {
		d, isNum := jsNumber(v)
		if !isNum || d != math.Trunc(d) || d < 1 || d > float64(AgentTokenLimits.MaxExpiryDays) {
			return createToken{}, fmt.Sprintf("expires_in_days must be a whole number from 1 to %d, or null for no expiry", AgentTokenLimits.MaxExpiryDays)
		}
		days := int(d)
		out.expiresInDays = &days
	}
	return out, ""
}

func (h *Handler) agentTokens(w http.ResponseWriter, r *http.Request) {
	userID := h.tokenRouteStart(w, r, "Sign in to memex to create agent tokens", "agent-tokens:")
	if userID == "" {
		return
	}
	body, good := tokenRouteBody(w, r)
	if !good {
		return
	}
	in, msg := parseCreateToken(body)
	if msg != "" {
		tokenFail(w, msg, http.StatusBadRequest)
		return
	}
	ctx := r.Context()
	now := h.cfg.Now()
	failed := func(err error) {
		h.cfg.Logger.Error("agent token create failed", slog.String("err", err.Error()))
		tokenFail(w, "memex couldn’t create the token", http.StatusBadGateway)
	}
	live, err := h.cfg.DB.CountLiveAgentTokens(ctx, userID, now, AgentTokenLimits.MaxLive+1)
	if err != nil {
		failed(err)
		return
	}
	if live >= AgentTokenLimits.MaxLive {
		tokenFail(w, fmt.Sprintf("You already have %d live agent tokens; revoke some first", live), http.StatusConflict)
		return
	}
	token := randomToken(agent.AgentTokenPrefix)
	var expires *time.Time
	if in.expiresInDays != nil {
		t := now.Add(time.Duration(*in.expiresInDays) * 24 * time.Hour).Truncate(time.Millisecond)
		expires = &t
	}
	row, err := h.cfg.DB.InsertAgentToken(ctx, userID, in.name, in.scope, sha256Hex(token), expires)
	if err != nil {
		failed(err)
		return
	}
	// The audit log notes the creation (no secrets); its failure is ignored.
	var days any
	if in.expiresInDays != nil {
		days = *in.expiresInDays
	}
	args := jscompat.MustStringify(jscompat.Object{{K: "scope", V: in.scope}, {K: "expires_in_days", V: days}})
	if err := h.cfg.DB.AuditAgentTokenCreate(ctx, userID, row, json.RawMessage(args)); err != nil {
		h.cfg.Logger.Warn("agent token audit failed", slog.String("err", err.Error()))
	}
	tokenReply(w, http.StatusCreated, okBody{Success: true, Data: jscompat.Object{{K: "token", V: token}, {K: "agent_token", V: row}}})
}

// ── POST /deck-shares ────────────────────────────────────────────────────

type createDeckShare struct {
	deckID        string
	label         *string
	expiresInDays *int
}

// parseCreateDeckShare is deckShares.ts parseCreateDeckShare.
func parseCreateDeckShare(body any) (createDeckShare, string) {
	b, isObj := body.(jscompat.Object)
	if !isObj {
		return createDeckShare{}, "Body must be a JSON object"
	}
	for _, kv := range b {
		if !deckShareKeys[kv.K] {
			return createDeckShare{}, "Unexpected field: " + jscompat.Slice(kv.K, 40)
		}
	}
	deckID, _ := b.Get("deckId")
	id, isStr := deckID.(string)
	if !isStr || !auth.IsUUID(id) {
		return createDeckShare{}, "deckId must be a deck’s id (a UUID)"
	}
	out := createDeckShare{deckID: id}
	if v, has := b.Get("label"); has && v != nil {
		s, isStr := v.(string)
		if !isStr {
			return createDeckShare{}, "label must be text or null"
		}
		tidy := jscompat.Trim(jscompat.CollapseSpace(s))
		// Code points, as Postgres's char_length counts them.
		if utf8.RuneCountInString(tidy) > DeckShareLimits.LabelMax {
			return createDeckShare{}, fmt.Sprintf("label must be at most %d characters", DeckShareLimits.LabelMax)
		}
		if tidy != "" {
			out.label = &tidy
		}
	}
	days := 30
	out.expiresInDays = &days
	if v, has := b.Get("expiresInDays"); has {
		if v == nil {
			out.expiresInDays = nil
		} else {
			d, isNum := jsNumber(v)
			valid := false
			for _, e := range deckExpiries {
				valid = valid || (isNum && d == e)
			}
			if !valid {
				return createDeckShare{}, "expiresInDays must be 7, 30, 90 or null (never expires)"
			}
			n := int(d)
			out.expiresInDays = &n
		}
	}
	return out, ""
}

func (h *Handler) deckShares(w http.ResponseWriter, r *http.Request) {
	userID := h.tokenRouteStart(w, r, "Sign in to memex to share a deck", "deck-shares:")
	if userID == "" {
		return
	}
	body, good := tokenRouteBody(w, r)
	if !good {
		return
	}
	in, msg := parseCreateDeckShare(body)
	if msg != "" {
		tokenFail(w, msg, http.StatusBadRequest)
		return
	}
	ctx := r.Context()
	now := h.cfg.Now()
	failed := func(err error) {
		// Database errors name the table, never a token or hash.
		h.cfg.Logger.Error("deck share create failed", slog.String("err", err.Error()))
		tokenFail(w, "memex couldn’t make the share link", http.StatusBadGateway)
	}
	// Under the user's id, another user's deck is simply not found.
	found, err := h.cfg.DB.DeckExists(ctx, userID, strings.ToLower(in.deckID))
	if err != nil {
		failed(err)
		return
	}
	if !found {
		tokenFail(w, "Deck not found", http.StatusNotFound)
		return
	}
	live, err := h.cfg.DB.LiveDeckShareDecks(ctx, userID, now, DeckShareLimits.PerUser+1)
	if err != nil {
		failed(err)
		return
	}
	if len(live) >= DeckShareLimits.PerUser {
		tokenFail(w, fmt.Sprintf("You already have %d live share links; revoke some first", DeckShareLimits.PerUser), http.StatusConflict)
		return
	}
	onDeck := 0
	for _, d := range live {
		if strings.EqualFold(d, in.deckID) {
			onDeck++
		}
	}
	if onDeck >= DeckShareLimits.PerDeck {
		tokenFail(w, fmt.Sprintf("This deck already has %d live share links; revoke one first", DeckShareLimits.PerDeck), http.StatusConflict)
		return
	}
	token := randomToken("mxd_")
	var expires *time.Time
	if in.expiresInDays != nil {
		t := now.Add(time.Duration(*in.expiresInDays) * 24 * time.Hour).Truncate(time.Millisecond)
		expires = &t
	}
	row, err := h.cfg.DB.InsertDeckShare(ctx, userID, in.deckID, sha256Hex(token), in.label, expires)
	if err != nil {
		failed(err)
		return
	}
	tokenReply(w, http.StatusCreated, okBody{Success: true, Data: jscompat.Object{{K: "token", V: token}, {K: "share", V: row}}})
}
