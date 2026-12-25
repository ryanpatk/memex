package mcp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// The golden exchanges recorded from the TypeScript server
// (api/src/mcp/goTools.test.ts) replayed against the Go handler over stores
// that behave like that test's fake PostgREST: tokens only, no user data,
// inserts numbered per exchange.

type goldenCase struct {
	Name    string `json:"name"`
	Limited bool   `json:"limited"`
	Request struct {
		Method  string            `json:"method"`
		Headers map[string]string `json:"headers"`
		Body    *string           `json:"body"`
	} `json:"request"`
	Response struct {
		Status  int         `json:"status"`
		Headers [][2]string `json:"headers"`
		Body    string      `json:"body"`
	} `json:"response"`
	Audit   []map[string]any `json:"audit"`
	Touches []map[string]any `json:"touches"`
}

type golden struct {
	Now    string                    `json:"now"`
	UserID string                    `json:"user_id"`
	Tokens map[string]map[string]any `json:"tokens"`
	Fence  []struct {
		Input  json.RawMessage `json:"input"`
		Output json.RawMessage `json:"output"`
	} `json:"fence"`
	Cases []goldenCase `json:"cases"`
}

func loadGolden(t *testing.T) golden {
	t.Helper()
	var g golden
	if err := json.Unmarshal(goldenJSON, &g); err != nil {
		t.Fatal(err)
	}
	return g
}

// effects is what one exchange did to the fake database.
type effects struct {
	mu      sync.Mutex
	audit   []map[string]any
	touches []map[string]any
}

func (e *effects) add(list *[]map[string]any, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		panic(err)
	}
	e.mu.Lock()
	*list = append(*list, m)
	e.mu.Unlock()
}

type fakeDB struct {
	userID   string
	byHash   map[string]agent.TokenRow
	fail     bool
	eff      *effects
	inserted int
}

func (f *fakeDB) LookupAgentToken(_ context.Context, h string) (*agent.TokenRow, error) {
	if f.fail {
		return nil, errors.New("backend down")
	}
	if row, ok := f.byHash[h]; ok {
		return &row, nil
	}
	return nil, nil
}

func (f *fakeDB) TouchAgentToken(_ context.Context, id, _ string, at time.Time) error {
	f.eff.add(&f.eff.touches, map[string]any{"table": "agent_tokens", "id": "eq." + id, "body": map[string]any{"last_used_at": jscompat.ISO(at)}})
	return nil
}

func (f *fakeDB) WriteAudit(_ context.Context, userID string, rows []AuditRow) error {
	for _, r := range rows {
		b, err := json.Marshal(r)
		if err != nil {
			return err
		}
		var m map[string]any
		if err := json.Unmarshal(b, &m); err != nil {
			return err
		}
		m["user_id"] = userID
		f.eff.add(&f.eff.audit, m)
	}
	return nil
}

func (f *fakeDB) created() agent.CreatedRow {
	f.inserted++
	return agent.CreatedRow{ID: fmt.Sprintf("99999999-9999-4999-8999-%012d", f.inserted), CreatedAt: "2026-11-01T12:00:00.000000+00:00"}
}

// The write store: nothing of the user's exists; inserts get the fake's ids.
func (f *fakeDB) GetSpace(context.Context, string) (*agent.SpaceRef, error) { return nil, nil }
func (f *fakeDB) GetEditable(context.Context, string, string) (*agent.EditableItem, error) {
	return nil, nil
}
func (f *fakeDB) InsertJot(context.Context, agent.NewJot) (agent.CreatedRow, error) {
	return f.created(), nil
}
func (f *fakeDB) InsertNote(context.Context, agent.NewNote) (agent.CreatedRow, error) {
	return f.created(), nil
}
func (f *fakeDB) InsertTask(context.Context, agent.NewTask) (agent.CreatedRow, error) {
	return f.created(), nil
}
func (f *fakeDB) FileItem(context.Context, string, string, string) error { return nil }
func (f *fakeDB) SetNoteBody(context.Context, string, string, string) (bool, error) {
	return false, nil
}
func (f *fakeDB) InsertProposal(context.Context, agent.NewProposal) (agent.CreatedRow, error) {
	return f.created(), nil
}
func (f *fakeDB) CountPendingProposals(context.Context, string) (int, error) { return 0, nil }
func (f *fakeDB) FindPendingProposal(context.Context, agent.PendingProposalMatch) (*agent.CreatedRow, error) {
	return nil, nil
}
func (f *fakeDB) ClaimKey(context.Context, agent.WriteKeyClaim) (agent.KeyClaim, error) {
	f.created()
	return agent.KeyClaim{Claimed: true}, nil
}
func (f *fakeDB) CompleteKey(_ context.Context, _, _ string, result json.RawMessage) error {
	var v any
	if err := json.Unmarshal(result, &v); err != nil {
		return err
	}
	f.eff.add(&f.eff.touches, map[string]any{"table": "agent_write_keys", "id": nil, "body": map[string]any{"result": v}})
	return nil
}
func (f *fakeDB) ReleaseKey(context.Context, string, string) error { return nil }

