package httpapi

// Integration tests for the /v1 writes: every endpoint and a read-back, the
// cross-user cases, idempotent creates, tombstones, and the RLS backstop
// under the queries' own predicates. All data is synthetic ([test] …).

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/fixtures"
)

const (
	linkA1  = "a1000000-0000-4000-8000-000000000001"
	linkA2  = "a1000000-0000-4000-8000-000000000002"
	linkA3  = "a1000000-0000-4000-8000-000000000003"
	linkA9  = "a1000000-0000-4000-8000-000000000009"
	linkB1  = "b1000000-0000-4000-8000-000000000001"
	tagA1   = "a3000000-0000-4000-8000-000000000001"
	tagA2   = "a3000000-0000-4000-8000-000000000002"
	tagB1   = "b3000000-0000-4000-8000-000000000001"
	spaceA1 = "a4000000-0000-4000-8000-000000000001"
	spaceA3 = "a4000000-0000-4000-8000-000000000003"
	spaceB1 = "b4000000-0000-4000-8000-000000000001"
	noteA1  = "a6000000-0000-4000-8000-000000000001"
	noteB1  = "b6000000-0000-4000-8000-000000000001"
	taskA1  = "a8000000-0000-4000-8000-000000000001"
	taskB1  = "b8000000-0000-4000-8000-000000000001"
	jotA1   = "aa000000-0000-4000-8000-000000000001"
	jotB1   = "ba000000-0000-4000-8000-000000000001"
	deckA1  = "ae000000-0000-4000-8000-000000000001"
	deckB1  = "be000000-0000-4000-8000-000000000001"
	shareA1 = "a0100000-0000-4000-8000-000000000001"
	shareB1 = "b0100000-0000-4000-8000-000000000001"
	viewA1  = "a0200000-0000-4000-8000-000000000001"
	viewB1  = "b0200000-0000-4000-8000-000000000001"
	apiA1   = "a0300000-0000-4000-8000-000000000001"
	apiB1   = "b0300000-0000-4000-8000-000000000001"
	agentA1 = "a0400000-0000-4000-8000-000000000001"
	agentB1 = "b0400000-0000-4000-8000-000000000001"
	propA1  = "a0500000-0000-4000-8000-000000000001"
	propA3  = "a0500000-0000-4000-8000-000000000003"
	propB1  = "b0500000-0000-4000-8000-000000000001"
	projA1  = "a2000000-0000-4000-8000-000000000001"
	projB1  = "b2000000-0000-4000-8000-000000000001"
	newID1  = "c0000000-0000-4000-8000-000000000001"
	newID2  = "c0000000-0000-4000-8000-000000000002"
	newID3  = "c0000000-0000-4000-8000-000000000003"
)

type reply struct {
	status int
	body   []byte
	header http.Header
}

func (r reply) row(t *testing.T) row {
	t.Helper()
	var out row
	if err := json.Unmarshal(r.body, &out); err != nil {
		t.Fatalf("%v: %s", err, r.body)
	}
	return out
}

func (r reply) code(t *testing.T) string {
	t.Helper()
	var out errorBody
	if err := json.Unmarshal(r.body, &out); err != nil {
		t.Fatalf("%v: %s", err, r.body)
	}
	if out.RequestID == "" {
		t.Errorf("error without a request id: %s", r.body)
	}
	return out.Error.Code
}

func (e *itEnv) send(t *testing.T, token, method, path string, body any) reply {
	t.Helper()
	var rd io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		rd = strings.NewReader(b)
	default:
		raw, err := json.Marshal(b)
		if err != nil {
			t.Fatal(err)
		}
		rd = bytes.NewReader(raw)
	}
	req, _ := http.NewRequest(method, e.srv.URL+path, rd)
	req.Header.Set("Authorization", "Bearer "+token)
	if rd != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return reply{resp.StatusCode, raw, resp.Header}
}

func (e *itEnv) expect(t *testing.T, token, method, path string, body any, status int) reply {
	t.Helper()
	r := e.send(t, token, method, path, body)
	if r.status != status {
		t.Fatalf("%s %s = %d, want %d: %s", method, path, r.status, status, r.body)
	}
	return r
}

// one runs a query as the superuser and returns its single value.
func one[T any](t *testing.T, e *itEnv, sql string, args ...any) T {
	t.Helper()
	var v T
	if err := e.db.Admin.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return v
}

