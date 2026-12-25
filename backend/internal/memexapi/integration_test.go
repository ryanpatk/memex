package memexapi_test

// Integration tests for memex-api's routes on Postgres: mx_ token auth,
// every capture route, the small routes, agent tokens, deck shares, MCP end
// to end, cross-user isolation, the hand-off of page reads, and the RLS
// backstop under auth.UserTx. They need MEMEX_TEST_DATABASE_URL (a local
// admin URL; internal/testdb). All data is synthetic ([test] …).

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/fixtures"
	httpapi "github.com/ryanpatk/memex/backend/internal/http"
	"github.com/ryanpatk/memex/backend/internal/mcp"
	"github.com/ryanpatk/memex/backend/internal/memexapi"
	"github.com/ryanpatk/memex/backend/internal/pgstore"
	"github.com/ryanpatk/memex/backend/internal/ratelimit"
	"github.com/ryanpatk/memex/backend/internal/testdb"
)

const (
	spaceA1 = "a4000000-0000-4000-8000-000000000001"
	spaceB1 = "b4000000-0000-4000-8000-000000000001"
	tagA1   = "a3000000-0000-4000-8000-000000000001"
	tagB1   = "b3000000-0000-4000-8000-000000000001"
	linkA1  = "a1000000-0000-4000-8000-000000000001"
	linkB1  = "b1000000-0000-4000-8000-000000000001"
	noteA1  = "a6000000-0000-4000-8000-000000000001"
	deckA1  = "ae000000-0000-4000-8000-000000000001"
	deckB1  = "be000000-0000-4000-8000-000000000001"
	projA1  = "a2000000-0000-4000-8000-000000000001"

	// Session stand-ins (JWT-shaped, accepted by the stub verifier).
	sessionA = "test.session.a"
	sessionB = "test.session.b"
)

// Invented token secrets for this test only.
var (
	mxA     = "mx_" + strings.Repeat("A", 32)
	mxB     = "mx_" + strings.Repeat("B", 32)
	mxaRW   = "mxa_" + strings.Repeat("w", 43)
	mxaRead = "mxa_" + strings.Repeat("r", 43)
	mxaB    = "mxa_" + strings.Repeat("b", 43)
)

func hash(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

type stubVerifier map[string]string

func (v stubVerifier) Verify(_ context.Context, token string) (auth.Identity, error) {
	if id, found := v[token]; found {
		return auth.Identity{UserID: id, Method: "test-token"}, nil
	}
	return auth.Identity{}, auth.ErrUnauthorized
}

type recEnqueuer struct {
	mu   sync.Mutex
	jobs []string // userID + " " + link id
}

func (e *recEnqueuer) EnqueueEnrich(_ context.Context, userID string, job capture.EnrichJob) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.jobs = append(e.jobs, userID+" "+job.LinkID)
}

func (e *recEnqueuer) list() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return append([]string(nil), e.jobs...)
}

type env struct {
	db  *testdb.DB
	pg  *pgstore.DB
	h   *memexapi.Handler
	mcp *mcp.Handler
	enq *recEnqueuer
}

func setup(t *testing.T, tweak func(*memexapi.Config)) *env {
	t.Helper()
	if tweak == nil {
		return setupDB(t, nil)
	}
	return setupDB(t, func(_ *testdb.DB, c *memexapi.Config) { tweak(c) })
}

// setupDB is setup with the test database in hand for the tweak.
func setupDB(t *testing.T, tweak func(*testdb.DB, *memexapi.Config)) *env {
	t.Helper()
	db := testdb.New(t)
	ctx := context.Background()
	if _, err := db.Admin.Exec(ctx, `
INSERT INTO public.api_tokens (id, user_id, name, token_hash) VALUES
  ('c0300000-0000-4000-8000-000000000001', $1, '[test] it A', $3),
  ('c0300000-0000-4000-8000-000000000002', $2, '[test] it B', $4)`,
		fixtures.UserA, fixtures.UserB, hash(mxA), hash(mxB)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Admin.Exec(ctx, `
INSERT INTO public.agent_tokens (id, user_id, client_name, scope, token_hash) VALUES
  ('c0400000-0000-4000-8000-000000000001', $1, '[test] it writer', 'read_write', $3),
  ('c0400000-0000-4000-8000-000000000002', $1, '[test] it reader', 'read', $4),
  ('c0400000-0000-4000-8000-000000000003', $2, '[test] it b', 'read_write', $5)`,
		fixtures.UserA, fixtures.UserB, hash(mxaRW), hash(mxaRead), hash(mxaB)); err != nil {
		t.Fatal(err)
	}
	pg := pgstore.New(db.App, "authenticated", "service_role")
	enq := &recEnqueuer{}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	m := memexapi.NewMCP(memexapi.MCPConfig{DB: pg, Enqueuer: enq, Logger: logger})
	cfg := memexapi.Config{
		DB: pg, Verifier: stubVerifier{sessionA: fixtures.UserA, sessionB: fixtures.UserB},
		Enqueuer: enq, MCP: m, Logger: logger,
	}
	if tweak != nil {
		tweak(db, &cfg)
	}
	return &env{db: db, pg: pg, h: memexapi.New(cfg), mcp: m, enq: enq}
}

type reply struct {
	status int
	header http.Header
	body   []byte
}

func (r reply) json(t *testing.T) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(r.body, &out); err != nil {
		t.Fatalf("%v: %s", err, r.body)
	}
	return out
}

