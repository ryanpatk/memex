package jobs

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/fixtures"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
	"github.com/ryanpatk/memex/backend/internal/testdb"
)

// Synthetic links made for these tests (A's in A's Library project, B's in B's).
const (
	linkOK     = "e1000000-0000-4000-8000-000000000001"
	linkFlaky  = "e1000000-0000-4000-8000-000000000002"
	linkDown   = "e1000000-0000-4000-8000-000000000003"
	linkUnique = "e1000000-0000-4000-8000-000000000004"
	linkBOK    = "e2000000-0000-4000-8000-000000000001" // B's, same URL as linkOK
	linkNever  = "e1000000-0000-4000-8000-0000000000ff" // never existed (deleted before the read)
)

// pgStore is an EnrichStore for one user: user_id in every statement, run
// inside auth.UserTx as authenticated, so RLS backs it up.
type pgStore struct {
	tx     auth.UserTx
	userID string
}

func (s pgStore) GetLink(ctx context.Context, id string) (*capture.Link, error) {
	var out *capture.Link
	err := s.tx.Read(ctx, s.userID, func(tx pgx.Tx) error {
		var l capture.Link
		var meta []byte
		err := tx.QueryRow(ctx, `SELECT id, url, title, description, favicon_url, preview_image_url, excerpt, content_meta,
		        content_status, content_fetched_at, created_at
		   FROM public.links WHERE id = $1 AND user_id = $2`, id, s.userID).
			Scan(&l.ID, &l.URL, &l.Title, &l.Description, &l.FaviconURL, &l.PreviewImageURL, &l.Excerpt, &meta,
				&l.ContentStatus, &l.ContentFetchedAt, &l.CreatedAt)
		if err == pgx.ErrNoRows {
			return nil
		}
		if err != nil {
			return err
		}
		l.ContentMeta = meta
		out = &l
		return nil
	})
	return out, err
}

func (s pgStore) UpdateContent(ctx context.Context, id string, u capture.ContentUpdate) error {
	return s.tx.Write(ctx, s.userID, func(tx pgx.Tx) error {
		var meta []byte
		var status, fetched *string
		var excerpt *string
		if u.Patch != nil {
			b, err := json.Marshal(u.Patch.ContentMeta)
			if err != nil {
				return err
			}
			meta, status, fetched, excerpt = b, &u.Patch.ContentStatus, &u.Patch.ContentFetchedAt, u.Patch.Excerpt
		}
		_, err := tx.Exec(ctx, `UPDATE public.links SET
		    excerpt = CASE WHEN $3 THEN $4 ELSE excerpt END,
		    content_meta = CASE WHEN $3 THEN $5::jsonb ELSE content_meta END,
		    content_status = COALESCE($6, content_status),
		    content_fetched_at = COALESCE($7::timestamptz, content_fetched_at),
		    title = COALESCE($8, title),
		    description = COALESCE($9, description),
		    favicon_url = COALESCE($10, favicon_url),
		    preview_image_url = COALESCE($11, preview_image_url)
		  WHERE id = $1 AND user_id = $2`,
			id, s.userID, u.Patch != nil, excerpt, meta, status, fetched,
			u.Title, u.Description, u.FaviconURL, u.PreviewImageURL)
		return err
	})
}

type harness struct {
	db       *testdb.DB
	scraper  *httptest.Server
	hits     sync.Map // path → *int32
	storeFor sync.Map // userID → true
	runner   *Runner
}

func (h *harness) hit(path string) int32 {
	v, _ := h.hits.LoadOrStore(path, new(int32))
	return atomic.AddInt32(v.(*int32), 1)
}

