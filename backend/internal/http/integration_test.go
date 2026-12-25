package httpapi

// Integration tests: memexd's handlers over a fresh database built from the
// baseline and seeded with synthetic fixtures (internal/testdb). They skip
// unless MEMEX_TEST_DATABASE_URL names a local admin URL.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/fixtures"
	"github.com/ryanpatk/memex/backend/internal/store"
	"github.com/ryanpatk/memex/backend/internal/testdb"
)

const (
	itTokenA = "integration-token-user-a"
	itTokenB = "integration-token-user-b"
)

type itEnv struct {
	db  *testdb.DB
	srv *httptest.Server
}

func newEnv(t *testing.T) *itEnv {
	t.Helper()
	db := testdb.New(t)
	tt, err := auth.ParseTestTokens(itTokenA + "=" + fixtures.UserA + "," + itTokenB + "=" + fixtures.UserB)
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{
		DB:       auth.UserTx{Pool: db.App, Role: "authenticated"},
		Verifier: tt,
		Ready:    db.App.Ping,
		Logger:   slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	srv := httptest.NewServer(s.Handler())
	t.Cleanup(srv.Close)
	return &itEnv{db: db, srv: srv}
}

func (e *itEnv) get(t *testing.T, token, path string, out any) int {
	t.Helper()
	req, _ := http.NewRequest("GET", e.srv.URL+path, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if out != nil && resp.StatusCode == 200 {
		if err := json.Unmarshal(body, out); err != nil {
			t.Fatalf("%s: %v: %s", path, err, body)
		}
	}
	return resp.StatusCode
}

type row = map[string]any

type page struct {
	Items      []row   `json:"items"`
	NextCursor *string `json:"next_cursor"`
	Total      *int64  `json:"total"`
}

func ids(rows []row) []string {
	out := make([]string, len(rows))
	for i, r := range rows {
		out[i], _ = r["id"].(string)
	}
	return out
}

// adminIDs runs SQL as the superuser (no RLS) for the expected answer.
func (e *itEnv) adminIDs(t *testing.T, sql string, args ...any) []string {
	t.Helper()
	rows, err := e.db.Admin.Query(context.Background(), sql, args...)
	if err != nil {
		t.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return out
}

var pgTimeRE = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00:00$`)

func TestIntegrationEndpointsAreIsolated(t *testing.T) {
	e := newEnv(t)
	endpoints := []string{
		"/v1/links?limit=5000", "/v1/notes", "/v1/tasks", "/v1/jots", "/v1/saved-views", "/v1/tags", "/v1/spaces",
		"/v1/decks", "/v1/deck-links", "/v1/deck-shares", "/v1/api-tokens", "/v1/inbox-proposals", "/v1/projects",
	}
	for _, tc := range []struct {
		token, user, other string
	}{{itTokenA, fixtures.UserA, fixtures.UserB}, {itTokenB, fixtures.UserB, fixtures.UserA}} {
		for _, ep := range endpoints {
			var p page
			if code := e.get(t, tc.token, ep, &p); code != 200 {
				t.Fatalf("%s: %d", ep, code)
			}
			if len(p.Items) == 0 {
				t.Errorf("%s as %s: no rows", ep, tc.user)
			}
			raw, _ := json.Marshal(p.Items)
			if strings.Contains(string(raw), tc.other) {
				t.Errorf("%s as %s returned the other user's data", ep, tc.user)
			}
			for _, r := range p.Items {
				if u, ok := r["user_id"]; ok && u != tc.user {
					t.Errorf("%s: row of %v", ep, u)
				}
			}
		}
	}

	// Another user's rows by id: not found, never forbidden-but-there.
	for _, path := range []string{
		"/v1/links/b1000000-0000-4000-8000-000000000001", "/v1/tags/b3000000-0000-4000-8000-000000000001",
		"/v1/spaces/b4000000-0000-4000-8000-000000000001", "/v1/projects/b2000000-0000-4000-8000-000000000001",
		"/v1/decks/be000000-0000-4000-8000-000000000001/links", "/v1/links/not-a-uuid",
	} {
		if code := e.get(t, itTokenA, path, nil); code != 404 {
			t.Errorf("%s as A: %d, want 404", path, code)
		}
	}
	var spaceLinks page
	e.get(t, itTokenA, "/v1/spaces/b4000000-0000-4000-8000-000000000001/links", &spaceLinks)
	if len(spaceLinks.Items) != 0 {
		t.Errorf("A read B's space links: %v", spaceLinks.Items)
	}
	var memberships page
	e.get(t, itTokenB, "/v1/space-links", &memberships)
	if len(memberships.Items) != 1 {
		t.Errorf("B's space links: %v", memberships.Items)
	}
}

func TestIntegrationCountsAndShapes(t *testing.T) {
	e := newEnv(t)
	for token, want := range map[string]fixtures.Counts{itTokenA: fixtures.CountsA, itTokenB: fixtures.CountsB} {
		var c map[string]int
		e.get(t, token, "/v1/counts", &c)
		got := fixtures.Counts{Links: c["links"], Notes: c["notes"], Tasks: c["tasks"], OpenTasks: c["openTasks"], Jots: c["jots"], Deletions: want.Deletions}
		if got != want {
			t.Errorf("counts %v, want %+v", c, want)
		}
	}

	// Never a token hash.
	for _, ep := range []string{"/v1/api-tokens", "/v1/agent-tokens", "/v1/deck-shares"} {
		var p page
		e.get(t, itTokenA, ep, &p)
		raw, _ := json.Marshal(p)
		if strings.Contains(string(raw), "token_hash") || regexp.MustCompile(`([a-d][1-3]){32}`).Match(raw) {
			t.Errorf("%s exposes a hash: %s", ep, raw)
		}
	}

	// Links carry exactly LINK_COLUMNS + changed_at + tag + link_tags, and
	// timestamps in PostgREST's form.
	var links page
	e.get(t, itTokenA, "/v1/links?limit=5000", &links)
	wantKeys := []string{"captured_by", "captured_client", "changed_at", "content_fetched_at", "content_meta", "content_status",
		"created_at", "description", "excerpt", "favicon_url", "id", "is_super_favorite", "link_tags", "lists", "order_index",
		"pin_position", "preview_image_url", "project_id", "read_at", "source", "source_id", "tag", "tag_id", "title",
		"to_read_at", "updated_at", "url", "url_key", "user_id"}
	for _, l := range links.Items {
		keys := make([]string, 0, len(l))
		for k := range l {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		if !slices.Equal(keys, wantKeys) {
			t.Fatalf("link keys %v", keys)
		}
		for _, k := range []string{"created_at", "updated_at", "changed_at"} {
			if v, ok := l[k].(string); ok && !pgTimeRE.MatchString(v) {
				t.Errorf("%s = %q, not PostgREST's form", k, v)
			}
		}
	}
	byID := map[string]row{}
	for _, l := range links.Items {
		byID[l["id"].(string)] = l
	}
	one := byID["a1000000-0000-4000-8000-000000000001"]
	if tag, _ := one["tag"].(row); tag["name"] != "reading" {
		t.Errorf("legacy tag: %v", one["tag"])
	}
	if lts, _ := one["link_tags"].([]any); len(lts) != 2 {
		t.Errorf("link_tags: %v", one["link_tags"])
	}
	if meta, _ := byID["a1000000-0000-4000-8000-000000000008"]["content_meta"].(row); meta["kind"] != "post" {
		t.Errorf("content_meta jsonb: %v", meta)
	}

	var notes page
	e.get(t, itTokenA, "/v1/notes", &notes)
	if nt, _ := notes.Items[len(notes.Items)-1]["note_tags"].([]any); nt == nil {
		t.Errorf("note_tags missing: %v", notes.Items)
	}
	var projects page
	e.get(t, itTokenA, "/v1/projects", &projects)
	if l, _ := projects.Items[0]["links"].([]any); len(l) != 1 {
		t.Errorf("projects links(count): %v", projects.Items[0])
	}
	var usage map[string]int
	e.get(t, itTokenA, "/v1/tags/a3000000-0000-4000-8000-000000000001/usage", &usage)
	want := len(e.adminIDs(t, `SELECT id::text FROM links WHERE tag_id = 'a3000000-0000-4000-8000-000000000001'`))
	if usage["count"] != want || want == 0 {
		t.Errorf("tag usage %v, want %d", usage, want)
	}
}

// Expected orders are PostgREST's: `order=created_at.desc,id`,
// `order=changed_at.desc,id`, `order=order_index.asc,id` (NULLS FIRST under
// DESC, LAST under ASC, Postgres' defaults).
var orderSQL = map[string]string{
	"created": `ORDER BY created_at DESC, id`,
	"changed": `ORDER BY changed_at DESC, id`,
	"manual":  `ORDER BY order_index ASC, id`,
}

func TestIntegrationLinksKeysetPaging(t *testing.T) {
	e := newEnv(t)
	for order, by := range orderSQL {
		want := e.adminIDs(t, `SELECT id::text FROM links WHERE user_id = $1 `+by, fixtures.UserA)
		if len(want) != fixtures.CountsA.Links {
			t.Fatalf("fixtures: %d links", len(want))
		}
		for _, limit := range []int{1, 2, 3, 5, 7, 24, 25, 1000} {
			var got []string
			path := fmt.Sprintf("/v1/links?order=%s&limit=%d&include_total=1", order, limit)
			pages := 0
			for {
				var p page
				if code := e.get(t, itTokenA, path, &p); code != 200 {
					t.Fatalf("%s: %d", path, code)
				}
				if pages == 0 && (p.Total == nil || *p.Total != int64(len(want))) {
					t.Errorf("%s: total %v", path, p.Total)
				}
				if pages > 0 && p.Total != nil {
					t.Errorf("total sent on a later page")
				}
				got = append(got, ids(p.Items)...)
				pages++
				if p.NextCursor == nil {
					break
				}
				if len(p.Items) != limit {
					t.Errorf("%s: a non-final page of %d", path, len(p.Items))
				}
				path = fmt.Sprintf("/v1/links?order=%s&limit=%d&cursor=%s", order, limit, url.QueryEscape(*p.NextCursor))
				if pages > 100 {
					t.Fatal("paging does not end")
				}
			}
			if !slices.Equal(got, want) {
				t.Errorf("order=%s limit=%d:\n got %v\nwant %v", order, limit, got, want)
			}
		}
	}

	// A cursor is bound to its ordering.
	var p page
	e.get(t, itTokenA, "/v1/links?limit=2", &p)
	if code := e.get(t, itTokenA, "/v1/links?order=manual&cursor="+url.QueryEscape(*p.NextCursor), nil); code != 400 {
		t.Errorf("cross-order cursor: %d", code)
	}
}

func TestIntegrationLinkFiltersAndDeletions(t *testing.T) {
	e := newEnv(t)
	check := func(path, sql string, args ...any) {
		t.Helper()
		var p page
		if code := e.get(t, itTokenA, path, &p); code != 200 {
			t.Fatalf("%s: %d", path, code)
		}
		want := e.adminIDs(t, sql, args...)
		if !slices.Equal(ids(p.Items), want) {
			t.Errorf("%s:\n got %v\nwant %v", path, ids(p.Items), want)
		}
	}
	a := fixtures.UserA
	check("/v1/links?ids=a1000000-0000-4000-8000-000000000003,a1000000-0000-4000-8000-000000000001,b1000000-0000-4000-8000-000000000001",
		`SELECT id::text FROM links WHERE user_id = $1 AND id IN ('a1000000-0000-4000-8000-000000000003','a1000000-0000-4000-8000-000000000001') ORDER BY created_at DESC, id`, a)
	check("/v1/links?order=manual&tag_id=a3000000-0000-4000-8000-000000000001",
		`SELECT id::text FROM links WHERE user_id = $1 AND tag_id = 'a3000000-0000-4000-8000-000000000001' ORDER BY order_index, id`, a)
	check("/v1/links?order=manual&project_id=a2000000-0000-4000-8000-000000000002",
		`SELECT id::text FROM links WHERE user_id = $1 AND project_id = 'a2000000-0000-4000-8000-000000000002' ORDER BY order_index, id`, a)
	check("/v1/links?order=manual&project_id=b2000000-0000-4000-8000-000000000001", `SELECT id::text FROM links WHERE false`)
	check("/v1/links?ids=", `SELECT id::text FROM links WHERE false`)

	// Deltas: what changed in the later fixture transaction.
	var since string
	if err := e.db.Admin.QueryRow(context.Background(),
		`SELECT to_json(max(changed_at))#>>'{}' FROM links WHERE description = 'Edited later' AND user_id = $1`, a).Scan(&since); err != nil {
		t.Fatal(err)
	}
	check("/v1/links?order=changed&changed_since="+url.QueryEscape(since),
		`SELECT id::text FROM links WHERE user_id = $1 AND changed_at >= $2::timestamptz ORDER BY changed_at DESC, id`, a, since)
	if got := e.adminIDs(t, `SELECT id::text FROM links WHERE user_id = $1 AND changed_at >= $2::timestamptz`, a, since); len(got) != 2 {
		t.Errorf("fixtures: %d links changed later, want 2", len(got))
	}

	var dels page
	e.get(t, itTokenA, "/v1/link-deletions?since=2026-01-01T00:00:00Z", &dels)
	if len(dels.Items) != 1 || dels.Items[0]["link_id"] != fixtures.DeletedLinkA || !pgTimeRE.MatchString(dels.Items[0]["deleted_at"].(string)) {
		t.Errorf("A's tombstones: %v", dels.Items)
	}
	if _, has := dels.Items[0]["id"]; has {
		t.Error("tombstones carry only link_id and deleted_at")
	}
	e.get(t, itTokenA, "/v1/link-deletions?since=2999-01-01T00:00:00Z", &dels)
	if len(dels.Items) != 0 {
		t.Errorf("future since: %v", dels.Items)
	}
	e.get(t, itTokenB, "/v1/link-deletions", &dels)
	if len(dels.Items) != 0 {
		t.Errorf("B sees tombstones: %v", dels.Items)
	}
}

// RLS is the backstop: with the $user_id predicate taken away, a request's
// transaction still sees only its user's rows.
func TestIntegrationRLSBackstop(t *testing.T) {
	db := testdb.New(t)
	ctx := context.Background()

	var super, bypass bool
	if err := db.App.QueryRow(ctx, `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`).Scan(&super, &bypass); err != nil {
		t.Fatal(err)
	}
	if super || bypass {
		t.Fatalf("the app role must be subject to RLS (super=%v bypass=%v)", super, bypass)
	}

	countAll := func(tx pgx.Tx, table string) int {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM public.`+table).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	tables := map[string][2]int{ // A, B
		"links": {fixtures.CountsA.Links, fixtures.CountsB.Links}, "notes": {4, 1}, "tasks": {4, 1}, "self_messages": {3, 1},
		"profiles": {4, 1}, "decks": {2, 1}, "deck_links": {3, 1}, "deck_shares": {2, 1}, "api_tokens": {2, 1},
		"agent_tokens": {2, 1}, "inbox_proposals": {3, 1}, "tags": {3, 1}, "link_tags": {3, 1}, "note_tags": {1, 0},
		"task_tags": {1, 0}, "profile_links": {3, 1}, "profile_notes": {1, 0}, "profile_tasks": {1, 0}, "projects": {2, 1},
		"saved_views": {2, 1}, "link_deletions": {1, 0}, "mcp_audit_log": {1, 0},
	}
	for i, user := range []string{fixtures.UserA, fixtures.UserB} {
		for _, role := range []string{"authenticated", ""} { // SET LOCAL ROLE, and the login role as is
			ux := auth.UserTx{Pool: db.App, Role: role}
			err := ux.Read(ctx, user, func(tx pgx.Tx) error {
				for table, want := range tables {
					if got := countAll(tx, table); got != want[i] {
						t.Errorf("role %q as user %d: %s has %d rows visible, want %d", role, i, table, got, want[i])
					}
				}
				// The other user's id in the predicate: RLS still says no.
				other := fixtures.UserB
				if user == fixtures.UserB {
					other = fixtures.UserA
				}
				notes, err := store.New(tx).ListNotes(ctx, other)
				if err != nil {
					return err
				}
				if len(notes) != 0 {
					t.Errorf("RLS let user %d read the other user's notes", i)
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
		}
	}

	// No user set: nothing is visible.
	tx, err := db.App.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE authenticated"); err != nil {
		t.Fatal(err)
	}
	if n := countAll(tx, "links"); n != 0 {
		t.Errorf("with no user set, %d links are visible", n)
	}
	_ = tx.Rollback(ctx)

	// The settings end with the transaction: the next borrower of the
	// connection is nobody.
	conn, err := db.App.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	tx, _ = conn.Begin(ctx)
	_ = auth.SetUser(ctx, tx, fixtures.UserA, "authenticated")
	_ = tx.Commit(ctx)
	var uid *string
	var role string
	if err := conn.QueryRow(ctx, `SELECT app.current_user_id()::text, current_user`).Scan(&uid, &role); err != nil {
		t.Fatal(err)
	}
	if uid != nil || role != testdb.AppRole {
		t.Errorf("after commit: user %v role %s leaked to the next use of the connection", uid, role)
	}

	// The predicate alone holds when RLS is bypassed (the superuser).
	notes, err := store.New(db.Admin).ListNotes(ctx, fixtures.UserA)
	if err != nil {
		t.Fatal(err)
	}
	if len(notes) != fixtures.CountsA.Notes {
		t.Errorf("predicate alone: %d notes, want %d", len(notes), fixtures.CountsA.Notes)
	}

	// Reads are read-only.
	err = auth.UserTx{Pool: db.App, Role: "authenticated"}.Read(ctx, fixtures.UserA, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `UPDATE public.notes SET body = 'x'`)
		return err
	})
	if err == nil || !strings.Contains(err.Error(), "read-only") {
		t.Errorf("a write inside Read: %v", err)
	}
}
