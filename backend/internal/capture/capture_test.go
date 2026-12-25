package capture

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// Cases ported from packages/core/src/capture/*.test.ts (the golden vectors
// in vectors_test.go cover far more; these read as the rules).

const (
	testSpace = "6f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f"
	testTag   = "a0b1c2d3-e4f5-4677-8899-aabbccddeeff"
	testNow   = int64(1797768000000) // 2026-12-20T12:00:00Z
)

func TestIdentifySource(t *testing.T) {
	for _, c := range []struct{ url, source, id, canonical string }{
		{"https://x.com/sample/status/20", "x", "20", "https://x.com/sample/status/20"},
		{"https://twitter.com/sample/status/20?s=20&t=abc", "x", "20", "https://x.com/sample/status/20"},
		{"https://mobile.twitter.com/sample/status/20/photo/1", "x", "20", "https://x.com/sample/status/20"},
		{"https://x.com/i/web/status/20", "x", "20", "https://x.com/i/web/status/20"},
		{"https://x.com/i/status/20", "x", "20", "https://x.com/i/web/status/20"},
		{"https://uk.pinterest.co.uk/pin/123456", "pinterest", "123456", "https://www.pinterest.com/pin/123456/"},
		{"https://www.pinterest.com/pin/cozy-nook--123456/", "pinterest", "123456", "https://www.pinterest.com/pin/123456/"},
		{"https://www.youtube.com/watch?v=AbCdEfGhIj0&t=42s", "youtube", "AbCdEfGhIj0", "https://www.youtube.com/watch?v=AbCdEfGhIj0"},
		{"https://youtu.be/AbCdEfGhIj0?si=share", "youtube", "AbCdEfGhIj0", "https://www.youtube.com/watch?v=AbCdEfGhIj0"},
		{"https://www.youtube-nocookie.com/embed/AbCdEfGhIj0", "youtube", "AbCdEfGhIj0", "https://www.youtube.com/watch?v=AbCdEfGhIj0"},
	} {
		got := IdentifySource(c.url)
		if got.Source != c.source || got.SourceID == nil || *got.SourceID != c.id || got.URL != c.canonical {
			t.Errorf("%s: got %+v", c.url, got)
		}
	}
	for _, url := range []string{"https://x.com/sample", "https://x.com/sample/status/notanid", "https://www.youtube.com/watch?v=short",
		"https://youtube.com.evil.example/watch?v=AbCdEfGhIj0", "https://notx.com/a/status/1", "https://example.com/pin/123"} {
		got := IdentifySource(url)
		if got.Source != "web" || got.SourceID != nil || got.URL != url || got.FallbackImage != nil {
			t.Errorf("%s: want web, got %+v", url, got)
		}
	}
	if img := IdentifySource("https://youtu.be/AbCdEfGhIj0").FallbackImage; img == nil || *img != "https://i.ytimg.com/vi/AbCdEfGhIj0/hqdefault.jpg" {
		t.Errorf("fallback image %v", img)
	}
	if !URLHasFragment("https://x.com/a/status/12/status/1", "/status/1") || URLHasFragment("https://x.com/a/status/12", "/status/1") {
		t.Error("urlHasFragment")
	}
}

func TestNormalizeURLKey(t *testing.T) {
	for _, url := range []string{"https://example.com/a", "http://example.com/a", "https://www.example.com/a/", "https://EXAMPLE.com/a//",
		"https://example.com:443/a", "https://example.com/a#section", "https://example.com/a?utm_source=x&utm_medium=social", "https://example.com/a?fbclid=abc"} {
		if k, _ := NormalizeURLKey(url); k != "example.com/a" {
			t.Errorf("%s → %q", url, k)
		}
	}
	for url, want := range map[string]string{
		"https://example.com/search?q=memex&page=2&utm_campaign=z": "example.com/search?page=2&q=memex",
		"https://example.com:8080/a":                               "example.com:8080/a",
		"https://app.example.com/#/inbox":                          "app.example.com#/inbox",
		"https://app.example.com/#!/inbox":                         "app.example.com#!/inbox",
		"https://example.com/a?%E0%A4%A=1":                         "example.com/a?%E0%A4%A=1",
	} {
		if k, _ := NormalizeURLKey(url); k != want {
			t.Errorf("%s → %q, want %q", url, k, want)
		}
	}
	for _, url := range []string{"mailto:a@example.com", "nope"} {
		if _, ok := NormalizeURLKey(url); ok {
			t.Errorf("%s should not normalize", url)
		}
	}
}