type denyAll struct{}

func (denyAll) Allow(string) bool { return false }

type switchLimiter struct{ deny *bool }

func (s switchLimiter) Allow(string) bool { return !*s.deny }

func tokenTable(t *testing.T, g golden) map[string]agent.TokenRow {
	t.Helper()
	out := map[string]agent.TokenRow{}
	for _, tok := range g.Tokens {
		var row agent.TokenRow
		b, _ := json.Marshal(tok)
		if err := json.Unmarshal(b, &row); err != nil {
			t.Fatal(err)
		}
		row.UserID = g.UserID
		sum := sha256.Sum256([]byte(tok["secret"].(string)))
		out[hex.EncodeToString(sum[:])] = row
	}
	return out
}

func replay(t *testing.T, h http.Handler, c goldenCase) *httptest.ResponseRecorder {
	t.Helper()
	var body io.Reader = http.NoBody
	if c.Request.Body != nil {
		body = strings.NewReader(*c.Request.Body)
	}
	req := httptest.NewRequest(c.Request.Method, "/mcp", body)
	for k, v := range c.Request.Headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func headerList(h http.Header) [][2]string {
	var out [][2]string
	for k, vs := range h {
		for _, v := range vs {
			out = append(out, [2]string{strings.ToLower(k), v})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i][0] < out[j][0] })
	return out
}

func normalize(v any) any {
	b, _ := json.Marshal(v)
	var out any
	_ = json.Unmarshal(b, &out)
	return out
}

func TestGoldenExchanges(t *testing.T) {
	g := loadGolden(t)
	now, err := time.Parse(time.RFC3339, g.Now)
	if err != nil {
		t.Fatal(err)
	}
	db := &fakeDB{userID: g.UserID, byHash: tokenTable(t, g)}
	deny := false
	h := NewHandler(Config{
		Tokens: db, Touch: db, Audit: db, Limiter: switchLimiter{&deny},
		Services: func(context.Context, Principal) (Services, error) {
			return Services{Read: &agent.MemoryStore{}, Write: db}, nil
		},
		Now:    func() time.Time { return now },
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
	})
	for _, c := range g.Cases {
		t.Run(c.Name, func(t *testing.T) {
			db.eff = &effects{audit: []map[string]any{}, touches: []map[string]any{}}
			db.inserted = 0
			deny = c.Limited
			rec := replay(t, h, c)
			if rec.Code != c.Response.Status {
				t.Errorf("status %d, want %d", rec.Code, c.Response.Status)
			}
			if got := headerList(rec.Header()); !reflect.DeepEqual(got, c.Response.Headers) && !(len(got) == 0 && len(c.Response.Headers) == 0) {
				t.Errorf("headers\n got %v\nwant %v", got, c.Response.Headers)
			}
			if got := rec.Body.String(); got != c.Response.Body {
				t.Errorf("body\n got %s\nwant %s", got, c.Response.Body)
			}
			if got, want := normalize(db.eff.audit), normalize(c.Audit); !reflect.DeepEqual(got, want) {
				t.Errorf("audit\n got %v\nwant %v", got, want)
			}
			if got, want := normalize(db.eff.touches), normalize(c.Touches); !reflect.DeepEqual(got, want) {
				t.Errorf("touches\n got %v\nwant %v", got, want)
			}
		})
	}
}

func TestFenceVectors(t *testing.T) {
	g := loadGolden(t)
	if len(g.Fence) == 0 {
		t.Fatal("no fence vectors")
	}
	for i, f := range g.Fence {
		in, err := jscompat.Parse(f.Input)
		if err != nil {
			t.Fatal(err)
		}
		got := jscompat.MustStringify(FenceFetched(in))
		want, _ := jscompat.Parse(f.Output)
		if got != jscompat.MustStringify(want) {
			t.Errorf("fence %d\n got %s\nwant %s", i, got, jscompat.MustStringify(want))
		}
	}
}

func TestToolsAndInstructions(t *testing.T) {
	names := []string{}
	for _, tl := range Tools() {
		names = append(names, tl.Name)
	}
	want := "search get_item get_journal list_spaces space_overview timeline_stats get_images add_jot save_link create_note create_task append_to_note propose_change"
	if got := strings.Join(names, " "); got != want {
		t.Fatalf("tools %q, want %q", got, want)
	}
	if len(listedTools(agent.ScopeRead)) != 7 || len(listedTools(agent.ScopeReadWrite)) != 13 {
		t.Fatal("scope filtering")
	}
	if Instructions(agent.ScopeRead) == Instructions(agent.ScopeReadWrite) {
		t.Fatal("instructions should differ by scope")
	}
}