func (r reply) data(t *testing.T) map[string]any {
	t.Helper()
	body := r.json(t)
	d, _ := body["data"].(map[string]any)
	if body["success"] != true || d == nil {
		t.Fatalf("not a success with data object: %d %s", r.status, r.body)
	}
	return d
}

func (e *env) do(t *testing.T, method, path, token, body string) reply {
	t.Helper()
	var rd io.Reader
	if body != "" {
		rd = strings.NewReader(body)
	}
	req := httptest.NewRequest(method, path, rd)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.RemoteAddr = "192.0.2.10:1234"
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, req)
	return reply{rec.Code, rec.Header(), rec.Body.Bytes()}
}

func (e *env) count(t *testing.T, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := e.db.Admin.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func expect(t *testing.T, r reply, status int, contains ...string) {
	t.Helper()
	if r.status != status {
		t.Fatalf("status %d, want %d: %s", r.status, status, r.body)
	}
	for _, c := range contains {
		if !strings.Contains(string(r.body), c) {
			t.Fatalf("body lacks %q: %s", c, r.body)
		}
	}
}

func TestTokenAuth(t *testing.T) {
	e := setup(t, nil)
	expect(t, e.do(t, "GET", "/api/spaces", "", ""), 401, `{"success":false,"error":"Missing or invalid token"}`)
	expect(t, e.do(t, "POST", "/api/share", "", `{"text":"x"}`), 401, `"message":"Not saved: memex didn’t accept the token.`)
	expect(t, e.do(t, "GET", "/api/spaces", "mx_"+strings.Repeat("Z", 32), ""), 401)
	expect(t, e.do(t, "GET", "/api/spaces", mxaRW, ""), 401) // an agent token isn't an access token
	expect(t, e.do(t, "GET", "/api/spaces", sessionA, ""), 401)

	r := e.do(t, "GET", "/api/spaces", mxA, "")
	expect(t, r, 200, "[test] Work", "[test] Home")
	if strings.Contains(string(r.body), "[test] B space") || r.header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("spaces %s %v", r.body, r.header)
	}
	r = e.do(t, "GET", "/api/tags", mxB, "")
	expect(t, r, 200, `"name":"b-only"`)
	if strings.Contains(string(r.body), "reading") {
		t.Fatalf("B sees A's tags: %s", r.body)
	}
	e.h.Wait()
	if e.count(t, `SELECT count(*) FROM public.api_tokens WHERE id = 'c0300000-0000-4000-8000-000000000001' AND last_used_at IS NOT NULL`) != 1 {
		t.Fatal("last_used_at not written")
	}
	expect(t, e.do(t, "GET", "/api/nothing", mxA, ""), 404, `"error":"Not found"`)
	opt := e.do(t, "OPTIONS", "/api/capture", "", "")
	if opt.status != 204 || opt.header.Get("Access-Control-Allow-Methods") != "GET, POST, DELETE, OPTIONS" {
		t.Fatalf("options %d %v", opt.status, opt.header)
	}
}