func TestParseCaptureTime(t *testing.T) {
	ok := ParseSavedAt("2026-12-01T10:00:00+02:00", testNow, "")
	if ok.Value == nil || *ok.Value != "2026-12-01T08:00:00.000Z" {
		t.Errorf("offset: %+v", ok)
	}
	for value, err := range map[string]string{
		"2024-02-30T00:00:00Z": "savedAt is not a real date",
		"2030-01-01T00:00:00Z": "savedAt is in the future",
		"2004-01-01T00:00:00Z": "savedAt is before 2005-01-01",
		"2024-01-01":           "savedAt must be an ISO 8601 date-time with a time zone",
	} {
		if r := ParseSavedAt(value, testNow, ""); r.Err != err {
			t.Errorf("%s: %q, want %q", value, r.Err, err)
		}
	}
	if p := XPostedAt("1800000000000000000", testNow); p == nil || *p != "2024-06-10T03:00:17.039Z" {
		t.Errorf("snowflake: %v", ptrString(p))
	}
}

func mustInput(t *testing.T, body map[string]any) Input {
	t.Helper()
	in, err := ParseCaptureInput(body, ParseOptions{DefaultCapturedBy: "api", AllowedCapturedBy: []string{"extension", "api"}, Now: testNow})
	if err != "" {
		t.Fatal(err)
	}
	return in
}

func TestCaptureServiceDedupesAndFiles(t *testing.T) {
	ctx := context.Background()
	store := NewMemoryStore(nil, []string{testSpace}, []string{testTag}, nil)
	var jobs []EnrichJob
	svc := NewService(store, Options{EnrichLater: func(j EnrichJob) { jobs = append(jobs, j) }})

	first, err := svc.Capture(ctx, mustInput(t, map[string]any{"url": "https://twitter.com/sample/status/1800000000000000000?s=20", "list": "bookmarked"}))
	if err != nil || first.Duplicate || first.Link.URL != "https://x.com/sample/status/1800000000000000000" || *first.Link.ContentStatus != ContentPending {
		t.Fatalf("first capture: %+v %v", first, err)
	}
	second, err := svc.Capture(ctx, mustInput(t, map[string]any{"url": "https://x.com/i/web/status/1800000000000000000", "list": "liked", "spaceId": testSpace, "tagIds": []any{testTag}}))
	if err != nil || !second.Duplicate || second.Link.ID != first.Link.ID || strings.Join(second.ListsAdded, ",") != "liked" || *second.Attached.Space != testSpace {
		t.Fatalf("second capture: %+v %v", second, err)
	}
	if len(store.Memberships) != 1 || len(store.LinkTags) != 1 || len(jobs) != 2 {
		t.Fatalf("memberships %v tags %v jobs %v", store.Memberships, store.LinkTags, jobs)
	}
	_, err = svc.Capture(ctx, mustInput(t, map[string]any{"url": "https://example.com/a", "spaceId": "9f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f"}))
	var ce *CaptureError
	if !errors.As(err, &ce) || ce.Status != 404 || ce.Message != "Space not found" {
		t.Fatalf("foreign space: %v", err)
	}
	if len(store.Links) != 1 {
		t.Fatal("a refused capture wrote a link")
	}
	if gone, _ := svc.Remove(ctx, first.Link.ID); !gone {
		t.Fatal("remove")
	}
	if gone, _ := svc.Remove(ctx, first.Link.ID); gone {
		t.Fatal("second remove")
	}
}

// racingStore loses the unique-index race once: the first insert finds a row already there.
type racingStore struct {
	*MemoryStore
	once sync.Once
}

func (r *racingStore) InsertLink(ctx context.Context, link NewLink) (Link, error) {
	var raced bool
	r.once.Do(func() {
		raced = true
		_, _ = r.MemoryStore.InsertLink(ctx, link)
	})
	if raced {
		return Link{}, ErrConflict
	}
	return r.MemoryStore.InsertLink(ctx, link)
}

func TestCaptureConflictReturnsTheWinner(t *testing.T) {
	store := &racingStore{MemoryStore: NewMemoryStore(nil, nil, nil, nil)}
	res, err := NewService(store, Options{}).Capture(context.Background(), mustInput(t, map[string]any{"url": "https://www.youtube.com/watch?v=AbCdEfGhIj0"}))
	if err != nil || !res.Duplicate || len(store.Links) != 1 {
		t.Fatalf("%+v %v", res, err)
	}
}