func TestIntegrationLinkWrites(t *testing.T) {
	e := newEnv(t)
	A, B := itTokenA, itTokenB

	// Create: on top of the Library's order, 201, row shaped like a read.
	top := one[int32](t, e, `SELECT min(order_index) FROM links WHERE user_id = $1 AND project_id = $2`, fixtures.UserA, projA1)
	r := e.expect(t, A, "POST", "/v1/links", row{"id": newID1, "url": "https://example.com/[test]-new", "title": "[test] new", "lists": []string{"x"}, "content_meta": row{"k": 1}}, 201)
	got := r.row(t)
	if got["id"] != newID1 || got["user_id"] != fixtures.UserA || got["project_id"] != projA1 || got["order_index"] != float64(top-1) {
		t.Fatalf("created link: %v", got)
	}
	for _, k := range []string{"created_at", "updated_at", "changed_at", "hg_saved_at"} {
		if s, _ := got[k].(string); !pgTimeRE.MatchString(s) {
			t.Errorf("%s = %v, not a PostgREST time", k, got[k])
		}
	}
	var read row
	if e.get(t, A, "/v1/links/"+newID1, &read); read["title"] != "[test] new" {
		t.Fatalf("read back: %v", read)
	}

	// The same id again: the row already saved, 200, unchanged.
	r = e.expect(t, A, "POST", "/v1/links", row{"id": newID1, "url": "https://example.com/other", "title": "[test] retry"}, 200)
	if r.row(t)["title"] != "[test] new" {
		t.Fatalf("retry replaced the row: %s", r.body)
	}
	// Someone else's id: a unique violation, nothing about their row.
	r = e.expect(t, B, "POST", "/v1/links", row{"id": newID1, "url": "https://example.com/b"}, 409)
	if c := r.code(t); c != "23505" {
		t.Fatalf("code %s", c)
	}
	// A given project and order are kept; strict bodies.
	e.expect(t, A, "POST", "/v1/links", row{"url": "https://example.com/p", "project_id": "a2000000-0000-4000-8000-000000000002", "order_index": 7}, 201)
	e.expect(t, A, "POST", "/v1/links", row{"url": "https://example.com/x", "user_id": fixtures.UserB}, 400)
	e.expect(t, A, "POST", "/v1/links", row{"title": "no url"}, 400)
	e.expect(t, A, "POST", "/v1/links", row{"url": "u", "id": "not-a-uuid"}, 400)
	e.expect(t, A, "POST", "/v1/links", `{"url": "u"} {}`, 400)
	if r := e.send(t, A, "POST", "/v1/links", strings.Repeat(" ", maxBody+1)); r.status != 413 {
		t.Fatalf("oversize body = %d", r.status)
	}
	// Another user's project: the same-owner trigger refuses it.
	if r := e.expect(t, A, "POST", "/v1/links", row{"url": "https://example.com/y", "project_id": projB1}, 403); r.code(t) != "42501" {
		t.Fatalf("code %s", r.body)
	}

	// Update: presence-aware, null clears, unknown keys refused.
	r = e.expect(t, A, "PATCH", "/v1/links/"+newID1, row{"title": "[test] renamed", "description": nil, "to_read_at": "2026-12-01T00:00:00Z", "content_meta": nil}, 200)
	got = r.row(t)
	if got["title"] != "[test] renamed" || got["description"] != nil || got["url"] != "https://example.com/[test]-new" || got["content_meta"] != nil || got["to_read_at"] != "2026-12-01T00:00:00+00:00" {
		t.Fatalf("patched: %v", got)
	}
	e.expect(t, A, "PATCH", "/v1/links/"+newID1, row{"user_id": fixtures.UserB}, 400)
	e.expect(t, A, "PATCH", "/v1/links/"+newID1, row{"id": newID2}, 400)
	e.expect(t, A, "PATCH", "/v1/links/"+newID1, row{"order_index": "one"}, 400)
	if e.expect(t, A, "PATCH", "/v1/links/"+newID1, row{}, 200).row(t)["title"] != "[test] renamed" {
		t.Fatal("empty patch")
	}
	e.expect(t, B, "PATCH", "/v1/links/"+newID1, row{"title": "[test] hijack"}, 404)
	e.expect(t, A, "PATCH", "/v1/links/"+newID3, row{"title": "x"}, 404)
	e.expect(t, A, "PATCH", "/v1/links/nope", row{"title": "x"}, 404)
	if one[string](t, e, `SELECT title FROM links WHERE id = $1`, newID1) != "[test] renamed" {
		t.Fatal("B's patch landed")
	}

	// Reorder.
	e.expect(t, A, "POST", "/v1/links/reorder", row{"links": []row{{"id": linkA1, "order_index": 40}, {"id": linkA2, "order_index": 41}, {"id": linkB1, "order_index": 99}}}, 204)
	if one[int32](t, e, `SELECT order_index FROM links WHERE id = $1`, linkA2) != 41 || one[int32](t, e, `SELECT order_index FROM links WHERE id = $1`, linkB1) == 99 {
		t.Fatal("reorder")
	}

	// Tags: replace, first becomes the single tag; foreign tags refused.
	e.expect(t, A, "PUT", "/v1/links/"+newID1+"/tags", row{"tag_ids": []string{tagA2, tagA1}}, 204)
	if n := one[int64](t, e, `SELECT count(*) FROM link_tags WHERE link_id = $1`, newID1); n != 2 {
		t.Fatalf("link_tags %d", n)
	}
	if one[string](t, e, `SELECT tag_id::text FROM links WHERE id = $1`, newID1) != tagA2 {
		t.Fatal("single tag")
	}
	e.expect(t, A, "PUT", "/v1/links/"+newID1+"/tags", row{"tag_ids": []string{tagB1}}, 404)
	e.expect(t, B, "PUT", "/v1/links/"+newID1+"/tags", row{"tag_ids": []string{}}, 404)
	e.expect(t, A, "PUT", "/v1/links/"+newID1+"/tags", row{"tag_ids": []string{}}, 204)
	if n := one[int64](t, e, `SELECT count(*) FROM link_tags WHERE link_id = $1`, newID1); n != 0 {
		t.Fatalf("link_tags %d", n)
	}
	if one[*string](t, e, `SELECT tag_id::text FROM links WHERE id = $1`, newID1) != nil {
		t.Fatal("single tag not cleared")
	}

	// Batch: rows need ids; existing rows are left alone; Library default.
	e.expect(t, A, "POST", "/v1/links/batch", row{"rows": []row{{"url": "https://example.com/noid"}}}, 400)
	e.expect(t, A, "POST", "/v1/links/batch", row{"rows": []row{
		{"id": newID2, "url": "https://example.com/b1", "source": "x", "source_id": "[test]-1"},
		{"id": newID1, "url": "https://example.com/ignored"},
	}}, 204)
	if one[string](t, e, `SELECT project_id::text FROM links WHERE id = $1`, newID2) != projA1 || one[string](t, e, `SELECT url FROM links WHERE id = $1`, newID1) != "https://example.com/[test]-new" {
		t.Fatal("batch")
	}
	e.expect(t, B, "POST", "/v1/links/batch", row{"rows": []row{{"id": newID2, "url": "https://example.com/b"}}}, 204)
	if one[string](t, e, `SELECT user_id::text FROM links WHERE id = $1`, newID2) != fixtures.UserA {
		t.Fatal("B took A's id")
	}
	// The (user, source, source_id) key is a 409 with its code.
	if r := e.expect(t, A, "POST", "/v1/links", row{"url": "https://example.com/dup", "source": "x", "source_id": "[test]-1"}, 409); r.code(t) != "23505" {
		t.Fatal(string(r.body))
	}

	// Delete: a tombstone; B can't; deleting nothing is still 204.
	e.expect(t, B, "DELETE", "/v1/links/"+newID1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM links WHERE id = $1`, newID1) != 1 {
		t.Fatal("B deleted A's link")
	}
	e.expect(t, A, "DELETE", "/v1/links/"+newID1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM links WHERE id = $1`, newID1) != 0 || one[int64](t, e, `SELECT count(*) FROM link_deletions WHERE link_id = $1 AND user_id = $2`, newID1, fixtures.UserA) != 1 {
		t.Fatal("no tombstone")
	}
	var dels page
	e.get(t, A, "/v1/link-deletions", &dels)
	if len(dels.Items) != 2 || !slices.ContainsFunc(dels.Items, func(d row) bool { return d["link_id"] == newID1 }) {
		t.Fatalf("deletions read back: %v", dels.Items)
	}
	e.expect(t, A, "DELETE", "/v1/links/"+newID1, nil, 204)
}