func TestCaptureRoutes(t *testing.T) {
	e := setup(t, nil)
	ctx := context.Background()
	var topBefore int
	_ = e.db.Admin.QueryRow(ctx, `SELECT coalesce(min(order_index), 1) FROM public.links WHERE project_id = $1`, projA1).Scan(&topBefore)

	r := e.do(t, "POST", "/api/capture", mxA, `{"url":"https://example.test/it/one","title":"[test] one","spaceId":"`+spaceA1+`","tagIds":["`+tagA1+`"],"client":"test-it"}`)
	expect(t, r, 201, `"duplicate":false`, `"captured_by":"api"`)
	d := r.data(t)
	link := d["link"].(map[string]any)
	id := link["id"].(string)
	if att := d["attached"].(map[string]any); att["space"] != spaceA1 {
		t.Fatalf("attached %v", att)
	}
	var user, project string
	var order int
	if err := e.db.Admin.QueryRow(ctx, `SELECT user_id::text, project_id::text, order_index FROM public.links WHERE id = $1`, id).Scan(&user, &project, &order); err != nil {
		t.Fatal(err)
	}
	if user != fixtures.UserA || project != projA1 || order != topBefore-1 {
		t.Fatalf("row %s %s %d (top was %d)", user, project, order, topBefore)
	}
	if e.count(t, `SELECT count(*) FROM public.profile_links WHERE link_id = $1 AND profile_id = $2`, id, spaceA1) != 1 ||
		e.count(t, `SELECT count(*) FROM public.link_tags WHERE link_id = $1 AND tag_id = $2`, id, tagA1) != 1 {
		t.Fatal("space or tag not attached")
	}
	if jobs := e.enq.list(); len(jobs) != 1 || jobs[0] != fixtures.UserA+" "+id {
		t.Fatalf("enrich hand-off %v", jobs)
	}

	// The same page again, spelled differently: the same link.
	r = e.do(t, "POST", "/api/capture", mxA, `{"url":"https://example.test/it/one/?utm_source=x"}`)
	expect(t, r, 200, `"duplicate":true`, id)
	// Its content is still pending, so the duplicate asks for the read again.
	if jobs := e.enq.list(); len(jobs) != 2 || jobs[1] != jobs[0] {
		t.Fatalf("duplicate hand-off %v", jobs)
	}

	// A post by its platform id; the other host is the same post.
	r = e.do(t, "POST", "/api/capture", mxA, `{"url":"https://x.com/testuser/status/1800000000000000001","capturedBy":"extension"}`)
	expect(t, r, 201, `"source":"x"`, `"source_id":"1800000000000000001"`, `"captured_by":"extension"`)
	r = e.do(t, "POST", "/api/capture", mxA, `{"url":"https://twitter.com/testuser/status/1800000000000000001"}`)
	expect(t, r, 200, `"duplicate":true`)

	// B saving the same page gets B's own link.
	r = e.do(t, "POST", "/api/capture", mxB, `{"url":"https://example.test/it/one"}`)
	expect(t, r, 201, `"duplicate":false`)
	if r.data(t)["link"].(map[string]any)["id"] == id {
		t.Fatal("B got A's link")
	}

	// Another user's space or tag is not found, and nothing is filed.
	expect(t, e.do(t, "POST", "/api/capture", mxA, `{"url":"https://example.test/it/two","spaceId":"`+spaceB1+`"}`), 404, `"error":"Space not found"`)
	expect(t, e.do(t, "POST", "/api/capture", mxA, `{"url":"https://example.test/it/two","tagIds":["`+tagB1+`"]}`), 404, `"error":"Tag not found"`)
	if e.count(t, `SELECT count(*) FROM public.profile_links WHERE profile_id = $1 AND link_id NOT IN (SELECT id FROM public.links WHERE user_id = $2)`, spaceB1, fixtures.UserB) != 0 {
		t.Fatal("filed into another user's space")
	}

	expect(t, e.do(t, "POST", "/api/capture", mxA, `{"url":`), 400, `"error":"Invalid JSON body"`)
	expect(t, e.do(t, "POST", "/api/capture", mxA, `{"url":"ftp://example.test"}`), 400, `"error":"A valid http(s) url is required"`)
	expect(t, e.do(t, "POST", "/api/capture", mxA, `{"url":"https://example.test/x","note":"`+strings.Repeat("a", 70*1024)+`"}`), 413, `Request body too large (limit 64 KB)`)

	// Lookup.
	r = e.do(t, "GET", "/api/lookup?url="+"https%3A%2F%2Fexample.test%2Fit%2Fone", mxA, "")
	expect(t, r, 200, `"found":true`, id)
	expect(t, e.do(t, "GET", "/api/lookup?url=https%3A%2F%2Fexample.test%2Fnowhere", mxA, ""), 200, `{"success":true,"data":{"found":false}}`)
	expect(t, e.do(t, "GET", "/api/lookup?url=https%3A%2F%2Fexample.test%2Fit%2Fone", mxB, ""), 200, `"found":true`) // B's own copy
	r = e.do(t, "GET", "/api/lookup?url=https%3A%2F%2Fx.com%2Ftestuser%2Fstatus%2F1800000000000000001", mxB, "")
	expect(t, r, 200, `"found":false`)

	// File in a space.
	r = e.do(t, "POST", "/api/capture", mxA, `{"url":"https://example.test/it/three"}`)
	three := r.data(t)["link"].(map[string]any)["id"].(string)
	expect(t, e.do(t, "POST", "/api/links/"+three+"/spaces", mxA, `{"spaceId":"`+spaceA1+`"}`), 200, `{"success":true,"data":{"linkId":"`+three+`","spaceId":"`+spaceA1+`"}}`)
	expect(t, e.do(t, "POST", "/api/links/"+three+"/spaces", mxA, `{"spaceId":"`+spaceA1+`"}`), 200) // again: still fine
	expect(t, e.do(t, "POST", "/api/links/"+three+"/spaces", mxA, `{"spaceId":"`+spaceB1+`"}`), 404)
	expect(t, e.do(t, "POST", "/api/links/"+linkB1+"/spaces", mxA, `{"spaceId":"`+spaceA1+`"}`), 404)

	// Delete, with a tombstone; another user's link stays.
	expect(t, e.do(t, "DELETE", "/api/links/"+three, mxA, ""), 200, `{"success":true,"data":{"deleted":true}}`)
	if e.count(t, `SELECT count(*) FROM public.link_deletions WHERE link_id = $1 AND user_id = $2`, three, fixtures.UserA) != 1 {
		t.Fatal("no tombstone")
	}
	expect(t, e.do(t, "DELETE", "/api/links/"+three, mxA, ""), 404, `"error":"Link not found"`)
	expect(t, e.do(t, "DELETE", "/api/links/"+linkB1, mxA, ""), 404)
	expect(t, e.do(t, "DELETE", "/api/links/not-an-id", mxA, ""), 400, `"error":"linkId must be a UUID"`)
	if e.count(t, `SELECT count(*) FROM public.links WHERE id = $1`, linkB1) != 1 {
		t.Fatal("A deleted B's link")
	}
}

