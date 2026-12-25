// Package fixtures seeds a database made from the baseline with SYNTHETIC
// data for two users, for the integration tests and the parity test. Every
// value here is invented (example.test addresses, fake hashes); nothing
// comes from a real account.
//
// The data is shaped to catch ordering and keyset bugs: created_at ties
// broken by id, a NULL created_at (sorts first, newest-first), NULL
// order_index rows, fractional seconds of every length, NULL positions,
// tags on links, notes and tasks, jots in and out of spaces, decks with
// hidden links, shares and tokens whose hashes must never be returned, and
// a deleted link (a tombstone).
package fixtures

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// The two users. A has most of the data; B exists to prove isolation.
const (
	UserA = "a0000000-0000-4000-8000-00000000000a"
	UserB = "b0000000-0000-4000-8000-00000000000b"
)

// Counts are what each user owns once seeded (one of A's links deleted).
type Counts struct {
	Links, Notes, Tasks, OpenTasks, Jots, Deletions int
}

var (
	CountsA = Counts{Links: 24, Notes: 4, Tasks: 4, OpenTasks: 2, Jots: 3, Deletions: 1}
	CountsB = Counts{Links: 5, Notes: 1, Tasks: 1, OpenTasks: 1, Jots: 1, Deletions: 0}
)

// DeletedLinkA is the link of A's that Seed deletes (its tombstone stays).
const DeletedLinkA = "a1000000-0000-4000-8000-000000000025"

// Seed writes the fixtures. conn must be a superuser or table-owner
// connection (it writes auth.users and bypasses RLS). Each step is its own
// transaction so changed_at and the tombstone get distinct times.
func Seed(ctx context.Context, conn *pgx.Conn) error {
	steps := []string{seedBase, seedLinksA, seedLinksB, seedRelations, seedLater}
	for i, sql := range steps {
		tx, err := conn.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, sql); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("fixtures step %d: %w", i+1, err)
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}
	return nil
}

const seedBase = `
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'user-a@example.test'),
  ('b0000000-0000-4000-8000-00000000000b', 'user-b@example.test');

INSERT INTO public.projects (id, user_id, name, description, is_starred, created_at, updated_at, last_modified) VALUES
  ('a2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'Library', 'Default link library (hidden)', false, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
  ('a2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '[test] Archive', NULL, true, '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z'),
  ('b2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'Library', 'Default link library (hidden)', false, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');

INSERT INTO public.tags (id, user_id, name, color, created_at, updated_at) VALUES
  ('a3000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'reading', '#3366cc', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
  ('a3000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'cooking', '#cc6633', '2026-01-01T00:00:01Z', '2026-01-01T00:00:01Z'),
  ('a3000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'Zeta', '#336633', '2026-01-01T00:00:02.5Z', '2026-01-01T00:00:02.5Z'),
  ('b3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'b-only', '#999999', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');

INSERT INTO public.profiles (id, user_id, name, created_at, updated_at, color, position, hidden) VALUES
  ('a4000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '[test] Work', '2026-01-03T00:00:00Z', '2026-01-03T00:00:00Z', '#112233', 2, false),
  ('a4000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '[test] Home', '2026-01-04T00:00:00Z', '2026-01-04T00:00:00Z', NULL, 1, false),
  ('a4000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', '[test] Later', '2026-01-02T00:00:00.25Z', '2026-01-02T00:00:00.25Z', NULL, NULL, true),
  ('a4000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', '[test] Old', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', NULL, NULL, false),
  ('b4000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', '[test] B space', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', NULL, 1, false);
`