func TestIntegrationItemWrites(t *testing.T) {
	e := newEnv(t)
	A, B := itTokenA, itTokenB

	// Notes.
	n := e.expect(t, A, "POST", "/v1/notes", row{"id": newID1, "title": "[test] n"}, 201).row(t)
	if n["body"] != "" || n["order_index"] != float64(0) || n["user_id"] != fixtures.UserA {
		t.Fatalf("note %v", n)
	}
	e.expect(t, A, "POST", "/v1/notes", row{"id": newID1, "title": "[test] again"}, 200)
	e.expect(t, B, "POST", "/v1/notes", row{"id": newID1}, 409)
	if e.expect(t, A, "PATCH", "/v1/notes/"+newID1, row{"body": "[test] body"}, 200).row(t)["title"] != "[test] n" {
		t.Fatal("note patch")
	}
	e.expect(t, B, "PATCH", "/v1/notes/"+noteA1, row{"body": "x"}, 404)
	e.expect(t, A, "PUT", "/v1/notes/"+newID1+"/tags", row{"tag_ids": []string{tagA1, tagA1}}, 204)
	e.expect(t, A, "PUT", "/v1/notes/"+noteB1+"/tags", row{"tag_ids": []string{tagA1}}, 404)
	e.expect(t, A, "PUT", "/v1/notes/"+newID1+"/tags", row{"tag_ids": []string{tagB1}}, 404)
	var notes page
	e.get(t, A, "/v1/notes", &notes)
	found := false
	for _, it := range notes.Items {
		if it["id"] == newID1 {
			found = true
			if tags, _ := it["note_tags"].([]any); len(tags) != 1 {
				t.Fatalf("note tags %v", it["note_tags"])
			}
		}
	}
	if !found {
		t.Fatal("note not read back")
	}
	e.expect(t, A, "PUT", "/v1/notes/"+newID1+"/tags", row{}, 400)
	e.expect(t, B, "DELETE", "/v1/notes/"+newID1, nil, 204)
	e.expect(t, A, "DELETE", "/v1/notes/"+newID1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM notes WHERE id = $1`, newID1) != 0 {
		t.Fatal("note delete")
	}

	// Tasks: on top of the order unless one is given.
	top := one[int32](t, e, `SELECT coalesce(min(order_index), 1) FROM tasks WHERE user_id = $1`, fixtures.UserA)
	tk := e.expect(t, A, "POST", "/v1/tasks", row{"id": newID2, "title": "[test] t", "due_date": "2026-12-31"}, 201).row(t)
	if tk["order_index"] != float64(top-1) || tk["due_date"] != "2026-12-31" || tk["is_done"] != false {
		t.Fatalf("task %v", tk)
	}
	if e.expect(t, A, "POST", "/v1/tasks", row{"title": "[test] t2", "order_index": 9}, 201).row(t)["order_index"] != float64(9) {
		t.Fatal("given order")
	}
	e.expect(t, A, "POST", "/v1/tasks", row{"detail": "no title"}, 400)
	tk = e.expect(t, A, "PATCH", "/v1/tasks/"+newID2, row{"is_done": true, "due_date": nil}, 200).row(t)
	if tk["is_done"] != true || tk["due_date"] != nil {
		t.Fatalf("task patch %v", tk)
	}
	e.expect(t, A, "PATCH", "/v1/tasks/"+newID2, row{"title": nil}, 400) // NOT NULL: 23502
	e.expect(t, B, "PATCH", "/v1/tasks/"+taskA1, row{"is_done": true}, 404)
	e.expect(t, A, "PUT", "/v1/tasks/"+newID2+"/tags", row{"tag_ids": []string{tagA2}}, 204)
	e.expect(t, A, "PUT", "/v1/tasks/"+taskB1+"/tags", row{"tag_ids": []string{}}, 404)
	e.expect(t, A, "DELETE", "/v1/tasks/"+newID2, nil, 204)

	// Tags: delete detaches from links (single tag and link_tags).
	tag := e.expect(t, A, "POST", "/v1/tags", row{"name": "[test] tag", "color": "#123456"}, 201).row(t)
	tagID := tag["id"].(string)
	if e.expect(t, A, "PATCH", "/v1/tags/"+tagID, row{"name": "[test] tag2"}, 200).row(t)["color"] != "#123456" {
		t.Fatal("tag patch")
	}
	e.expect(t, B, "PATCH", "/v1/tags/"+tagID, row{"name": "x"}, 404)
	e.expect(t, A, "PUT", "/v1/links/"+linkA9+"/tags", row{"tag_ids": []string{tagID}}, 204)
	e.expect(t, B, "DELETE", "/v1/tags/"+tagID, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM tags WHERE id = $1`, tagID) != 1 {
		t.Fatal("B deleted A's tag")
	}
	e.expect(t, A, "DELETE", "/v1/tags/"+tagID, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM link_tags WHERE tag_id = $1`, tagID) != 0 || one[*string](t, e, `SELECT tag_id::text FROM links WHERE id = $1`, linkA9) != nil {
		t.Fatal("tag not detached")
	}

	// Jots: only body and profile_id change.
	j := e.expect(t, A, "POST", "/v1/jots", row{"id": newID3, "body": "[test] jot", "profile_id": spaceA1, "created_at": "2026-12-20T10:00:00Z"}, 201).row(t)
	if j["profile_id"] != spaceA1 || j["created_at"] != "2026-12-20T10:00:00+00:00" {
		t.Fatalf("jot %v", j)
	}
	e.expect(t, A, "POST", "/v1/jots", row{"id": newID3, "body": "[test] again", "profile_id": nil}, 200)
	e.expect(t, A, "POST", "/v1/jots", row{"body": "[test] in B's space", "profile_id": spaceB1}, 403)
	j = e.expect(t, A, "PATCH", "/v1/jots/"+newID3, row{"profile_id": nil, "body": "[test] moved"}, 200).row(t)
	if j["profile_id"] != nil || j["body"] != "[test] moved" {
		t.Fatalf("jot patch %v", j)
	}
	e.expect(t, A, "PATCH", "/v1/jots/"+newID3, row{"created_at": "2020-01-01T00:00:00Z"}, 400)
	e.expect(t, B, "PATCH", "/v1/jots/"+jotA1, row{"body": "x"}, 404)
	e.expect(t, A, "DELETE", "/v1/jots/"+jotB1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM self_messages WHERE id = $1`, jotB1) != 1 {
		t.Fatal("A deleted B's jot")
	}
	e.expect(t, A, "DELETE", "/v1/jots/"+newID3, nil, 204)

	// Saved views.
	v := e.expect(t, A, "POST", "/v1/saved-views", row{"name": "[test] v", "definition": row{"layout": "grid"}}, 201).row(t)
	vid := v["id"].(string)
	if v["position"] != float64(0) {
		t.Fatalf("view %v", v)
	}
	e.expect(t, A, "POST", "/v1/saved-views", row{"name": "[test] v"}, 400)
	if e.expect(t, A, "PATCH", "/v1/saved-views/"+vid, row{"definition": row{"layout": "list"}, "position": 3}, 200).row(t)["position"] != float64(3) {
		t.Fatal("view patch")
	}
	e.expect(t, B, "PATCH", "/v1/saved-views/"+viewA1, row{"name": "x"}, 404)
	e.expect(t, A, "DELETE", "/v1/saved-views/"+vid, nil, 204)
	e.expect(t, A, "DELETE", "/v1/saved-views/"+viewB1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM saved_views WHERE id = $1`, viewB1) != 1 {
		t.Fatal("A deleted B's view")
	}

	// Projects (legacy).
	p := e.expect(t, A, "POST", "/v1/projects", row{"name": "[test] p"}, 201).row(t)
	pid := p["id"].(string)
	if p["is_starred"] != false {
		t.Fatalf("project %v", p)
	}
	e.expect(t, A, "PATCH", "/v1/projects/"+pid, row{"is_starred": true}, 200)
	e.expect(t, B, "PATCH", "/v1/projects/"+projA1, row{"name": "x"}, 404)
	e.expect(t, A, "DELETE", "/v1/projects/"+pid, nil, 204)
	e.expect(t, A, "DELETE", "/v1/projects/"+projB1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM projects WHERE id = $1`, projB1) != 1 {
		t.Fatal("A deleted B's project")
	}
}