func TestBatch(t *testing.T) {
	e := setup(t, nil)
	body := `{"items":[{"url":"https://x.com/testuser/status/1800000000000000011","position":0},{"url":"https://example.test/it/batch-b","position":1},{"url":"https://example.test/it/batch-b"}]}`
	r := e.do(t, "POST", "/api/capture/batch", mxA, body)
	expect(t, r, 200, `"inserted":2`)
	r = e.do(t, "POST", "/api/capture/batch", mxA, body)
	expect(t, r, 200, `"inserted":0`)
	if len(e.enq.list()) != 0 {
		t.Fatalf("a batch read pages behind it: %v", e.enq.list())
	}
	if e.count(t, `SELECT count(*) FROM public.links WHERE user_id = $1 AND url LIKE 'https://example.test/it/batch-%'`, fixtures.UserA) != 1 ||
		e.count(t, `SELECT count(*) FROM public.links WHERE user_id = $1 AND captured_by = 'resync'`, fixtures.UserA) != 2 {
		t.Fatal("batch rows")
	}
	expect(t, e.do(t, "POST", "/api/capture/batch", mxA, `{"items":[]}`), 400)
}

func TestShare(t *testing.T) {
	e := setup(t, nil)
	r := e.do(t, "POST", "/api/share", mxA, `{"url":"https://www.example.test/it/shared","client":"Test phone"}`)
	expect(t, r, 201, `"message":"Saved to memex: example.test"`, `"kind":"link"`, `"duplicate":false`)
	r = e.do(t, "POST", "/api/share", mxA, `{"input":"https://www.example.test/it/shared"}`)
	expect(t, r, 200, `"message":"Already in memex: example.test"`, `"duplicate":true`)
	if e.count(t, `SELECT count(*) FROM public.links WHERE user_id = $1 AND url LIKE '%/it/shared' AND captured_by = 'share' AND captured_client = 'Test phone'`, fixtures.UserA) != 1 {
		t.Fatal("shared link row")
	}
	r = e.do(t, "POST", "/api/share", mxA, `{"text":"[test] a thought to keep"}`)
	expect(t, r, 201, `"message":"Saved to your Journal"`, `"kind":"jot"`)
	if e.count(t, `SELECT count(*) FROM public.self_messages WHERE user_id = $1 AND body = '[test] a thought to keep' AND captured_by = 'share' AND captured_client = 'iOS Shortcut' AND profile_id IS NULL`, fixtures.UserA) != 1 {
		t.Fatal("jot row")
	}
	expect(t, e.do(t, "POST", "/api/share", mxA, `{}`), 400, `"message":"Not saved: there was nothing to save. Share a link or some text."`)
	expect(t, e.do(t, "POST", "/api/share", mxA, `nope`), 400, `"message":"Not saved: Invalid JSON body"`)
}