func (h *harness) hitsFor(path string) int32 {
	v, ok := h.hits.Load(path)
	if !ok {
		return 0
	}
	return atomic.LoadInt32(v.(*int32))
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	h := &harness{db: testdb.New(t)}
	ctx := context.Background()

	// An admin hands River a schema; the app's login role (not a superuser,
	// not the owner of public) migrates it and runs River.
	snapshot := publicCatalog(t, h.db.Admin)
	if _, err := h.db.Admin.Exec(ctx, `CREATE SCHEMA river; GRANT USAGE, CREATE ON SCHEMA river TO `+testdb.AppRole); err != nil {
		t.Fatal(err)
	}
	plan, err := Migrate(ctx, h.db.App, "river", true)
	if err != nil {
		t.Fatalf("plan: %v", err)
	}
	res, err := Migrate(ctx, h.db.App, "river", false)
	if err != nil {
		t.Fatalf("migrate: %v", err)
	}
	if len(res.Applied) == 0 || fmt.Sprint(res.Applied) != fmt.Sprint(plan.Applied) {
		t.Fatalf("applied %v, planned %v", res.Applied, plan.Applied)
	}
	again, err := Migrate(ctx, h.db.App, "river", false)
	if err != nil || len(again.Applied) != 0 {
		t.Fatalf("second run applied %v (%v)", again.Applied, err)
	}
	if after := publicCatalog(t, h.db.Admin); after != snapshot {
		t.Fatal("River's migrations changed the public schema")
	}

	if _, err := h.db.Admin.Exec(ctx, fmt.Sprintf(`
INSERT INTO public.links (id, project_id, user_id, url, order_index) VALUES
  ('%s', 'a2000000-0000-4000-8000-000000000001', '%s', 'https://example.test/job/ok', 0),
  ('%s', 'a2000000-0000-4000-8000-000000000001', '%s', 'https://example.test/job/flaky', 0),
  ('%s', 'a2000000-0000-4000-8000-000000000001', '%s', 'https://example.test/job/down', 0),
  ('%s', 'a2000000-0000-4000-8000-000000000001', '%s', 'https://example.test/job/unique', 0),
  ('%s', 'b2000000-0000-4000-8000-000000000001', '%s', 'https://example.test/job/ok', 0)`,
		linkOK, fixtures.UserA, linkFlaky, fixtures.UserA, linkDown, fixtures.UserA, linkUnique, fixtures.UserA,
		linkBOK, fixtures.UserB)); err != nil {
		t.Fatal(err)
	}

	h.scraper = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			URL string `json:"url"`
		}
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &body)
		path := strings.TrimPrefix(body.URL, "https://example.test")
		n := h.hit(path)
		ok := func() {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprintf(w, `{"success":true,"data":{"url":%q,"title":"[test] Fetched title","excerpt":"Words the page says.","image":"https://example.test/img.png","logo":"https://example.test/icon.png","kind":"page","source":"page"}}`, body.URL)
		}
		switch {
		case r.URL.Path != "/api/scrape":
			http.NotFound(w, r)
		case path == "/job/flaky" && n == 1, path == "/job/down":
			http.Error(w, "boom", http.StatusInternalServerError)
		default:
			ok()
		}
	}))
	t.Cleanup(h.scraper.Close)

	tx := auth.UserTx{Pool: h.db.App, Role: "authenticated"}
	r, err := New(Config{
		Pool:       h.db.App,
		ScraperURL: h.scraper.URL,
		FetchedBy:  "api",
		Stores: func(userID string) capture.EnrichStore {
			h.storeFor.Store(userID, true)
			return pgStore{tx: tx, userID: userID}
		},
		Workers:       2,
		FetchCooldown: 20 * time.Millisecond,
		RetryPolicy:   fastRetry{},
		Now:           func() time.Time { return time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC) },
	})
	if err != nil {
		t.Fatal(err)
	}
	h.runner = r
	return h
}

type fastRetry struct{}

func (fastRetry) NextRetry(*rivertype.JobRow) time.Time { return time.Now().Add(30 * time.Millisecond) }