func TestIntegrationSpaceWrites(t *testing.T) {
	e := newEnv(t)
	A, B := itTokenA, itTokenB

	s := e.expect(t, A, "POST", "/v1/spaces", row{"id": newID1, "name": "[test] space", "color": "#abcdef"}, 201).row(t)
	if s["hidden"] != false {
		t.Fatalf("space %v", s)
	}
	e.expect(t, A, "POST", "/v1/spaces", row{"id": newID1, "name": "[test] again"}, 200)
	e.expect(t, A, "PATCH", "/v1/spaces/"+newID1, row{"hidden": true, "position": 4}, 200)
	e.expect(t, B, "PATCH", "/v1/spaces/"+spaceA1, row{"name": "x"}, 404)

	// Links in a space: after the last, skipping ones already in it.
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA1+"/links", row{"link_ids": []string{linkA9, linkA3, linkA2, linkA9}}, 204)
	got := e.adminIDs(t, `SELECT link_id::text || ':' || order_index FROM profile_links WHERE profile_id = $1 ORDER BY order_index, link_id`, spaceA1)
	want := []string{"a1000000-0000-4000-8000-000000000001:0", "a1000000-0000-4000-8000-000000000003:1", linkA9 + ":2", linkA2 + ":3"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("space links %v", got)
	}
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA1+"/links", row{"link_ids": []string{}}, 204)
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA1+"/links", row{"link_ids": []string{linkB1}}, 404)
	e.expect(t, A, "POST", "/v1/spaces/"+spaceB1+"/links", row{"link_ids": []string{linkA1}}, 404)
	e.expect(t, B, "POST", "/v1/spaces/"+spaceA1+"/links", row{"link_ids": []string{linkB1}}, 404)
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA1+"/links", row{"ids": []string{linkA1}}, 400)

	// Pin: pin_position kept unless sent.
	e.expect(t, A, "PATCH", "/v1/spaces/"+spaceA1+"/links/"+linkA9+"/pin", row{"is_super_favorite": true, "pin_position": 2}, 204)
	e.expect(t, A, "PATCH", "/v1/spaces/"+spaceA1+"/links/"+linkA9+"/pin", row{"is_super_favorite": false}, 204)
	if one[int32](t, e, `SELECT pin_position FROM profile_links WHERE profile_id = $1 AND link_id = $2`, spaceA1, linkA9) != 2 {
		t.Fatal("pin_position changed")
	}
	e.expect(t, B, "PATCH", "/v1/spaces/"+spaceA1+"/links/"+linkA9+"/pin", row{"is_super_favorite": true}, 204)
	if one[bool](t, e, `SELECT is_super_favorite FROM profile_links WHERE profile_id = $1 AND link_id = $2`, spaceA1, linkA9) {
		t.Fatal("B pinned A's link")
	}
	e.expect(t, A, "PATCH", "/v1/spaces/"+spaceA1+"/links/"+linkA9+"/pin", row{}, 400)

	e.expect(t, B, "DELETE", "/v1/spaces/"+spaceA1+"/links/"+linkA9, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM profile_links WHERE profile_id = $1 AND link_id = $2`, spaceA1, linkA9) != 1 {
		t.Fatal("B removed A's membership")
	}
	e.expect(t, A, "DELETE", "/v1/spaces/"+spaceA1+"/links/"+linkA9, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM profile_links WHERE profile_id = $1 AND link_id = $2`, spaceA1, linkA9) != 0 {
		t.Fatal("remove")
	}

	// Notes and tasks.
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA3+"/notes", row{"note_ids": []string{noteA1}}, 204)
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA3+"/notes", row{"note_ids": []string{noteB1}}, 404)
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA3+"/tasks", row{"task_ids": []string{taskA1}}, 204)
	e.expect(t, A, "POST", "/v1/spaces/"+spaceA3+"/tasks", row{"task_ids": []string{taskB1}}, 404)
	var mem page
	e.get(t, A, "/v1/space-notes", &mem)
	if len(mem.Items) != 2 {
		t.Fatalf("space notes %v", mem.Items)
	}
	e.expect(t, A, "DELETE", "/v1/spaces/"+spaceA3+"/notes/"+noteA1, nil, 204)
	e.expect(t, A, "DELETE", "/v1/spaces/"+spaceA3+"/tasks/"+taskA1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM profile_notes WHERE profile_id = $1`, spaceA3)+one[int64](t, e, `SELECT count(*) FROM profile_tasks WHERE profile_id = $1`, spaceA3) != 0 {
		t.Fatal("remove note/task")
	}

	e.expect(t, A, "DELETE", "/v1/spaces/"+spaceB1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM profiles WHERE id = $1`, spaceB1) != 1 {
		t.Fatal("A deleted B's space")
	}
	e.expect(t, A, "DELETE", "/v1/spaces/"+newID1, nil, 204)
}