func TestAgentTokens(t *testing.T) {
	e := setup(t, nil)
	expect(t, e.do(t, "POST", "/agent-tokens", "", `{}`), 401, `"error":"Sign in to memex to create agent tokens"`)
	expect(t, e.do(t, "POST", "/agent-tokens", mxA, `{}`), 401)
	expect(t, e.do(t, "GET", "/agent-tokens", sessionA, ``), 405, `"error":"Method not allowed"`)
	expect(t, e.do(t, "POST", "/agent-tokens", sessionA, `{"name":""}`), 400, `name is required (1–80 characters)`)
	expect(t, e.do(t, "POST", "/agent-tokens", sessionA, `{"name":"[test] bot","scope":"admin"}`), 400, `"error":"scope must be read or read_write"`)
	expect(t, e.do(t, "POST", "/agent-tokens", sessionA, `{"name":"[test] bot","expires_in_days":1.5}`), 400, `expires_in_days must be a whole number from 1 to 365`)
	expect(t, e.do(t, "POST", "/agent-tokens", sessionA, `{"name":`), 400, `"error":"Invalid JSON body"`)

	r := e.do(t, "POST", "/agent-tokens", sessionA, `{"name":"[test] it bot","scope":"read_write","expires_in_days":30}`)
	expect(t, r, 201, `"client_name":"[test] it bot"`, `"scope":"read_write"`, `"revoked_at":null`, `"last_used_at":null`)
	if r.header.Get("Cache-Control") != "no-store" {
		t.Fatalf("headers %v", r.header)
	}
	d := r.data(t)
	token := d["token"].(string)
	if !strings.HasPrefix(token, "mxa_") || len(token) != 47 {
		t.Fatalf("token shape %d", len(token))
	}
	if e.count(t, `SELECT count(*) FROM public.agent_tokens WHERE user_id = $1 AND token_hash = $2 AND expires_at > now() + interval '29 days'`, fixtures.UserA, hash(token)) != 1 {
		t.Fatal("token row")
	}
	if e.count(t, `SELECT count(*) FROM public.mcp_audit_log WHERE user_id = $1 AND method = 'agent_tokens/create' AND args_summary = '{"scope":"read_write","expires_in_days":30}'::jsonb`, fixtures.UserA) != 1 {
		t.Fatal("audit row")
	}
	// The new token works on /mcp.
	res := e.call(t, token, "list_spaces", `{}`)
	if !strings.Contains(res, "[test] Work") {
		t.Fatalf("list_spaces %s", res)
	}

	// The live cap.
	if _, err := e.db.Admin.Exec(context.Background(), `
INSERT INTO public.agent_tokens (user_id, client_name, scope, token_hash)
SELECT $1, '[test] filler ' || g, 'read', md5(g::text) || md5((g + 1000)::text) FROM generate_series(1, 25) g`, fixtures.UserA); err != nil {
		t.Fatal(err)
	}
	expect(t, e.do(t, "POST", "/agent-tokens", sessionA, `{"name":"[test] one too many"}`), 409, `live agent tokens; revoke some first`)
}

func TestDeckShares(t *testing.T) {
	e := setup(t, nil)
	expect(t, e.do(t, "POST", "/deck-shares", "", `{}`), 401, `"error":"Sign in to memex to share a deck"`)
	expect(t, e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deckA1+`","extra":1}`), 400, `"error":"Unexpected field: extra"`)
	expect(t, e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"nope"}`), 400, `deckId must be a deck’s id (a UUID)`)
	expect(t, e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deckA1+`","expiresInDays":8}`), 400, `expiresInDays must be 7, 30, 90 or null (never expires)`)
	expect(t, e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deckB1+`"}`), 404, `"error":"Deck not found"`)

	r := e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deckA1+`","label":"  [test]   my   label "}`)
	expect(t, r, 201, `"label":"[test] my label"`, `"deck_id":"`+deckA1+`"`, `"last_viewed_at":null`)
	token := r.data(t)["token"].(string)
	if !strings.HasPrefix(token, "mxd_") || len(token) != 47 ||
		e.count(t, `SELECT count(*) FROM public.deck_shares WHERE token_hash = $1 AND expires_at > now() + interval '29 days' AND expires_at < now() + interval '31 days'`, hash(token)) != 1 {
		t.Fatal("share row")
	}
	r = e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deckA1+`","expiresInDays":null}`)
	expect(t, r, 201, `"expires_at":null`)
	// deckA1 had one live share in the fixtures: now 3; two more reach 5.
	for i := 0; i < 2; i++ {
		expect(t, e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deckA1+`","expiresInDays":7}`), 201)
	}
	expect(t, e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deckA1+`"}`), 409, `This deck already has 5 live share links; revoke one first`)
}

