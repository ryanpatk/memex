package memexapi_test

// The read behind a capture, end to end as memexd wires it: /api/capture and
// MCP save_link answer at once, hand the read to River (internal/jobs) with
// the owner's id, and the job writes the link's content through
// pgstore.CaptureStore as that user. A stub scraper stands in for
// memex-scraper. Synthetic data only.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/jobs"
	"github.com/ryanpatk/memex/backend/internal/memexapi"
	"github.com/ryanpatk/memex/backend/internal/testdb"
)

func TestCaptureReadsThePageOnRiver(t *testing.T) {
	var runner *jobs.Runner
	scraper := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			URL string `json:"url"`
		}
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &body)
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"success":true,"data":{"url":%q,"title":"[test] Fetched title","excerpt":"[test] What the page says.","image":"https://example.test/picture.png","logo":"https://example.test/icon.png","kind":"page","source":"page"}}`, body.URL)
	}))
	t.Cleanup(scraper.Close)

	e := setupDB(t, func(db *testdb.DB, c *memexapi.Config) {
		ctx := context.Background()
		if _, err := db.Admin.Exec(ctx, `CREATE SCHEMA river; GRANT USAGE, CREATE ON SCHEMA river TO `+testdb.AppRole); err != nil {
			t.Fatal(err)
		}
		if _, err := jobs.Migrate(ctx, db.App, "river", false); err != nil {
			t.Fatal(err)
		}
		var err error
		runner, err = jobs.New(jobs.Config{
			Pool: db.App, ScraperURL: scraper.URL, FetchedBy: "api",
			Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
			Stores: func(userID string) capture.EnrichStore { return c.DB.Capture(userID) },
		})
		if err != nil {
			t.Fatal(err)
		}
		if err := runner.Start(ctx); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			stop, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = runner.Stop(stop)
		})
		c.Enqueuer = runner.As("api")
		c.MCP = memexapi.NewMCP(memexapi.MCPConfig{DB: c.DB, Enqueuer: runner.As("mcp"), Logger: c.Logger})
	})

	type content struct {
		Status, Title, Picture, Excerpt string
		FetchedBy                       string
	}
	waitFor := func(url string) content {
		t.Helper()
		deadline := time.Now().Add(20 * time.Second)
		for {
			var c content
			var meta []byte
			err := e.db.Admin.QueryRow(context.Background(), `
SELECT coalesce(content_status, ''), coalesce(title, ''), coalesce(preview_image_url, ''), coalesce(excerpt, ''), coalesce(content_meta::text, '{}')
FROM public.links WHERE url = $1 AND user_id = 'a0000000-0000-4000-8000-00000000000a'`, url).Scan(&c.Status, &c.Title, &c.Picture, &c.Excerpt, &meta)
			if err == nil && c.Status == "done" {
				var m struct {
					FetchedBy string `json:"fetched_by"`
				}
				_ = json.Unmarshal(meta, &m)
				c.FetchedBy = m.FetchedBy
				return c
			}
			if time.Now().After(deadline) {
				t.Fatalf("%s: never read (status %q, err %v)", url, c.Status, err)
			}
			time.Sleep(50 * time.Millisecond)
		}
	}

	r := e.do(t, "POST", "/api/capture", mxA, `{"url":"https://example.test/river/one"}`)
	expect(t, r, 201, `"content_status":"pending"`)
	got := waitFor("https://example.test/river/one")
	if got.Title != "[test] Fetched title" || got.Picture != "https://example.test/picture.png" ||
		got.Excerpt != "[test] What the page says." || got.FetchedBy != "api" {
		t.Fatalf("api capture: %+v", got)
	}

	out := e.call(t, mxaRW, "save_link", `{"url":"https://example.test/river/two","note":"[test] why"}`)
	if out == "" {
		t.Fatal("save_link answered nothing")
	}
	got = waitFor("https://example.test/river/two")
	if got.FetchedBy != "mcp" || got.Title != "[test] Fetched title" {
		t.Fatalf("mcp save_link: %+v", got)
	}
}