// 25 links for A (one is deleted later): ties on created_at, a NULL
// created_at, NULL order_index, every length of fractional second.
const seedLinksA = `
INSERT INTO public.links (id, project_id, user_id, url, title, description, created_at, updated_at, order_index, tag_id,
                          is_super_favorite, pin_position, source, source_id, lists, captured_by, captured_client, url_key,
                          excerpt, content_meta, content_status, content_fetched_at, to_read_at, read_at)
SELECT
  ('a1000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  CASE WHEN n % 5 = 0 THEN 'a2000000-0000-4000-8000-000000000002' ELSE 'a2000000-0000-4000-8000-000000000001' END::uuid,
  'a0000000-0000-4000-8000-00000000000a',
  'https://example.test/a/' || n,
  CASE WHEN n % 4 = 0 THEN NULL ELSE '[test] Link A' || n END,
  CASE WHEN n % 3 = 0 THEN 'A note about link ' || n ELSE NULL END,
  CASE
    WHEN n = 7 THEN NULL
    WHEN n IN (3, 4, 5) THEN '2026-02-03T04:05:06.5Z'::timestamptz
    ELSE '2026-02-01T00:00:00Z'::timestamptz + make_interval(secs => n * 3600 + (n % 7) * 0.123456)
  END,
  '2026-03-01T00:00:00Z'::timestamptz + make_interval(secs => n),
  CASE WHEN n IN (2, 9) THEN NULL WHEN n IN (10, 11) THEN 0 ELSE 100 - n * 3 END,
  CASE WHEN n % 6 = 1 THEN 'a3000000-0000-4000-8000-000000000001'::uuid WHEN n = 8 THEN 'a3000000-0000-4000-8000-000000000003'::uuid END,
  n IN (1, 2),
  CASE WHEN n = 1 THEN 2 WHEN n = 2 THEN 1 END,
  CASE WHEN n % 8 = 0 THEN 'x' END,
  CASE WHEN n % 8 = 0 THEN 'post-' || n END,
  CASE WHEN n % 8 = 0 THEN ARRAY['bookmarks'] ELSE '{}'::text[] END,
  CASE WHEN n % 2 = 0 THEN 'extension' ELSE 'app' END,
  CASE WHEN n % 2 = 0 THEN 'test-client' END,
  'example.test/a/' || n,
  CASE WHEN n % 8 = 0 THEN 'Synthetic post text number ' || n END,
  CASE WHEN n % 8 = 0 THEN jsonb_build_object('kind', 'post', 'author', jsonb_build_object('handle', 'synthetic_' || n), 'attempts', 1) END,
  CASE WHEN n % 8 = 0 THEN 'done' WHEN n = 13 THEN 'failed' END,
  CASE WHEN n % 8 = 0 THEN '2026-03-02T00:00:00.000001Z'::timestamptz END,
  CASE WHEN n = 14 THEN '2026-03-03T00:00:00Z'::timestamptz END,
  NULL
FROM generate_series(1, 25) AS n;
`

const seedLinksB = `
INSERT INTO public.links (id, project_id, user_id, url, title, created_at, order_index, tag_id)
SELECT
  ('b1000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  'b2000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-00000000000b',
  'https://example.test/b/' || n,
  '[test] Link B' || n,
  '2026-02-01T00:00:00Z'::timestamptz + make_interval(secs => n * 1800),
  n,
  CASE WHEN n = 1 THEN 'b3000000-0000-4000-8000-000000000001'::uuid END
FROM generate_series(1, 5) AS n;
`