// publicCatalog fingerprints everything in public: relations, columns,
// constraints, indexes, functions, triggers, policies and privileges.
func publicCatalog(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	var out string
	err := pool.QueryRow(context.Background(), `
SELECT md5(concat_ws('|',
  (SELECT string_agg(c.relname || ':' || c.relkind || ':' || coalesce(c.relacl::text, ''), ',' ORDER BY c.relname)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'),
  (SELECT string_agg(table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, ''), ',' ORDER BY table_name, ordinal_position)
     FROM information_schema.columns WHERE table_schema = 'public'),
  (SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ',' ORDER BY conname)
     FROM pg_constraint WHERE connamespace = 'public'::regnamespace),
  (SELECT string_agg(p.proname || ':' || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  (SELECT string_agg(tgname || ':' || pg_get_triggerdef(oid), ',' ORDER BY tgname) FROM pg_trigger WHERE NOT tgisinternal
      AND tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace)),
  (SELECT string_agg(polname || ':' || coalesce(pg_get_expr(polqual, polrelid), ''), ',' ORDER BY polname) FROM pg_policy),
  (SELECT coalesce(nspacl::text, '') FROM pg_namespace WHERE nspname = 'public')))`).Scan(&out)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

type jobState struct {
	State   string
	Attempt int
	Errors  int
}

func (h *harness) waitJob(t *testing.T, linkID string, want rivertype.JobState) jobState {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	var s jobState
	for time.Now().Before(deadline) {
		err := h.db.Admin.QueryRow(context.Background(),
			`SELECT state::text, attempt, coalesce(array_length(errors, 1), 0) FROM river.river_job
			  WHERE kind = 'fetch_link_content' AND args->>'link_id' = $1 ORDER BY id DESC LIMIT 1`, linkID).
			Scan(&s.State, &s.Attempt, &s.Errors)
		if err == nil && s.State == string(want) {
			return s
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("job for %s: state %+v, want %s", linkID, s, want)
	return s
}

type linkRow struct {
	Title, Excerpt, Status, Preview, Favicon *string
	Fetched                                  pgjson.Time
	Meta                                     map[string]any
}

func (h *harness) link(t *testing.T, id string) linkRow {
	t.Helper()
	var r linkRow
	var meta []byte
	err := h.db.Admin.QueryRow(context.Background(),
		`SELECT title, excerpt, content_status, preview_image_url, favicon_url, content_fetched_at, content_meta FROM public.links WHERE id = $1`, id).
		Scan(&r.Title, &r.Excerpt, &r.Status, &r.Preview, &r.Favicon, &r.Fetched, &meta)
	if err != nil {
		t.Fatal(err)
	}
	if meta != nil {
		_ = json.Unmarshal(meta, &r.Meta)
	}
	return r
}

func str(p *string) string {
	if p == nil {
		return "<nil>"
	}
	return *p
}

func TestIntegrationFetchLinkContent(t *testing.T) {
	h := newHarness(t)
	ctx := context.Background()
	if err := h.runner.Start(ctx); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		stop, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = h.runner.Stop(stop)
	})

	enq := func(link, path string) {
		h.runner.EnqueueEnrich(ctx, fixtures.UserA, capture.EnrichJob{LinkID: link, URL: "https://example.test" + path})
	}
	enq(linkOK, "/job/ok")
	enq(linkFlaky, "/job/flaky")
	enq(linkDown, "/job/down")
	enq(linkNever, "/job/never")

	t.Run("done", func(t *testing.T) {
		s := h.waitJob(t, linkOK, rivertype.JobStateCompleted)
		if s.Attempt != 1 {
			t.Fatalf("attempts %d", s.Attempt)
		}
		r := h.link(t, linkOK)
		if str(r.Status) != "done" || str(r.Excerpt) != "Words the page says." || str(r.Title) != "[test] Fetched title" ||
			str(r.Preview) != "https://example.test/img.png" || str(r.Favicon) != "https://example.test/icon.png" {
			t.Fatalf("link after read: %+v status=%s excerpt=%s title=%s", r, str(r.Status), str(r.Excerpt), str(r.Title))
		}
		if !r.Fetched.Valid || !r.Fetched.Time.Equal(time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)) {
			t.Fatalf("content_fetched_at %v", r.Fetched)
		}
		if r.Meta["fetched_by"] != "api" || r.Meta["attempts"] != float64(1) || r.Meta["kind"] != "page" {
			t.Fatalf("content_meta %v", r.Meta)
		}
	})

	t.Run("retry then done", func(t *testing.T) {
		s := h.waitJob(t, linkFlaky, rivertype.JobStateCompleted)
		if s.Attempt != 2 || s.Errors != 1 || h.hitsFor("/job/flaky") != 2 {
			t.Fatalf("job %+v hits %d", s, h.hitsFor("/job/flaky"))
		}
		r := h.link(t, linkFlaky)
		// The failed attempt wrote nothing: the one read that counts is the answered one.
		if str(r.Status) != "done" || r.Meta["attempts"] != float64(1) {
			t.Fatalf("link %s %v", str(r.Status), r.Meta)
		}
	})

	t.Run("never answered: failed on the last attempt", func(t *testing.T) {
		s := h.waitJob(t, linkDown, rivertype.JobStateCompleted)
		if s.Attempt != MaxAttempts || h.hitsFor("/job/down") != MaxAttempts {
			t.Fatalf("job %+v hits %d", s, h.hitsFor("/job/down"))
		}
		r := h.link(t, linkDown)
		if str(r.Status) != "failed" || r.Excerpt != nil || r.Meta["attempts"] != float64(1) {
			t.Fatalf("link %s %v", str(r.Status), r.Meta)
		}
	})

	t.Run("deleted link is gone, not an error", func(t *testing.T) {
		s := h.waitJob(t, linkNever, rivertype.JobStateCompleted)
		if s.Errors != 0 {
			t.Fatalf("job %+v", s)
		}
	})

	t.Run("another user's link is never touched", func(t *testing.T) {
		r := h.link(t, linkBOK)
		if r.Status != nil || r.Excerpt != nil || r.Title != nil || r.Meta != nil {
			t.Fatalf("B's link changed: %+v", r)
		}
		h.storeFor.Range(func(k, _ any) bool {
			if k != fixtures.UserA {
				t.Fatalf("store built for %v", k)
			}
			return true
		})
		// A job naming user B but A's link id finds nothing: the store's SQL is per user.
		if err := h.runner.Enqueue(ctx, capture.EnrichJob{LinkID: linkUnique, URL: "https://example.test/job/ok"}, fixtures.UserB); err != nil {
			t.Fatal(err)
		}
		var state string
		deadline := time.Now().Add(20 * time.Second)
		for time.Now().Before(deadline) {
			_ = h.db.Admin.QueryRow(ctx, `SELECT state::text FROM river.river_job WHERE args->>'user_id' = $1 AND args->>'link_id' = $2`,
				fixtures.UserB, linkUnique).Scan(&state)
			if state == "completed" {
				break
			}
			time.Sleep(25 * time.Millisecond)
		}
		if state != "completed" {
			t.Fatalf("cross-user job state %q", state)
		}
		if r := h.link(t, linkUnique); r.Status != nil || r.Title != nil {
			t.Fatalf("A's link written by B's job: %+v", r)
		}
	})
}