func TestCaptureBatchRepeatsAndOrder(t *testing.T) {
	store := NewMemoryStore(nil, nil, nil, nil)
	b, perr := ParseCaptureBatch(map[string]any{"items": []any{
		map[string]any{"url": "https://www.youtube.com/watch?v=AbCdEfGhIj0", "list": "liked"},
		map[string]any{"url": "https://youtu.be/AbCdEfGhIj0"},
		map[string]any{"url": "nope"},
	}}, batchOptions(testNow))
	if perr != "" {
		t.Fatal(perr)
	}
	res, err := CaptureBatch(context.Background(), store, b)
	if err != nil || res.Inserted != 1 || res.Skipped != 1 || res.Errors != 1 || res.Results[1].Error != "Repeated in this batch" {
		t.Fatalf("%+v %v", res, err)
	}
	if *res.Run.OrderBase != 1-1-MaxRunItems || *store.Links[0].OrderIndex != *res.Run.OrderBase {
		t.Fatalf("order base %v", *res.Run.OrderBase)
	}
	if got := store.Links[0].CreatedAt.Time.UnixMilli(); got != testNow {
		t.Fatalf("undated item filed at %v", got)
	}
}

func TestParseSharedContent(t *testing.T) {
	got := ParseSharedContent(SharePayload{Text: "Look at this: https://example.com/a."})
	if got.Kind != "link" || got.URL != "https://example.com/a" || got.Note == nil || *got.Note != "Look at this" {
		t.Fatalf("%+v", got)
	}
	if got := ParseSharedContent(SharePayload{Text: "two https://example.com/a https://example.com/b"}); got.Kind != "text" {
		t.Fatalf("%+v", got)
	}
	data, _ := json.Marshal(ParseSharedContent(SharePayload{URL: "https://example.com/x"}))
	if string(data) != `{"kind":"link","url":"https://example.com/x","title":null,"note":null}` {
		t.Fatal(string(data))
	}
}

func TestLinkJSONShape(t *testing.T) {
	data, _ := json.Marshal(Link{ID: "x", URL: "https://example.com"})
	want := `{"id":"x","url":"https://example.com","title":null,"description":null,"favicon_url":null,"preview_image_url":null,"source":null,"source_id":null,"lists":null,"captured_by":null,"captured_client":null,"url_key":null,"created_at":null,"excerpt":null,"content_meta":null,"content_status":null,"content_fetched_at":null}`
	if string(data) != want {
		t.Fatalf("%s", data)
	}
}

// ── the read behind a capture ──

func TestEnricherFillsAndKeepsWhatWasTyped(t *testing.T) {
	ctx := context.Background()
	store := NewMemoryStore(nil, nil, nil, nil)
	link, _ := store.InsertLink(ctx, NewLink{URL: "https://example.com/a", Title: strPtr("Typed"), Source: "web", CapturedBy: "api"})
	var asked []KnownContent
	scraper := ScraperFunc(func(_ context.Context, url string, known KnownContent) (ScrapedContent, error) {
		asked = append(asked, known)
		return ScrapedContent{"url": url, "title": "Scraped", "description": "D &amp; E", "image": "https://pbs.twimg.com/profile_images/1/a.jpg", "logo": "https://example.com/f.ico", "excerpt": "Some text.", "kind": "page"}, nil
	})
	at := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	outcome := NewEnricher(store, scraper, "api", func() time.Time { return at }, nil)(ctx, EnrichJob{LinkID: link.ID, URL: link.URL, Known: KnownContent{Text: "client"}})
	got, _ := store.GetLink(ctx, link.ID)
	if outcome != EnrichDone || *got.Title != "Typed" || *got.Description != "D & E" || got.PreviewImageURL != nil || *got.FaviconURL != "https://example.com/f.ico" || *got.Excerpt != "Some text." {
		t.Fatalf("%s %+v", outcome, got)
	}
	if !got.ContentFetchedAt.Valid || !got.ContentFetchedAt.Time.Equal(at) || len(asked) != 1 || asked[0].Text != "client" {
		t.Fatalf("fetched at %v asked %v", got.ContentFetchedAt, asked)
	}
	var meta LinkContentMeta
	_ = json.Unmarshal(got.ContentMeta, &meta)
	if meta.FetchedBy != "api" || *meta.Attempts != 1 || meta.Kind != "page" {
		t.Fatalf("meta %+v", meta)
	}
}