func TestIntegrationDeckWrites(t *testing.T) {
	e := newEnv(t)
	A, B := itTokenA, itTokenB

	d := e.expect(t, A, "POST", "/v1/decks", row{"id": newID1, "name": "[test] deck", "created_at": "2026-12-01T00:00:00Z"}, 201).row(t)
	if d["kind"] != "manual" || d["created_at"] != "2026-12-01T00:00:00+00:00" || d["updated_at"] != d["created_at"] {
		t.Fatalf("deck %v", d)
	}
	if layout, _ := d["layout"].(map[string]any); layout == nil || len(layout) != 0 {
		t.Fatalf("layout %v", d["layout"])
	}
	if _, ok := d["token_hash"]; ok {
		t.Fatal("deck row has extra columns")
	}
	e.expect(t, A, "POST", "/v1/decks", row{"id": newID1, "name": "[test] again"}, 200)
	e.expect(t, B, "POST", "/v1/decks", row{"id": newID1, "name": "[test] b"}, 409)
	if k := e.expect(t, A, "POST", "/v1/decks", row{"name": "[test] smart", "query": row{"words": []string{"ramen"}}}, 201).row(t)["kind"]; k != "smart" {
		t.Fatalf("kind %v", k)
	}

	// kind follows query; last_opened_at alone keeps updated_at.
	d = e.expect(t, A, "PATCH", "/v1/decks/"+newID1, row{"query": row{"sites": []string{"example.com"}}, "kind": "manual"}, 200).row(t)
	if d["kind"] != "smart" {
		t.Fatalf("kind %v", d["kind"])
	}
	before := d["updated_at"]
	d = e.expect(t, A, "PATCH", "/v1/decks/"+newID1, row{"last_opened_at": "2026-12-24T00:00:00Z"}, 200).row(t)
	if d["updated_at"] != before || d["last_opened_at"] != "2026-12-24T00:00:00+00:00" {
		t.Fatalf("last opened %v", d)
	}
	if e.expect(t, A, "PATCH", "/v1/decks/"+newID1, row{"query": nil}, 200).row(t)["kind"] != "manual" {
		t.Fatal("null query")
	}
	e.expect(t, A, "PATCH", "/v1/decks/"+newID1, row{"kind": "other"}, 400) // check constraint
	e.expect(t, B, "PATCH", "/v1/decks/"+deckA1, row{"name": "x"}, 404)
	e.expect(t, A, "PATCH", "/v1/decks/"+newID1, row{"space_id": spaceB1}, 403)

	// Deck links: duplicates ignored, foreign deck 404, foreign link 403.
	e.expect(t, A, "POST", "/v1/decks/"+newID1+"/links", row{"rows": []row{
		{"id": newID2, "link_id": linkA1, "position": 1},
		{"link_id": linkA2, "position": 2, "hidden": true},
	}}, 204)
	e.expect(t, A, "POST", "/v1/decks/"+newID1+"/links", row{"rows": []row{{"link_id": linkA1, "position": 9}}}, 204)
	if one[int32](t, e, `SELECT position FROM deck_links WHERE deck_id = $1 AND link_id = $2`, newID1, linkA1) != 1 ||
		one[string](t, e, `SELECT id::text FROM deck_links WHERE deck_id = $1 AND link_id = $2`, newID1, linkA1) != newID2 ||
		!one[bool](t, e, `SELECT hidden FROM deck_links WHERE deck_id = $1 AND link_id = $2`, newID1, linkA2) {
		t.Fatal("deck links")
	}
	e.expect(t, B, "POST", "/v1/decks/"+newID1+"/links", row{"rows": []row{{"link_id": linkB1, "position": 1}}}, 404)
	if r := e.expect(t, A, "POST", "/v1/decks/"+newID1+"/links", row{"rows": []row{{"link_id": linkB1, "position": 3}}}, 403); r.code(t) != "42501" {
		t.Fatal(string(r.body))
	}
	e.expect(t, A, "POST", "/v1/decks/"+newID1+"/links", row{"rows": []row{{"link_id": linkA3}}}, 400)

	e.expect(t, A, "PATCH", "/v1/decks/"+newID1+"/links", row{"moves": []row{{"link_id": linkA1, "position": 5}, {"link_id": linkA2, "position": 4, "hidden": false}}}, 204)
	if one[int32](t, e, `SELECT position FROM deck_links WHERE deck_id = $1 AND link_id = $2`, newID1, linkA1) != 5 ||
		one[bool](t, e, `SELECT hidden FROM deck_links WHERE deck_id = $1 AND link_id = $2`, newID1, linkA2) {
		t.Fatal("reorder")
	}
	e.expect(t, B, "PATCH", "/v1/decks/"+newID1+"/links", row{"moves": []row{{"link_id": linkA1, "position": 50}}}, 204)
	if one[int32](t, e, `SELECT position FROM deck_links WHERE deck_id = $1 AND link_id = $2`, newID1, linkA1) != 5 {
		t.Fatal("B moved A's deck link")
	}
	var dl page
	e.get(t, A, "/v1/decks/"+newID1+"/links", &dl)
	if len(dl.Items) != 2 {
		t.Fatalf("deck links read back %v", dl.Items)
	}
	e.expect(t, B, "DELETE", "/v1/decks/"+newID1+"/links/"+linkA1, nil, 204)
	e.expect(t, A, "DELETE", "/v1/decks/"+newID1+"/links/"+linkA1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM deck_links WHERE deck_id = $1`, newID1) != 1 {
		t.Fatal("remove deck link")
	}

	// Shares: revoke once, keep the first time; B can't.
	e.expect(t, B, "POST", "/v1/deck-shares/"+shareA1+"/revoke", nil, 204)
	if one[*string](t, e, `SELECT revoked_at::text FROM deck_shares WHERE id = $1`, shareA1) != nil {
		t.Fatal("B revoked A's share")
	}
	e.expect(t, A, "POST", "/v1/deck-shares/"+shareA1+"/revoke", nil, 204)
	first := one[string](t, e, `SELECT revoked_at::text FROM deck_shares WHERE id = $1`, shareA1)
	e.expect(t, A, "POST", "/v1/deck-shares/"+shareA1+"/revoke", nil, 204)
	if one[string](t, e, `SELECT revoked_at::text FROM deck_shares WHERE id = $1`, shareA1) != first {
		t.Fatal("revoked twice")
	}
	e.expect(t, A, "POST", "/v1/deck-shares/"+shareB1+"/revoke", nil, 204)
	if one[*string](t, e, `SELECT revoked_at::text FROM deck_shares WHERE id = $1`, shareB1) != nil {
		t.Fatal("A revoked B's share")
	}

	e.expect(t, A, "DELETE", "/v1/decks/"+deckB1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM decks WHERE id = $1`, deckB1) != 1 {
		t.Fatal("A deleted B's deck")
	}
	e.expect(t, A, "DELETE", "/v1/decks/"+newID1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM decks WHERE id = $1`, newID1) != 0 {
		t.Fatal("deck delete")
	}
}

func TestIntegrationTokenAndProposalWrites(t *testing.T) {
	e := newEnv(t)
	A, B := itTokenA, itTokenB

	tok := e.expect(t, A, "POST", "/v1/api-tokens", row{"name": "[test] new", "token_hash": strings.Repeat("e1", 32)}, 201)
	if strings.Contains(string(tok.body), "token_hash") || strings.Contains(string(tok.body), "e1e1") {
		t.Fatalf("token hash returned: %s", tok.body)
	}
	tid := tok.row(t)["id"].(string)
	e.expect(t, A, "POST", "/v1/api-tokens", row{"name": "[test] no hash"}, 400)
	e.expect(t, B, "DELETE", "/v1/api-tokens/"+tid, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM api_tokens WHERE id = $1`, tid) != 1 {
		t.Fatal("B deleted A's token")
	}
	e.expect(t, A, "DELETE", "/v1/api-tokens/"+tid, nil, 204)
	e.expect(t, A, "DELETE", "/v1/api-tokens/"+apiB1, nil, 204)
	if one[int64](t, e, `SELECT count(*) FROM api_tokens WHERE id IN ($1, $2)`, tid, apiB1) != 1 {
		t.Fatal("api token delete")
	}
	_ = apiA1

	e.expect(t, A, "POST", "/v1/agent-tokens/"+agentB1+"/revoke", nil, 204)
	if one[*string](t, e, `SELECT revoked_at::text FROM agent_tokens WHERE id = $1`, agentB1) != nil {
		t.Fatal("A revoked B's agent token")
	}
	e.expect(t, A, "POST", "/v1/agent-tokens/"+agentA1+"/revoke", nil, 204)
	if one[*string](t, e, `SELECT revoked_at::text FROM agent_tokens WHERE id = $1`, agentA1) == nil {
		t.Fatal("revoke")
	}
	var count struct{ Count int64 }
	r := e.expect(t, B, "POST", "/v1/agent-tokens/revoke-all", nil, 200)
	if json.Unmarshal(r.body, &count); count.Count != 1 {
		t.Fatalf("revoke-all %s", r.body)
	}
	r = e.expect(t, B, "POST", "/v1/agent-tokens/revoke-all", nil, 200)
	if json.Unmarshal(r.body, &count); count.Count != 0 {
		t.Fatalf("revoke-all twice %s", r.body)
	}

	// Decide: once; twice, already decided, another's or applied ones 409.
	e.expect(t, A, "POST", "/v1/inbox-proposals/"+propA1+"/decide", row{"status": "maybe"}, 400)
	e.expect(t, A, "POST", "/v1/inbox-proposals/"+propA1+"/decide", row{"status": "rejected"}, 204)
	if one[string](t, e, `SELECT status FROM inbox_proposals WHERE id = $1`, propA1) != "rejected" ||
		one[*string](t, e, `SELECT decided_at::text FROM inbox_proposals WHERE id = $1`, propA1) == nil {
		t.Fatal("decide")
	}
	for _, id := range []string{propA1, propA3} {
		if r := e.expect(t, A, "POST", "/v1/inbox-proposals/"+id+"/decide", row{"status": "applied"}, 409); r.code(t) != "already_decided" {
			t.Fatal(string(r.body))
		}
	}
	e.expect(t, A, "POST", "/v1/inbox-proposals/"+propB1+"/decide", row{"status": "applied"}, 409)
	if one[string](t, e, `SELECT status FROM inbox_proposals WHERE id = $1`, propB1) != "pending" {
		t.Fatal("A decided B's proposal")
	}
}