// call runs one MCP tool and returns its text result (or the error).
func (e *env) call(t *testing.T, token, tool, args string) string {
	t.Helper()
	body := fmt.Sprintf(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":%q,"arguments":%s}}`, tool, args)
	r := e.do(t, "POST", "/mcp", token, body)
	if r.status != 200 {
		t.Fatalf("mcp %s: %d %s", tool, r.status, r.body)
	}
	sc := bufio.NewScanner(strings.NewReader(string(r.body)))
	sc.Buffer(make([]byte, 1<<20), 1<<22)
	for sc.Scan() {
		line, found := strings.CutPrefix(sc.Text(), "data: ")
		if !found {
			continue
		}
		var msg struct {
			Result *struct {
				Content []struct{ Text string } `json:"content"`
				IsError bool                    `json:"isError"`
			} `json:"result"`
			Error *struct{ Message string } `json:"error"`
		}
		if err := json.Unmarshal([]byte(line), &msg); err != nil {
			t.Fatal(err)
		}
		if msg.Error != nil {
			return "ERROR " + msg.Error.Message
		}
		if msg.Result != nil && len(msg.Result.Content) > 0 {
			if msg.Result.IsError {
				return "ERROR " + msg.Result.Content[0].Text
			}
			return msg.Result.Content[0].Text
		}
	}
	t.Fatalf("no result: %s", r.body)
	return ""
}

func field(t *testing.T, text, key string) any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(text), &m); err != nil {
		t.Fatalf("%v: %s", err, text)
	}
	return m[key]
}

