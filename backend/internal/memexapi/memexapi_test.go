package memexapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
	"github.com/ryanpatk/memex/backend/internal/ratelimit"
)

// No database: these answers come before any lookup.

func serve(h http.Handler, method, path, token, body string, header ...string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestAnswersBeforeTheDatabase(t *testing.T) {
	h := New(Config{})
	cases := []struct {
		method, path, token string
		status              int
		body                string
	}{
		{"GET", "/api/spaces", "", 401, `{"success":false,"error":"Missing or invalid token"}`},
		{"GET", "/api/spaces", "mx_short", 401, `{"success":false,"error":"Missing or invalid token"}`},
		{"POST", "/api/share", "", 401, `{"success":false,"error":"Missing or invalid token","message":"Not saved: memex didn’t accept the token. Make a new one in memex → Settings → Access tokens."}`},
		{"POST", "/agent-tokens", "", 401, `{"success":false,"error":"Sign in to memex to create agent tokens"}`},
		{"POST", "/deck-shares", "a.b.c", 401, `{"success":false,"error":"Sign in to memex to share a deck"}`},
		{"PUT", "/deck-shares", "", 405, `{"success":false,"error":"Method not allowed"}`},
		{"GET", "/mcp", "", 404, `{"success":false,"error":"Not found"}`},
		{"GET", "/share/decks/x", "", 404, `{"success":false,"error":"Not found"}`},
		{"OPTIONS", "/api/capture", "", 204, ``},
		{"OPTIONS", "/agent-tokens", "", 204, ``},
	}
	for _, c := range cases {
		rec := serve(h, c.method, c.path, c.token, "")
		if rec.Code != c.status || rec.Body.String() != c.body {
			t.Errorf("%s %s: %d %s", c.method, c.path, rec.Code, rec.Body)
		}
	}
	if got := serve(h, "OPTIONS", "/agent-tokens", "", "").Header().Get("Access-Control-Allow-Methods"); got != "POST, OPTIONS" {
		t.Errorf("token route CORS %q", got)
	}
}

func TestIPBrakeShapes(t *testing.T) {
	h := New(Config{IPLimiter: ratelimit.PerMinute(1)})
	serve(h, "GET", "/api/spaces", "", "", "CF-Connecting-IP", "198.51.100.1")
	rec := serve(h, "GET", "/api/spaces", "", "", "CF-Connecting-IP", "198.51.100.1")
	if rec.Code != 429 || rec.Header().Get("Retry-After") != "60" || rec.Body.String() != `{"success":false,"error":"Too many requests from this address, slow down"}` {
		t.Fatalf("%d %v %s", rec.Code, rec.Header(), rec.Body)
	}
	// Another address has its own budget.
	if rec := serve(h, "GET", "/api/spaces", "", "", "CF-Connecting-IP", "198.51.100.2"); rec.Code != 401 {
		t.Fatalf("other address %d", rec.Code)
	}
}

func TestClientIP(t *testing.T) {
	req := httptest.NewRequest("GET", "/", nil)
	req.RemoteAddr = "192.0.2.1:5555"
	if got := ClientIP(req); got != "192.0.2.1" {
		t.Fatal(got)
	}
	req.Header.Set("X-Forwarded-For", "203.0.113.9, 192.0.2.77")
	if got := ClientIP(req); got != "192.0.2.77" {
		t.Fatal(got)
	}
	req.Header.Set("X-Real-IP", "192.0.2.8")
	if got := ClientIP(req); got != "192.0.2.8" {
		t.Fatal(got)
	}
	req.Header.Set("CF-Connecting-IP", "192.0.2.9")
	if got := ClientIP(req); got != "192.0.2.9" {
		t.Fatal(got)
	}
}

func parse(t *testing.T, s string) any {
	t.Helper()
	v, err := jscompat.Parse([]byte(s))
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func TestParseCreateToken(t *testing.T) {
	for body, want := range map[string]string{
		`[]`:                                   "Body must be a JSON object",
		`{}`:                                   `name is required (1–80 characters), e.g. "Grok Bot: memex project"`,
		`{"name":"Bot","scope":"write"}`:       "scope must be read or read_write",
		`{"name":"Bot","scope":1}`:             "scope must be read or read_write",
		`{"name":"Bot","expires_in_days":0}`:   "expires_in_days must be a whole number from 1 to 365, or null for no expiry",
		`{"name":"Bot","expires_in_days":366}`: "expires_in_days must be a whole number from 1 to 365, or null for no expiry",
		`{"name":"Bot","expires_in_days":"7"}`: "expires_in_days must be a whole number from 1 to 365, or null for no expiry",
	} {
		if _, msg := parseCreateToken(parse(t, body)); msg != want {
			t.Errorf("%s: %q", body, msg)
		}
	}
	got, msg := parseCreateToken(parse(t, `{"name":"Bot","scope":null,"expires_in_days":7.0}`))
	if msg != "" || got.scope != "read" || got.expiresInDays == nil || *got.expiresInDays != 7 {
		t.Fatalf("%+v %q", got, msg)
	}
}

func TestParseCreateDeckShare(t *testing.T) {
	id := "ae000000-0000-4000-8000-000000000001"
	for body, want := range map[string]string{
		`null`: "Body must be a JSON object",
		`{"deckId":"` + id + `","zzz":1,"aaa":2}`: "Unexpected field: zzz",
		`{"deckId":1}`:                      "deckId must be a deck’s id (a UUID)",
		`{"deckId":"` + id + `","label":5}`: "label must be text or null",
		`{"deckId":"` + id + `","label":"` + strings.Repeat("é", 81) + `"}`: "label must be at most 80 characters",
		`{"deckId":"` + id + `","expiresInDays":"30"}`:                      "expiresInDays must be 7, 30, 90 or null (never expires)",
	} {
		if _, msg := parseCreateDeckShare(parse(t, body)); msg != want {
			t.Errorf("%s: %q", body, msg)
		}
	}
	got, msg := parseCreateDeckShare(parse(t, `{"deckId":"`+id+`","label":" \t ","expiresInDays":90}`))
	if msg != "" || got.label != nil || *got.expiresInDays != 90 {
		t.Fatalf("%+v %q", got, msg)
	}
	got, _ = parseCreateDeckShare(parse(t, `{"deckId":"`+id+`"}`))
	if *got.expiresInDays != 30 {
		t.Fatal("default expiry")
	}
	got, _ = parseCreateDeckShare(parse(t, `{"deckId":"`+id+`","expiresInDays":null}`))
	if got.expiresInDays != nil {
		t.Fatal("null expiry")
	}
}

func TestLabelOf(t *testing.T) {
	long := strings.Repeat("a", 81)
	title := " [test] Title "
	for _, c := range []struct {
		link capture.Link
		want string
	}{
		{capture.Link{URL: "https://www.Example.test/x", Title: &title}, "[test] Title"},
		{capture.Link{URL: "https://www.Example.test/x"}, "example.test"},
		{capture.Link{URL: "https://x.test", Title: &long}, strings.Repeat("a", 79) + "…"},
	} {
		if got := labelOf(c.link); got != c.want {
			t.Errorf("%q", got)
		}
	}
}