func TestIntegrationUniqueEnqueue(t *testing.T) {
	h := newHarness(t) // not started: jobs stay available
	ctx := context.Background()
	job := capture.EnrichJob{LinkID: linkUnique, URL: "https://example.test/job/unique", Known: capture.KnownContent{Text: "[test] text"}}
	for i := 0; i < 3; i++ {
		if err := h.runner.Enqueue(ctx, job, fixtures.UserA); err != nil {
			t.Fatal(err)
		}
	}
	// Same link for another user is a different job.
	if err := h.runner.Enqueue(ctx, job, fixtures.UserB); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := h.db.Admin.QueryRow(ctx, `SELECT count(*) FROM river.river_job WHERE args->>'link_id' = $1`, linkUnique).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Fatalf("%d jobs, want 2", n)
	}
	var args FetchLinkContentArgs
	var raw []byte
	if err := h.db.Admin.QueryRow(ctx, `SELECT args FROM river.river_job WHERE args->>'user_id' = $1`, fixtures.UserA).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &args); err != nil || args.Known.Text != "[test] text" || args.URL != job.URL {
		t.Fatalf("stored args %s (%v)", raw, err)
	}

	// EnqueueTx: the job exists only if the transaction commits.
	other := capture.EnrichJob{LinkID: linkFlaky, URL: "https://example.test/job/flaky"}
	tx, err := h.db.App.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := h.runner.EnqueueTx(ctx, tx, other, fixtures.UserA); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	if err := h.db.Admin.QueryRow(ctx, `SELECT count(*) FROM river.river_job WHERE args->>'link_id' = $1`, linkFlaky).Scan(&n); err != nil || n != 0 {
		t.Fatalf("rolled-back enqueue left %d jobs (%v)", n, err)
	}
	if err := pgx.BeginFunc(ctx, h.db.App, func(tx pgx.Tx) error { return h.runner.EnqueueTx(ctx, tx, other, fixtures.UserA) }); err != nil {
		t.Fatal(err)
	}
	if err := h.db.Admin.QueryRow(ctx, `SELECT count(*) FROM river.river_job WHERE args->>'link_id' = $1`, linkFlaky).Scan(&n); err != nil || n != 1 {
		t.Fatalf("committed enqueue left %d jobs (%v)", n, err)
	}
	var _ river.JobArgsWithInsertOpts = FetchLinkContentArgs{}
}