func TestEnricherFailureKeepsClientText(t *testing.T) {
	ctx := context.Background()
	store := NewMemoryStore(nil, nil, nil, nil)
	link, _ := store.InsertLink(ctx, NewLink{URL: "https://x.com/s/status/1", Source: "x", CapturedBy: "extension"})
	failing := ScraperFunc(func(context.Context, string, KnownContent) (ScrapedContent, error) { return nil, errors.New("down") })
	logs := []string{}
	enrich := NewEnricher(store, failing, "api", nil, func(m string) { logs = append(logs, m) })
	if out := enrich(ctx, EnrichJob{LinkID: link.ID, URL: link.URL, Known: KnownContent{Text: "client text"}}); out != EnrichDone {
		t.Fatalf("outcome %s", out)
	}
	got, _ := store.GetLink(ctx, link.ID)
	if *got.Excerpt != "client text" || *got.ContentStatus != ContentDone {
		t.Fatalf("%+v", got)
	}
	if out := enrich(ctx, EnrichJob{LinkID: "00000000-0000-4000-8000-000000000999", URL: "https://example.com"}); out != EnrichGone {
		t.Fatalf("gone: %s", out)
	}
	link2, _ := store.InsertLink(ctx, NewLink{URL: "https://example.com/b", Source: "web", CapturedBy: "api"})
	if out := enrich(ctx, EnrichJob{LinkID: link2.ID, URL: link2.URL}); out != EnrichFailed || len(logs) != 1 || strings.Contains(logs[0], "example.com") {
		t.Fatalf("failed: %s %v", out, logs)
	}
}

func TestHTTPScraper(t *testing.T) {
	var bodies []map[string]any
	var mu sync.Mutex
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var b map[string]any
		_ = json.Unmarshal(raw, &b)
		mu.Lock()
		bodies = append(bodies, b)
		mu.Unlock()
		switch {
		case r.URL.Path != "/api/scrape" || r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/json":
			w.WriteHeader(404)
		case b["url"] == "https://example.com/fail":
			w.WriteHeader(500)
			_, _ = w.Write([]byte(`{"success":false}`))
		case b["url"] == "https://example.com/slow":
			time.Sleep(300 * time.Millisecond)
			_, _ = w.Write([]byte(`{"success":true,"data":{"title":"late"}}`))
		default:
			_, _ = w.Write([]byte(`{"success":true,"data":{"title":"T","excerpt":"E","kind":"page","media":[{"url":"https://img.example.com/1.png"}]}}`))
		}
	}))
	defer srv.Close()
	var logs []string
	s := NewHTTPScraper(srv.URL+"/", srv.Client())
	s.Log = func(m string) { logs = append(logs, m) }
	ctx := context.Background()

	got, err := s.Scrape(ctx, "https://example.com/ok", KnownContent{})
	if err != nil || got["title"] != "T" || got["kind"] != "page" {
		t.Fatalf("%v %v", got, err)
	}
	if _, has := bodies[0]["known"]; has {
		t.Fatal("known sent without anything known")
	}
	_, _ = s.Scrape(ctx, "https://example.com/ok", KnownContent{Text: "t", AuthorHandle: "h"})
	if k := bodies[1]["known"].(map[string]any); k["text"] != "t" || k["author_handle"] != "h" || k["author_name"] != nil {
		t.Fatalf("known %v", k)
	}
	if got, _ := s.Scrape(ctx, "https://example.com/fail", KnownContent{}); got != nil {
		t.Fatal("a failed scrape answered")
	}
	short, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	if got, _ := s.Scrape(short, "https://example.com/slow", KnownContent{}); got != nil {
		t.Fatal("a timed-out scrape answered")
	}
	if got, _ := NewHTTPScraper("", nil).Scrape(ctx, "https://example.com", KnownContent{}); got != nil {
		t.Fatal("unset scraper answered")
	}
	for _, l := range logs {
		if strings.Contains(l, "example.com") {
			t.Fatalf("log carries a URL: %s", l)
		}
	}
	if len(logs) != 2 || logs[0] != "memex: scrape failed (500)" {
		t.Fatalf("logs %v", logs)
	}
}

func ptrString(p *string) string {
	if p == nil {
		return "<nil>"
	}
	return *p
}
