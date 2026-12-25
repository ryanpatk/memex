package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/ryanpatk/memex/backend/internal/auth"
)

const (
	tokenA = "unit-test-token-user-a"
	userA  = "a0000000-0000-4000-8000-00000000000a"
)

// fakeRunner records who a request ran as, without a database.
type fakeRunner struct {
	users []string
	err   error
}

func (f *fakeRunner) Read(_ context.Context, userID string, _ func(pgx.Tx) error) error {
	f.users = append(f.users, userID)
	return f.err
}

func (f *fakeRunner) Write(_ context.Context, userID string, _ func(pgx.Tx) error) error {
	f.users = append(f.users, userID)
	return f.err
}

func testServer(t *testing.T, runner Runner, logs io.Writer) http.Handler {
	t.Helper()
	tt, err := auth.ParseTestTokens(tokenA + "=" + userA)
	if err != nil {
		t.Fatal(err)
	}
	if logs == nil {
		logs = io.Discard
	}
	s := &Server{
		DB:          runner,
		Verifier:    tt,
		Ready:       func(context.Context) error { return nil },
		CORSOrigins: []string{"https://app.example.test"},
		Logger:      slog.New(slog.NewJSONHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug})),
	}
	return s.Handler()
}

func do(h http.Handler, method, path string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestAuthMiddleware(t *testing.T) {
	runner := &fakeRunner{}
	h := testServer(t, runner, nil)

	cases := []struct {
		name   string
		header string
		status int
	}{
		{"no header", "", http.StatusUnauthorized},
		{"wrong scheme", "Basic " + tokenA, http.StatusUnauthorized},
		{"empty bearer", "Bearer ", http.StatusUnauthorized},
		{"unknown token", "Bearer not-a-known-token-at-all", http.StatusUnauthorized},
		{"good token", "Bearer " + tokenA, http.StatusOK},
		{"lower-case scheme", "bearer " + tokenA, http.StatusOK},
	}
	for _, c := range cases {
		headers := map[string]string{}
		if c.header != "" {
			headers["Authorization"] = c.header
		}
		rec := do(h, "GET", "/v1/notes", headers)
		if rec.Code != c.status {
			t.Errorf("%s: status %d, want %d (%s)", c.name, rec.Code, c.status, rec.Body)
		}
		if c.status == http.StatusUnauthorized {
			var body errorBody
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || body.Error.Code != "unauthorized" || body.RequestID == "" {
				t.Errorf("%s: error body %s", c.name, rec.Body)
			}
			if rec.Header().Get("WWW-Authenticate") == "" {
				t.Errorf("%s: no WWW-Authenticate", c.name)
			}
		}
	}
	if len(runner.users) != 2 || runner.users[0] != userA {
		t.Errorf("handler ran as %v, want twice as user A only", runner.users)
	}
}

func TestEveryV1RouteNeedsAuth(t *testing.T) {
	runner := &fakeRunner{}
	h := testServer(t, runner, nil)
	for _, path := range []string{
		"/v1/counts", "/v1/links", "/v1/links/" + userA, "/v1/link-deletions", "/v1/notes", "/v1/tasks", "/v1/jots",
		"/v1/saved-views", "/v1/tags", "/v1/tags/" + userA, "/v1/tags/" + userA + "/usage", "/v1/spaces",
		"/v1/spaces/" + userA, "/v1/spaces/" + userA + "/links", "/v1/space-links", "/v1/space-notes", "/v1/space-tasks",
		"/v1/decks", "/v1/decks/" + userA + "/links", "/v1/deck-links", "/v1/deck-shares", "/v1/api-tokens",
		"/v1/agent-tokens", "/v1/inbox-proposals", "/v1/projects", "/v1/projects/" + userA,
	} {
		if rec := do(h, "GET", path, nil); rec.Code != http.StatusUnauthorized {
			t.Errorf("%s without a token: %d", path, rec.Code)
		}
	}
	if len(runner.users) != 0 {
		t.Errorf("a handler ran without auth: %v", runner.users)
	}
}

func TestErrorsDoNotLeak(t *testing.T) {
	var logs bytes.Buffer
	h := testServer(t, &fakeRunner{err: errors.New("connection to 10.0.0.1 refused: secret detail")}, &logs)
	rec := do(h, "GET", "/v1/notes", map[string]string{"Authorization": "Bearer " + tokenA})
	if rec.Code != http.StatusInternalServerError || strings.Contains(rec.Body.String(), "secret detail") {
		t.Errorf("500 body leaks: %d %s", rec.Code, rec.Body)
	}
	if !strings.Contains(logs.String(), "secret detail") {
		t.Error("the cause should be logged")
	}
	if strings.Contains(logs.String(), tokenA) {
		t.Error("the bearer token reached the logs")
	}
}

func TestRequestIDAndLogging(t *testing.T) {
	var logs bytes.Buffer
	h := testServer(t, &fakeRunner{}, &logs)
	rec := do(h, "GET", "/v1/links/"+userA+"?ids=secret-ish", map[string]string{"Authorization": "Bearer " + tokenA, "X-Request-ID": "proxy-request-1234"})
	if got := rec.Header().Get("X-Request-ID"); got != "proxy-request-1234" {
		t.Errorf("request id not kept: %q", got)
	}
	line := logs.String()
	if !strings.Contains(line, `"route":"GET /v1/links/{id}"`) || !strings.Contains(line, `"request_id":"proxy-request-1234"`) {
		t.Errorf("log line: %s", line)
	}
	if strings.Contains(line, userA) || strings.Contains(line, "secret-ish") {
		t.Errorf("ids or query strings reached the log: %s", line)
	}
	rec = do(h, "GET", "/healthz", map[string]string{"X-Request-ID": "bad id with spaces"})
	if got := rec.Header().Get("X-Request-ID"); len(got) != 24 {
		t.Errorf("a malformed request id should be replaced, got %q", got)
	}
}

func TestCORS(t *testing.T) {
	h := testServer(t, &fakeRunner{}, nil)
	pre := map[string]string{"Origin": "https://app.example.test", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization"}
	rec := do(h, "OPTIONS", "/v1/links", pre)
	if rec.Code != http.StatusNoContent || rec.Header().Get("Access-Control-Allow-Origin") != "https://app.example.test" ||
		!strings.Contains(rec.Header().Get("Access-Control-Allow-Headers"), "Authorization") {
		t.Errorf("allowed preflight: %d %v", rec.Code, rec.Header())
	}
	pre["Origin"] = "https://evil.example.test"
	rec = do(h, "OPTIONS", "/v1/links", pre)
	if rec.Code != http.StatusForbidden || rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Errorf("foreign preflight: %d %v", rec.Code, rec.Header())
	}
	rec = do(h, "GET", "/v1/notes", map[string]string{"Origin": "https://app.example.test", "Authorization": "Bearer " + tokenA})
	if rec.Header().Get("Access-Control-Allow-Origin") != "https://app.example.test" {
		t.Errorf("simple request from the app: %v", rec.Header())
	}
	if rec.Header().Get("Access-Control-Allow-Credentials") != "" {
		t.Error("credentials must stay off")
	}
}

func TestHealthAndReady(t *testing.T) {
	h := testServer(t, &fakeRunner{}, nil)
	if rec := do(h, "GET", "/healthz", nil); rec.Code != 200 {
		t.Errorf("healthz %d", rec.Code)
	}
	if rec := do(h, "GET", "/readyz", nil); rec.Code != 200 {
		t.Errorf("readyz %d", rec.Code)
	}
	s := &Server{DB: &fakeRunner{}, Verifier: auth.Chain{}, Ready: func(context.Context) error { return errors.New("down") }, Logger: slog.New(slog.NewTextHandler(io.Discard, nil))}
	if rec := do(s.Handler(), "GET", "/readyz", nil); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("readyz with the database down: %d", rec.Code)
	}
	if rec := do(h, "GET", "/nope", nil); rec.Code != http.StatusNotFound {
		t.Errorf("unknown path: %d", rec.Code)
	}
}