// ── paths the golden file doesn't reach ────────────────────────────────────

func newTestHandler(db *fakeDB, cfg func(*Config)) *Handler {
	c := Config{
		Tokens: db, Touch: db, Audit: db,
		Services: func(context.Context, Principal) (Services, error) {
			return Services{Read: &agent.MemoryStore{}, Write: db}, nil
		},
		Now:    func() time.Time { return time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC) },
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	if cfg != nil {
		cfg(&c)
	}
	return NewHandler(c)
}

func post(h http.Handler, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "/mcp", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestAuthBackendDown(t *testing.T) {
	g := loadGolden(t)
	db := &fakeDB{byHash: tokenTable(t, g), fail: true, eff: &effects{}}
	rec := post(newTestHandler(db, nil), g.Tokens["rw"]["secret"].(string), `{"jsonrpc":"2.0","id":1,"method":"ping"}`)
	if rec.Code != 503 || rec.Header().Get("Retry-After") != "5" || !strings.Contains(rec.Body.String(), `"code":-32603,"message":"Auth backend unavailable"`) {
		t.Fatalf("got %d %v %s", rec.Code, rec.Header(), rec.Body)
	}
}

type failingRead struct{ *agent.MemoryStore }

func (failingRead) ListSpaces(context.Context) ([]agent.SpaceRecord, error) {
	return nil, errors.New("connection reset")
}

func TestInternalErrorIsHidden(t *testing.T) {
	g := loadGolden(t)
	db := &fakeDB{byHash: tokenTable(t, g), eff: &effects{}}
	h := newTestHandler(db, func(c *Config) {
		c.Services = func(context.Context, Principal) (Services, error) {
			return Services{Read: failingRead{&agent.MemoryStore{}}, Write: db}, nil
		}
	})
	rec := post(h, g.Tokens["rw"]["secret"].(string), `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_spaces","arguments":{}}}`)
	if !strings.Contains(rec.Body.String(), `memex couldn’t complete that request. Try again shortly.`) || strings.Contains(rec.Body.String(), "connection reset") {
		t.Fatalf("body %s", rec.Body)
	}
	if len(db.eff.audit) != 1 || db.eff.audit[0]["error"] != "internal error" || db.eff.audit[0]["status"] != "error" {
		t.Fatalf("audit %v", db.eff.audit)
	}
}

func TestBackgroundAudit(t *testing.T) {
	g := loadGolden(t)
	db := &fakeDB{byHash: tokenTable(t, g), eff: &effects{}}
	h := newTestHandler(db, func(c *Config) { c.Background = true })
	post(h, g.Tokens["rw"]["secret"].(string), `{"jsonrpc":"2.0","id":1,"method":"ping"}`)
	h.Wait()
	if len(db.eff.audit) != 1 || len(db.eff.touches) != 1 {
		t.Fatalf("audit %v touches %v", db.eff.audit, db.eff.touches)
	}
}

func TestNoLimiterLetsThrough(t *testing.T) {
	g := loadGolden(t)
	db := &fakeDB{byHash: tokenTable(t, g), eff: &effects{}}
	if rec := post(newTestHandler(db, nil), g.Tokens["limited"]["secret"].(string), `{"jsonrpc":"2.0","id":1,"method":"ping"}`); rec.Code != 200 {
		t.Fatalf("status %d", rec.Code)
	}
	if rec := post(newTestHandler(db, func(c *Config) { c.Limiter = denyAll{} }), g.Tokens["limited"]["secret"].(string), `{"jsonrpc":"2.0","id":1,"method":"ping"}`); rec.Code != 429 {
		t.Fatalf("status %d", rec.Code)
	}
}

func TestBodyLimitWithoutContentLength(t *testing.T) {
	g := loadGolden(t)
	db := &fakeDB{byHash: tokenTable(t, g), eff: &effects{}}
	req := httptest.NewRequest("POST", "/mcp", io.MultiReader(strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"ping","params":{"pad":"`), strings.NewReader(strings.Repeat("x", MaxBodyBytes)), strings.NewReader(`"}}`)))
	req.ContentLength = -1
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+g.Tokens["rw"]["secret"].(string))
	rec := httptest.NewRecorder()
	newTestHandler(db, nil).ServeHTTP(rec, req)
	if rec.Code != 413 {
		t.Fatalf("status %d", rec.Code)
	}
}

func TestValidateArgsUnits(t *testing.T) {
	search := toolByName["search"].Schema
	args, _ := jscompat.Parse([]byte(`{"junk":1,"limit":5,"query":"a b"}`))
	out, problem := validateArgs(search, args.(jscompat.Object))
	if problem != "" {
		t.Fatal(problem)
	}
	if got := jscompat.MustStringify(out); got != `{"query":"a b","limit":5}` {
		t.Fatalf("stripped/reordered: %s", got)
	}
}