// riverCatalog fingerprints schema river and the versions recorded in it.
func riverCatalog(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	var out string
	err := pool.QueryRow(context.Background(), `
SELECT concat_ws('|',
  (SELECT string_agg(c.relname || ':' || c.relkind, ',' ORDER BY c.relname)
     FROM pg_class c WHERE c.relnamespace = 'river'::regnamespace),
  (SELECT string_agg(table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, ''), ',' ORDER BY table_name, column_name)
     FROM information_schema.columns WHERE table_schema = 'river'),
  (SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ',' ORDER BY conname)
     FROM pg_constraint WHERE connamespace = 'river'::regnamespace),
  (SELECT string_agg(p.proname || ':' || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'river'::regnamespace),
  (SELECT string_agg(line || ':' || version, ',' ORDER BY line, version) FROM river.river_migration))`).Scan(&out)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// db/river/0001_river.sql (the file for review) builds exactly what the migrator builds.
func TestIntegrationReviewSQLMatchesMigrator(t *testing.T) {
	ctx := context.Background()
	viaMigrator := testdb.New(t)
	before := publicCatalog(t, viaMigrator.Admin)
	if _, err := Migrate(ctx, viaMigrator.Admin, "river", false); err != nil {
		t.Fatal(err)
	}
	if publicCatalog(t, viaMigrator.Admin) != before {
		t.Fatal("migrator changed public")
	}
	viaFile := testdb.New(t)
	sql, err := MigrationSQL("river")
	if err != nil {
		t.Fatal(err)
	}
	up := sql[strings.Index(sql, "-- +goose Up"):strings.Index(sql, "-- +goose Down")]
	// As goose runs a NO TRANSACTION file: each statement block on its own.
	for _, chunk := range strings.Split(up, "-- +goose StatementEnd") {
		chunk = strings.ReplaceAll(chunk, "-- +goose StatementBegin", "")
		if strings.TrimSpace(chunk) == "" {
			continue
		}
		if _, err := viaFile.Admin.Exec(ctx, chunk); err != nil {
			t.Fatalf("apply review SQL: %v", err)
		}
	}
	if a, b := riverCatalog(t, viaMigrator.Admin), riverCatalog(t, viaFile.Admin); a != b {
		t.Fatalf("schema river differs:\nmigrator: %s\nfile:     %s", a, b)
	}
	// And River's migrator sees nothing left to do on the file-built schema.
	res, err := Migrate(ctx, viaFile.Admin, "river", false)
	if err != nil || len(res.Applied) != 0 {
		t.Fatalf("after the file, migrator applied %v (%v)", res.Applied, err)
	}
}