func TestPanicBecomes500(t *testing.T) {
	var logs bytes.Buffer
	s := &Server{DB: &fakeRunner{}, Verifier: auth.Chain{}, Logger: slog.New(slog.NewJSONHandler(&logs, nil))}
	// Wrap a panicking route the same way Handler does.
	mux := http.NewServeMux()
	mux.HandleFunc("GET /boom", func(http.ResponseWriter, *http.Request) { panic("boom") })
	wrapped := withRequestID(s.Logger)(withLogging(withRecover(mux)))
	rec := do(wrapped, "GET", "/boom", nil)
	if rec.Code != http.StatusInternalServerError || !strings.Contains(logs.String(), "panic") {
		t.Errorf("panic: %d %s", rec.Code, logs.String())
	}
}

func TestCursorRoundTripAndValidation(t *testing.T) {
	c := cursor{Order: "created", Key: "2026-01-02T03:04:05.123456Z", ID: userA}
	got, err := decodeCursor(encodeCursor(c), "created")
	if err != nil || *got != c {
		t.Fatalf("round trip: %+v %v", got, err)
	}
	if _, err := decodeCursor(encodeCursor(c), "changed"); err == nil {
		t.Error("a cursor must not cross orderings")
	}
	nullKey := cursor{Order: "created", Key: "infinity", ID: userA}
	if _, err := decodeCursor(encodeCursor(nullKey), "created"); err != nil {
		t.Errorf("infinity key (NULL created_at): %v", err)
	}
	bad := []cursor{
		{Order: "changed", Key: "infinity", ID: userA},
		{Order: "created", Key: "yesterday", ID: userA},
		{Order: "manual", Key: "1.5", ID: userA},
		{Order: "created", Key: "2026-01-02T03:04:05Z", ID: "not-a-uuid"},
	}
	for _, b := range bad {
		if _, err := decodeCursor(encodeCursor(b), b.Order); err == nil {
			t.Errorf("accepted %+v", b)
		}
	}
	for _, s := range []string{"!!!", strings.Repeat("a", 600), "e30"} {
		if _, err := decodeCursor(s, "created"); err == nil {
			t.Errorf("accepted %q", s)
		}
	}
}