const seedRelations = `
INSERT INTO public.link_tags (id, link_id, tag_id, created_at) VALUES
  ('a5000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', '2026-02-10T00:00:00Z'),
  ('a5000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000002', '2026-02-10T00:00:01Z'),
  ('a5000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000008', 'a3000000-0000-4000-8000-000000000003', '2026-02-10T00:00:02Z'),
  ('b5000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001', '2026-02-10T00:00:00Z');

INSERT INTO public.notes (id, user_id, title, body, created_at, updated_at, order_index, captured_by) VALUES
  ('a6000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '[test] First note', 'Body one', '2026-01-05T00:00:00Z', '2026-01-06T00:00:00Z', 0, NULL),
  ('a6000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', NULL, 'Untitled body', '2026-01-05T00:00:00Z', '2026-01-07T00:00:00.75Z', 1, 'app'),
  ('a6000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', '[test] Tie', '', '2026-01-05T00:00:00Z', '2026-01-06T00:00:00Z', 2, 'agent'),
  ('a6000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', '[test] Undated', 'x', '2026-01-05T00:00:00Z', NULL, 3, NULL),
  ('b6000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', '[test] B note', 'b', '2026-01-05T00:00:00Z', '2026-01-05T00:00:00Z', 0, NULL);

INSERT INTO public.note_tags (id, note_id, tag_id, created_at) VALUES
  ('a7000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000002', '2026-01-06T00:00:00Z');

INSERT INTO public.tasks (id, user_id, title, detail, is_done, due_date, order_index, created_at, updated_at) VALUES
  ('a8000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '[test] Open task', 'details', false, '2026-04-01', 1, '2026-01-05T00:00:00Z', '2026-01-05T00:00:00Z'),
  ('a8000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '[test] Done task', NULL, true, NULL, 0, '2026-01-05T00:00:00Z', '2026-01-05T00:00:00Z'),
  ('a8000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', '[test] Unordered', NULL, false, NULL, NULL, '2026-01-05T00:00:00Z', '2026-01-05T00:00:00Z'),
  ('a8000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', '[test] Done too', NULL, true, '2026-05-01', 1, '2026-01-05T00:00:00Z', '2026-01-05T00:00:00Z'),
  ('b8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', '[test] B task', NULL, false, NULL, 0, '2026-01-05T00:00:00Z', '2026-01-05T00:00:00Z');

INSERT INTO public.task_tags (id, task_id, tag_id, created_at) VALUES
  ('a9000000-0000-4000-8000-000000000001', 'a8000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', '2026-01-06T00:00:00Z');

INSERT INTO public.self_messages (id, user_id, profile_id, body, created_at, updated_at, captured_by) VALUES
  ('aa000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', NULL, '[test] jot one', '2026-01-08T00:00:00Z', '2026-01-08T00:00:00Z', NULL),
  ('aa000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-000000000001', '[test] jot in a space', '2026-01-08T00:00:00Z', '2026-01-08T00:00:00Z', 'app'),
  ('aa000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', NULL, '[test] jot three', '2026-01-07T23:59:59.999999Z', NULL, NULL),
  ('ba000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', NULL, '[test] B jot', '2026-01-08T00:00:00Z', '2026-01-08T00:00:00Z', NULL);

INSERT INTO public.profile_links (id, profile_id, link_id, order_index, created_at, is_super_favorite, pin_position) VALUES
  ('ab000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000003', 1, '2026-01-09T00:00:00Z', true, 1),
  ('ab000000-0000-4000-8000-000000000002', 'a4000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 0, '2026-01-09T00:00:00Z', false, NULL),
  ('ab000000-0000-4000-8000-000000000003', 'a4000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000008', NULL, '2026-01-09T00:00:00Z', false, NULL),
  ('bb000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 0, '2026-01-09T00:00:00Z', false, NULL);

INSERT INTO public.profile_notes (id, profile_id, note_id) VALUES
  ('ac000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001');

INSERT INTO public.profile_tasks (id, profile_id, task_id) VALUES
  ('ad000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000002', 'a8000000-0000-4000-8000-000000000001');

INSERT INTO public.decks (id, user_id, name, space_id, kind, query, layout, position, last_opened_at, created_at, updated_at, color) VALUES
  ('ae000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '[test] Smart deck', 'a4000000-0000-4000-8000-000000000001', 'smart',
   '{"filters": {"spaces": ["a4000000-0000-4000-8000-000000000001"]}, "text": "example"}', '{"from_space": "a4000000-0000-4000-8000-000000000001"}', 2, NULL,
   '2026-01-10T00:00:00Z', '2026-01-10T00:00:00Z', NULL),
  ('ae000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '[test] Hand deck', NULL, 'manual', NULL, '{}', 1, '2026-01-11T00:00:00.5Z',
   '2026-01-10T00:00:00Z', '2026-01-10T00:00:00Z', '#aa3355'),
  ('be000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', '[test] B deck', NULL, 'manual', NULL, '{}', 1, NULL,
   '2026-01-10T00:00:00Z', '2026-01-10T00:00:00Z', NULL);

INSERT INTO public.deck_links (id, user_id, deck_id, link_id, position, section, created_at, hidden) VALUES
  ('af000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'ae000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 2, NULL, '2026-01-10T00:00:00Z', false),
  ('af000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'ae000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', 1, 'top', '2026-01-10T00:00:00Z', false),
  ('af000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'ae000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000003', 1, NULL, '2026-01-10T00:00:00Z', true),
  ('bf000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'be000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 1, NULL, '2026-01-10T00:00:00Z', false);

-- Hashes are invented hex; a reader must never see them.
INSERT INTO public.deck_shares (id, user_id, deck_id, token_hash, label, created_at, expires_at, revoked_at) VALUES
  ('a0100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'ae000000-0000-4000-8000-000000000001', repeat('a1', 32), '[test] share', '2026-01-12T00:00:00Z', NULL, NULL),
  ('a0100000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'ae000000-0000-4000-8000-000000000001', repeat('a2', 32), NULL, '2026-01-13T00:00:00Z', '2026-12-31T00:00:00Z', '2026-01-14T00:00:00Z'),
  ('b0100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'be000000-0000-4000-8000-000000000001', repeat('b1', 32), NULL, '2026-01-12T00:00:00Z', NULL, NULL);

INSERT INTO public.saved_views (id, user_id, name, definition, position, created_at, updated_at) VALUES
  ('a0200000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '[test] View two', '{"layout": "grid", "sort": "created_at:desc"}', 1, '2026-01-15T00:00:00Z', '2026-01-15T00:00:00Z'),
  ('a0200000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '[test] View one', '{"layout": "list"}', 0, '2026-01-16T00:00:00Z', '2026-01-16T00:00:00Z'),
  ('b0200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', '[test] B view', '{}', 0, '2026-01-15T00:00:00Z', '2026-01-15T00:00:00Z');

INSERT INTO public.api_tokens (id, user_id, name, token_hash, created_at, last_used_at) VALUES
  ('a0300000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '[test] Extension', repeat('c1', 32), '2026-01-17T00:00:00Z', NULL),
  ('a0300000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '[test] Shortcut', repeat('c2', 32), '2026-01-18T00:00:00Z', '2026-01-19T00:00:00Z'),
  ('b0300000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', '[test] B token', repeat('c3', 32), '2026-01-17T00:00:00Z', NULL);

INSERT INTO public.agent_tokens (id, user_id, client_name, scope, token_hash, created_at, expires_at, revoked_at, last_used_at) VALUES
  ('a0400000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '[test] agent', 'read', repeat('d1', 32), '2026-01-20T00:00:00Z', NULL, NULL, NULL),
  ('a0400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '[test] writer', 'read_write', repeat('d2', 32), '2026-01-21T00:00:00Z', '2027-01-21T00:00:00Z', '2026-01-22T00:00:00Z', '2026-01-21T12:00:00Z'),
  ('b0400000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', '[test] b agent', 'read', repeat('d3', 32), '2026-01-20T00:00:00Z', NULL, NULL, NULL);

INSERT INTO public.inbox_proposals (id, user_id, token_id, client_name, kind, item_type, item_id, space_id, changes, reason, status, created_at) VALUES
  ('a0500000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'a0400000-0000-4000-8000-000000000002', '[test] writer', 'edit', 'note',
   'a6000000-0000-4000-8000-000000000001', NULL, '{"text": "Suggested body"}', 'tidy up', 'pending', '2026-01-23T00:00:00Z'),
  ('a0500000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', NULL, '[test] writer', 'file', 'link',
   'a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', '{}', NULL, 'pending', '2026-01-22T00:00:00Z'),
  ('a0500000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', NULL, '[test] writer', 'edit', 'task',
   'a8000000-0000-4000-8000-000000000001', NULL, '{"done": true}', NULL, 'applied', '2026-01-21T00:00:00Z'),
  ('b0500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', NULL, '[test] b', 'edit', 'note',
   'b6000000-0000-4000-8000-000000000001', NULL, '{}', NULL, 'pending', '2026-01-22T00:00:00Z');

INSERT INTO public.mcp_audit_log (user_id, token_id, client_name, method, tool, status, created_at) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'a0400000-0000-4000-8000-000000000001', '[test] agent', 'tools/call', 'search', 'ok', '2026-01-20T00:00:00Z');
`

// A later transaction: some links change (a later changed_at) and one is
// deleted (a tombstone, through the record_link_deletion trigger).
const seedLater = `
UPDATE public.links SET description = 'Edited later'
WHERE id IN ('a1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000002');
DELETE FROM public.links WHERE id = 'a1000000-0000-4000-8000-000000000025';
`