// Writes need a token, refuse other methods and bodies that aren't JSON.
func TestIntegrationWriteRequests(t *testing.T) {
	e := newEnv(t)
	e.expect(t, "", "POST", "/v1/notes", row{"title": "[test] x"}, 401)
	e.expect(t, "wrong", "DELETE", "/v1/links/"+linkA1, nil, 401)
	e.expect(t, itTokenA, "PUT", "/v1/links", row{}, 404) // no such route: the catch-all
	req, _ := http.NewRequest("POST", e.srv.URL+"/v1/notes", strings.NewReader("title=x"))
	req.Header.Set("Authorization", "Bearer "+itTokenA)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != 415 {
		t.Fatalf("form body = %d", resp.StatusCode)
	}
	if one[int64](t, e, `SELECT count(*) FROM notes WHERE user_id = $1`, fixtures.UserA) != int64(fixtures.CountsA.Notes) {
		t.Fatal("a refused write landed")
	}
}

// The backstop under the queries' own predicates: as user B inside
// UserTx.Write, statements with no user_id filter at all touch none of A's
// rows (RLS), and the same-owner triggers refuse a deck_links row that
// points at A's link from B's deck.
func TestIntegrationWriteRLSBackstop(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	tx := auth.UserTx{Pool: e.db.App, Role: "authenticated"}
	countA := func(table string) int64 {
		return one[int64](t, e, `SELECT count(*) FROM `+pgx.Identifier{table}.Sanitize()+` WHERE user_id = $1`, fixtures.UserA)
	}
	before := map[string]int64{}
	tables := []string{"links", "notes", "tasks", "tags", "self_messages", "profiles", "decks", "deck_links", "saved_views", "api_tokens"}
	for _, tb := range tables {
		before[tb] = countA(tb)
	}
	err := tx.Write(ctx, fixtures.UserB, func(t2 pgx.Tx) error {
		for _, tb := range tables {
			id := pgx.Identifier{tb}.Sanitize()
			tag, err := t2.Exec(ctx, `UPDATE `+id+` SET user_id = user_id WHERE user_id <> $1`, fixtures.UserB)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 0 {
				t.Errorf("UPDATE %s as B touched %d of A's rows", tb, tag.RowsAffected())
			}
			tag, err = t2.Exec(ctx, `DELETE FROM `+id+` WHERE user_id <> $1`, fixtures.UserB)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 0 {
				t.Errorf("DELETE %s as B touched %d of A's rows", tb, tag.RowsAffected())
			}
		}
		tag, err := t2.Exec(ctx, `UPDATE links SET title = '[test] hijack'`)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != int64(fixtures.CountsB.Links) {
			t.Errorf("unfiltered UPDATE links as B touched %d rows", tag.RowsAffected())
		}
		return errRollback
	})
	if err != errRollback {
		t.Fatal(err)
	}
	for _, tb := range tables {
		if n := countA(tb); n != before[tb] {
			t.Errorf("%s: A has %d rows, had %d", tb, n, before[tb])
		}
	}

	// Same-owner trigger: B's deck, A's link.
	err = tx.Write(ctx, fixtures.UserB, func(t2 pgx.Tx) error {
		_, err := t2.Exec(ctx, `INSERT INTO deck_links (user_id, deck_id, link_id, position) VALUES ($1, $2, $3, 1)`, fixtures.UserB, deckB1, linkA1)
		return err
	})
	if err == nil || !strings.Contains(err.Error(), "42501") {
		t.Fatalf("cross-owner deck link: %v", err)
	}
}

var errRollback = &apiError{Status: 599, Code: "rollback", Message: "rollback"}