func TestParseLinkQuery(t *testing.T) {
	ok := []string{"", "order=changed&changed_since=2026-01-01T00:00:00.000Z", "order=manual&project_id=" + userA + "&project_id=" + userA,
		"ids=" + userA + "," + strings.ToUpper(userA), "tag_id=" + userA + "&limit=5000", "changed_since=2026-01-01T00:00:00+00:00"}
	for _, q := range ok {
		if _, err := parseLinkQuery(mustQuery(q), userA); err != nil {
			t.Errorf("%q: %v", q, err)
		}
	}
	lq, _ := parseLinkQuery(mustQuery("ids="+userA+","+strings.ToUpper(userA)), userA)
	if len(lq.params.Ids) != 1 {
		t.Errorf("ids not deduplicated: %v", lq.params.Ids)
	}
	if lq, _ := parseLinkQuery(mustQuery("ids="), userA); !lq.empty {
		t.Error("ids= with nothing should match nothing")
	}
	bad := []string{"order=random", "limit=0", "limit=5001", "limit=x", "ids=1,2", "tag_id=nope", "changed_since=yesterday", "cursor=%%%"}
	for _, q := range bad {
		if _, err := parseLinkQuery(mustQuery(q), userA); err == nil {
			t.Errorf("%q should be refused", q)
		}
	}
}

func mustQuery(q string) url.Values {
	v, err := url.ParseQuery(q)
	if err != nil {
		return url.Values{"cursor": {"%%%"}}
	}
	return v
}