func TestMCPEndToEnd(t *testing.T) {
	e := setup(t, nil)

	// Reads, scoped to the token's user.
	spaces := e.call(t, mxaRead, "list_spaces", `{}`)
	if !strings.Contains(spaces, "[test] Work") || strings.Contains(spaces, "[test] B space") {
		t.Fatalf("list_spaces %s", spaces)
	}
	if got := e.call(t, mxaRead, "get_item", `{"type":"note","id":"`+noteA1+`"}`); strings.HasPrefix(got, "ERROR") {
		t.Fatalf("get_item own %s", got)
	}
	if got := e.call(t, mxaB, "get_item", `{"type":"note","id":"`+noteA1+`"}`); !strings.HasPrefix(got, "ERROR") {
		t.Fatalf("B read A's note: %s", got)
	}
	if got := e.call(t, mxaRead, "add_jot", `{"text":"[test] nope"}`); !strings.Contains(got, "not found") {
		t.Fatalf("read token wrote: %s", got)
	}

	// Writes.
	jot := e.call(t, mxaRW, "add_jot", `{"text":"[test] it jot zebra"}`)
	jotID, _ := field(t, jot, "id").(string)
	if jotID == "" {
		t.Fatalf("add_jot %s", jot)
	}
	if e.count(t, `SELECT count(*) FROM public.self_messages WHERE id = $1 AND user_id = $2 AND captured_by = 'agent' AND captured_client = '[test] it writer'`, jotID, fixtures.UserA) != 1 {
		t.Fatal("jot row")
	}
	search := e.call(t, mxaRW, "search", `{"query":"zebra"}`)
	if !strings.Contains(search, jotID) {
		t.Fatalf("search %s", search)
	}
	if got := e.call(t, mxaB, "search", `{"query":"zebra"}`); strings.Contains(got, jotID) {
		t.Fatalf("B found A's jot: %s", got)
	}

	note := e.call(t, mxaRW, "create_note", `{"title":"[test] it note","body":"first"}`)
	noteID, _ := field(t, note, "id").(string)
	if got := e.call(t, mxaRW, "append_to_note", `{"note_id":"`+noteID+`","text":"second"}`); field(t, got, "mode") != "appended" {
		t.Fatalf("append own %s", got)
	}
	var body string
	_ = e.db.Admin.QueryRow(context.Background(), `SELECT body FROM public.notes WHERE id = $1`, noteID).Scan(&body)
	if !strings.Contains(body, "first") || !strings.Contains(body, "second") {
		t.Fatalf("note body %q", body)
	}
	got := e.call(t, mxaRW, "append_to_note", `{"note_id":"`+noteA1+`","text":"[test] suggestion"}`)
	if field(t, got, "mode") != "proposed" {
		t.Fatalf("append to the user's note %s", got)
	}
	if e.count(t, `SELECT count(*) FROM public.inbox_proposals WHERE user_id = $1 AND item_id = $2 AND kind = 'append' AND token_id = 'c0400000-0000-4000-8000-000000000001'`, fixtures.UserA, noteA1) != 1 {
		t.Fatal("proposal row")
	}
	if got := e.call(t, mxaRW, "propose_change", `{"type":"link","id":"`+linkA1+`","action":"file","space_id":"a4000000-0000-4000-8000-000000000002"}`); field(t, got, "status") != "pending" {
		t.Fatalf("propose_change %s", got)
	}

	task := e.call(t, mxaRW, "create_task", `{"text":"[test] it task","due_date":"2026-12-31"}`)
	taskID, _ := field(t, task, "id").(string)
	if e.count(t, `SELECT count(*) FROM public.tasks WHERE id = $1 AND due_date = '2026-12-31' AND user_id = $2`, taskID, fixtures.UserA) != 1 {
		t.Fatalf("task row %s", task)
	}

	// save_link: capture with dedupe, filing, idempotency.
	args := `{"url":"https://example.test/it/agent","title":"[test] agent link","space_id":"` + spaceA1 + `","idempotency_key":"it-key-1"}`
	first := e.call(t, mxaRW, "save_link", args)
	linkID, _ := field(t, first, "id").(string)
	if linkID == "" || field(t, first, "filed") != "filed" {
		t.Fatalf("save_link %s", first)
	}
	if again := e.call(t, mxaRW, "save_link", args); field(t, again, "id") != linkID {
		t.Fatalf("idempotent save_link %s", again)
	}
	if e.count(t, `SELECT count(*) FROM public.links WHERE user_id = $1 AND url = 'https://example.test/it/agent' AND captured_by = 'agent' AND captured_client = '[test] it writer'`, fixtures.UserA) != 1 ||
		e.count(t, `SELECT count(*) FROM public.profile_links WHERE link_id = $1 AND profile_id = $2`, linkID, spaceA1) != 1 ||
		e.count(t, `SELECT count(*) FROM public.agent_write_keys WHERE user_id = $1 AND idempotency_key = 'it-key-1' AND result IS NOT NULL`, fixtures.UserA) != 1 {
		t.Fatal("save_link rows")
	}
	if jobs := e.enq.list(); len(jobs) != 1 || jobs[0] != fixtures.UserA+" "+linkID {
		t.Fatalf("save_link hand-off %v", jobs)
	}
	if got := e.call(t, mxaRW, "timeline_stats", `{"from":"2026-01-01","to":"2026-12-31"}`); strings.HasPrefix(got, "ERROR") {
		t.Fatalf("timeline_stats %s", got)
	}

	// Bookkeeping, after the background writes.
	e.mcp.Wait()
	if e.count(t, `SELECT count(*) FROM public.mcp_audit_log WHERE token_id = 'c0400000-0000-4000-8000-000000000001' AND tool = 'save_link'`) != 2 ||
		e.count(t, `SELECT count(*) FROM public.agent_tokens WHERE id = 'c0400000-0000-4000-8000-000000000001' AND last_used_at IS NOT NULL`) != 1 {
		t.Fatal("audit or touch")
	}
	if e.count(t, `SELECT count(*) FROM public.mcp_audit_log WHERE token_id IN ('c0400000-0000-4000-8000-000000000001', 'c0400000-0000-4000-8000-000000000002') AND user_id <> $1`, fixtures.UserA) != 0 ||
		e.count(t, `SELECT count(*) FROM public.mcp_audit_log WHERE token_id = 'c0400000-0000-4000-8000-000000000003' AND user_id = $1`, fixtures.UserB) == 0 {
		t.Fatal("audit rows under the wrong user")
	}
}

