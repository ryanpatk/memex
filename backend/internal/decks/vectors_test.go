package decks

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// The golden vectors come from the real api/src/publicDeck.ts run over a fake
// database (packages/core/src/goDeckVectors.test.ts). Each case is replayed
// here against MemStore and must give the same status, headers, body, limiter
// key and last_viewed_at writes.

type vectorBase struct {
	Links        []MemLink        `json:"links"`
	DeckLinks    []MemDeckLink    `json:"deck_links"`
	ProfileLinks []MemProfileLink `json:"profile_links"`
	LinkTags     []MemLinkTag     `json:"link_tags"`
}

type vectorState struct {
	Base         string           `json:"base"`
	Shares       []MemShare       `json:"deck_shares"`
	Decks        []MemDeck        `json:"decks"`
	Links        []MemLink        `json:"links"`
	DeckLinks    []MemDeckLink    `json:"deck_links"`
	ProfileLinks []MemProfileLink `json:"profile_links"`
	LinkTags     []MemLinkTag     `json:"link_tags"`
	Fail         []string         `json:"fail"`
}

type vectorCase struct {
	Name    string      `json:"name"`
	State   vectorState `json:"state"`
	Limited bool        `json:"limited"`
	Request struct {
		Method  string            `json:"method"`
		Path    string            `json:"path"`
		Headers map[string]string `json:"headers"`
	} `json:"request"`
	Response struct {
		Status  int               `json:"status"`
		Headers map[string]string `json:"headers"`
		Body    string            `json:"body"`
	} `json:"response"`
	LimiterKeys []string   `json:"limiterKeys"`
	Touches     []MemTouch `json:"touches"`
}

type vectorFile struct {
	Bases map[string]vectorBase `json:"bases"`
	Cases []vectorCase          `json:"cases"`
}

type denyAll struct{ keys []string }

func (d *denyAll) Allow(key string) bool {
	d.keys = append(d.keys, key)
	return false
}

func (s vectorState) store(bases map[string]vectorBase) *MemStore {
	b := bases[s.Base]
	cat := func(a, c []MemLink) []MemLink { return append(append([]MemLink{}, a...), c...) }
	return &MemStore{
		Shares:       s.Shares,
		Decks:        s.Decks,
		Links:        cat(b.Links, s.Links),
		DeckLinks:    append(append([]MemDeckLink{}, b.DeckLinks...), s.DeckLinks...),
		ProfileLinks: append(append([]MemProfileLink{}, b.ProfileLinks...), s.ProfileLinks...),
		LinkTags:     append(append([]MemLinkTag{}, b.LinkTags...), s.LinkTags...),
		Fail:         s.Fail,
	}
}

func TestGoldenVectors(t *testing.T) {
	raw, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var file vectorFile
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.Cases) < 50 {
		t.Fatalf("only %d cases", len(file.Cases))
	}
	now := time.Date(2026, 12, 11, 12, 0, 0, 0, time.UTC)
	for _, c := range file.Cases {
		t.Run(c.Name, func(t *testing.T) {
			store := c.State.store(file.Bases)
			h := &Handler{Store: store, Now: func() time.Time { return now }}
			var limiter *denyAll
			if c.Limited {
				limiter = &denyAll{}
				h.Limiter = limiter
			}
			req := httptest.NewRequest(c.Request.Method, "https://api.example.invalid"+c.Request.Path, nil)
			for k, v := range c.Request.Headers {
				req.Header.Set(k, v)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			if rec.Code != c.Response.Status {
				t.Fatalf("status %d, want %d (body %s)", rec.Code, c.Response.Status, rec.Body.String())
			}
			if got := rec.Body.String(); got != c.Response.Body {
				t.Fatalf("body\n got %s\nwant %s", got, c.Response.Body)
			}
			got := map[string]string{}
			for k, v := range rec.Result().Header {
				got[strings.ToLower(k)] = strings.Join(v, ", ")
			}
			want := c.Response.Headers
			if want == nil {
				want = map[string]string{}
			}
			if len(got) != len(want) {
				t.Fatalf("headers %v, want %v", got, want)
			}
			for k, v := range want {
				if got[k] != v {
					t.Fatalf("header %s = %q, want %q", k, got[k], v)
				}
			}
			var keys []string
			if limiter != nil {
				keys = limiter.keys
			}
			if strings.Join(keys, "|") != strings.Join(c.LimiterKeys, "|") {
				t.Fatalf("limiter keys %v, want %v", keys, c.LimiterKeys)
			}
			if len(store.Touches) != len(c.Touches) {
				t.Fatalf("touches %v, want %v", store.Touches, c.Touches)
			}
			for i := range c.Touches {
				if store.Touches[i] != c.Touches[i] {
					t.Fatalf("touch %v, want %v", store.Touches[i], c.Touches[i])
				}
			}
		})
	}
}

func TestSharePathAndToken(t *testing.T) {
	for path, want := range map[string]bool{"/share/decks": true, "/share/decks/": true, "/share/decks/x": true, "/share/decksx": false, "/share": false} {
		if SharePathRE.MatchString(path) != want {
			t.Errorf("SharePathRE(%q) != %v", path, want)
		}
	}
	good := "mxd_" + strings.Repeat("A", 43)
	if !IsDeckShareToken(good) || IsDeckShareToken(good+"A") || IsDeckShareToken("mxd_"+strings.Repeat("%", 43)) {
		t.Error("IsDeckShareToken")
	}
}

func TestShareTooMany(t *testing.T) {
	rec := httptest.NewRecorder()
	ShareTooMany(rec)
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") != "60" || rec.Header().Get("X-Robots-Tag") != "noindex, nofollow" {
		t.Fatalf("got %d %v", rec.Code, rec.Header())
	}
}

func TestListTooLong(t *testing.T) {
	store := &MemStore{
		Shares: []MemShare{{ID: "00000000-0000-4000-a000-000000000001", UserID: "00000000-0000-4000-8000-0000000000a1", DeckID: "00000000-0000-4000-9000-000000000001", TokenHash: hashOf("mxd_" + strings.Repeat("A", 43))}},
		Decks:  []MemDeck{{ID: "00000000-0000-4000-9000-000000000001", UserID: "00000000-0000-4000-8000-0000000000a1", Name: "Big", Query: json.RawMessage(`{"words":["x"]}`)}},
	}
	for i := 0; i < maxListRows+1; i++ {
		store.Links = append(store.Links, MemLink{ID: "l", UserID: "00000000-0000-4000-8000-0000000000a1", URL: "https://example.com/"})
	}
	rec := httptest.NewRecorder()
	(&Handler{Store: store}).ServeHTTP(rec, httptest.NewRequest("GET", "/share/decks/mxd_"+strings.Repeat("A", 43), nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("got %d", rec.Code)
	}
}

func TestFormatTimestamp(t *testing.T) {
	for in, want := range map[time.Time]string{
		time.Date(2026, 12, 11, 12, 0, 0, 0, time.UTC):           "2026-12-11T12:00:00+00:00",
		time.Date(2026, 12, 11, 12, 0, 0, 120_000_000, time.UTC): "2026-12-11T12:00:00.12+00:00",
		time.Date(2026, 12, 11, 12, 0, 0, 123_456_789, time.UTC): "2026-12-11T12:00:00.123456+00:00",
	} {
		if got := FormatTimestamp(in); got != want {
			t.Errorf("FormatTimestamp = %q, want %q", got, want)
		}
	}
}

func hashOf(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