// The UserTx paths run as `authenticated` under RLS; the ServiceTx ones are
// needed exactly where no policy lets a user act.
func TestRLSBackstop(t *testing.T) {
	e := setup(t, nil)
	ctx := context.Background()
	err := e.pg.User.Read(ctx, fixtures.UserA, func(tx pgx.Tx) error {
		var n int
		// No user predicate on purpose: RLS alone hides B's rows.
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM public.links WHERE user_id = $1`, fixtures.UserB).Scan(&n); err != nil {
			return err
		}
		if n != 0 {
			return fmt.Errorf("A sees %d of B's links", n)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	err = e.pg.User.Write(ctx, fixtures.UserA, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO public.mcp_audit_log (user_id, method, status) VALUES ($1, 'x', 'ok')`, fixtures.UserA)
		return err
	})
	if err == nil {
		t.Fatal("a user could write the audit log directly")
	}
	if got, err := e.pg.Capture(fixtures.UserA).GetLink(ctx, linkB1); err != nil || got != nil {
		t.Fatalf("A read B's link: %v %v", got, err)
	}
	// A hash lookup works before the user is known, and finds nothing for a stranger.
	if tok, err := e.pg.LookupAPIToken(ctx, hash(mxA)); err != nil || tok == nil || tok.UserID != fixtures.UserA {
		t.Fatalf("lookup %v %v", tok, err)
	}
	if tok, err := e.pg.LookupAPIToken(ctx, hash("mx_unknown")); err != nil || tok != nil {
		t.Fatalf("lookup unknown %v %v", tok, err)
	}
	// ServiceTx still carries the user: touching B's token as A changes nothing.
	if err := e.pg.TouchAPIToken(ctx, "c0300000-0000-4000-8000-000000000002", fixtures.UserA); err != nil {
		t.Fatal(err)
	}
	if e.count(t, `SELECT count(*) FROM public.api_tokens WHERE id = 'c0300000-0000-4000-8000-000000000002' AND last_used_at IS NOT NULL`) != 0 {
		t.Fatal("touched another user's token")
	}
}

func TestIPBrake(t *testing.T) {
	e := setup(t, func(c *memexapi.Config) { c.IPLimiter = ratelimit.PerMinute(1) })
	expect(t, e.do(t, "GET", "/api/spaces", mxA, ""), 200)
	r := e.do(t, "GET", "/api/spaces", mxA, "")
	expect(t, r, 429, `{"success":false,"error":"Too many requests from this address, slow down"}`)
	if r.header.Get("Retry-After") != "60" {
		t.Fatalf("headers %v", r.header)
	}
	expect(t, e.do(t, "POST", "/mcp", mxaRW, `{}`), 429, `"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"Too many requests from this address; slow down"}`)
	r = e.do(t, "GET", "/share/decks/whatever", "", "")
	expect(t, r, 429, `{"success":false,"error":"Too many requests, slow down"}`)
	if r.header.Get("X-Robots-Tag") != "noindex, nofollow" {
		t.Fatalf("share headers %v", r.header)
	}
	expect(t, e.do(t, "OPTIONS", "/api/spaces", "", ""), 204) // never braked
}

func TestTokenLimit(t *testing.T) {
	e := setup(t, func(c *memexapi.Config) { c.TokenLimiter = ratelimit.PerMinute(1) })
	expect(t, e.do(t, "GET", "/api/tags", mxA, ""), 200)
	expect(t, e.do(t, "GET", "/api/tags", mxA, ""), 429, `"error":"Too many requests, slow down"`)
	expect(t, e.do(t, "GET", "/api/tags", mxB, ""), 200) // per token
}

// Mounted in memexd: memex-api's routes keep their wide-open CORS, /v1
// keeps its allowlist.
func TestMountedBesideV1(t *testing.T) {
	e := setup(t, nil)
	srv := &httpapi.Server{
		DB:          auth.UserTx{Pool: e.db.App, Role: "authenticated"},
		Verifier:    stubVerifier{sessionA: fixtures.UserA},
		CORSOrigins: []string{"https://app.example.test"},
		Logger:      slog.New(slog.NewTextHandler(io.Discard, nil)),
		API:         e.h,
	}
	h := srv.Handler()
	get := func(path, token, origin string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	if rec := get("/api/spaces", mxA, "https://elsewhere.example.test"); rec.Code != 200 || rec.Header().Get("Access-Control-Allow-Origin") != "*" || rec.Header().Get("X-Request-ID") == "" {
		t.Fatalf("api %d %v", rec.Code, rec.Header())
	}
	if rec := get("/v1/spaces", sessionA, "https://elsewhere.example.test"); rec.Code != 200 || rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("v1 %d %v", rec.Code, rec.Header())
	}
	if rec := get("/share/decks/whatever", "", ""); rec.Code != 404 || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("share %d %v", rec.Code, rec.Header())
	}
}
