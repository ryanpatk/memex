-- Scale to 20,000+ links (migration 20261219120000_scale_indexes_and_tombstones.sql):
-- the read indexes exist, changed_at is the server's time on every insert and
-- update whatever the client sends, deleting a link leaves a tombstone (id
-- and time only) whoever deletes it, a person sees only their own tombstones and
-- can't write any, and deleting a whole account still works.
--
-- Run with scripts/test-db.sh --since 20261219000000. Everything happens
-- inside one transaction that is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(23);

-- ── the schema ──────────────────────────────────────────────────────────────
SELECT has_index('public', 'links', 'idx_links_user_created_id', 'the newest-first paging index exists');
SELECT has_index('public', 'links', 'idx_links_user_updated_id', 'the updated_at index exists');
SELECT has_column('public', 'links', 'changed_at', 'links has changed_at');
SELECT has_index('public', 'links', 'idx_links_user_changed_id', 'the changed-since index exists');
SELECT has_trigger('public', 'links', 'set_link_changed_at', 'links has the changed_at trigger');
SELECT has_table('public', 'link_deletions', 'link_deletions exists');
SELECT columns_are('public', 'link_deletions', ARRAY['id', 'user_id', 'link_id', 'deleted_at'], 'a tombstone holds no content');
SELECT has_index('public', 'link_deletions', 'idx_link_deletions_user_deleted', 'the tombstone index exists');
SELECT has_trigger('public', 'links', 'record_link_deletion', 'links has the tombstone trigger');

-- ── fixtures (as the table owner) ───────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.invalid'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'b@test.invalid');
INSERT INTO projects (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000c2', 'aaaaaaaa-0000-4000-8000-000000000001', 'Library'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'bbbbbbbb-0000-4000-8000-000000000001', 'Library');
INSERT INTO links (id, user_id, project_id, url, title) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a1.test', '[test] A1'),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a2.test', '[test] A2'),
  ('bbbbbbbb-0000-4000-8000-0000000000b1', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000c2', 'https://b1.test', '[test] B1'),
  ('bbbbbbbb-0000-4000-8000-0000000000b2', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000c2', 'https://b2.test', '[test] B2');

-- ── changed_at is the server's time ─────────────────────────────────────────
-- A capture with savedAt (the extension's resync) inserts a link dated years
-- back: its updated_at keeps that date, its changed_at is now
INSERT INTO links (id, user_id, project_id, url, title, created_at, updated_at, changed_at) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a3.test', '[test] A3',
   '2019-01-01T00:00:00Z', '2019-01-01T00:00:00Z', '2019-01-01T00:00:00Z');
SELECT is(
  (SELECT changed_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a3'),
  NOW(), 'an insert gets the server''s time, whatever it sent');
SELECT is(
  (SELECT updated_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a3'),
  '2019-01-01T00:00:00Z'::timestamptz, 'and keeps the updated_at it was given');
ALTER TABLE links DISABLE TRIGGER set_link_changed_at;
UPDATE links SET changed_at = '2019-01-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a3';
ALTER TABLE links ENABLE TRIGGER set_link_changed_at;
UPDATE links SET title = '[test] A3 renamed', changed_at = '2019-01-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a3';
SELECT is(
  (SELECT changed_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a3'),
  NOW(), 'an update moves it to the server''s time too');

-- ── a delete leaves a tombstone ─────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT lives_ok(
  $$DELETE FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'$$,
  'A deletes their own link as before');
SELECT is(
  (SELECT count(*)::int FROM link_deletions WHERE link_id = 'aaaaaaaa-0000-4000-8000-0000000000a1' AND user_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  1, 'the delete left one tombstone, A''s');
SELECT ok(
  (SELECT deleted_at FROM link_deletions WHERE link_id = 'aaaaaaaa-0000-4000-8000-0000000000a1') IS NOT NULL,
  'the tombstone says when');

-- ── owner-only ──────────────────────────────────────────────────────────────
RESET ROLE;
DELETE FROM links WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b1'; -- as memex-api would (no RLS)
SELECT is(
  (SELECT count(*)::int FROM link_deletions WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000001'),
  1, 'a delete past RLS leaves a tombstone too');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is(
  (SELECT count(*)::int FROM link_deletions),
  1, 'A sees only their own tombstones');
SELECT throws_ok(
  $$INSERT INTO link_deletions (user_id, link_id) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000a2')$$,
  '42501', NULL, 'nobody writes a tombstone directly');
-- A delete is refused or matches nothing, whichever the grants make it
DO $$ BEGIN DELETE FROM link_deletions; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SELECT is(
  (SELECT count(*)::int FROM link_deletions),
  2, 'nor deletes one');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT lives_ok(
  $$DELETE FROM links WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b2'$$,
  'A deleting B''s link is still a no-op, not an error');
RESET ROLE;
SELECT is(
  (SELECT count(*)::int FROM links WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b2'),
  1, 'B''s link is still there');
SELECT is(
  (SELECT count(*)::int FROM link_deletions WHERE link_id = 'bbbbbbbb-0000-4000-8000-0000000000b2'),
  0, 'and left no tombstone');

-- ── deleting a whole account still works ────────────────────────────────────
SELECT lives_ok(
  $$DELETE FROM auth.users WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001'$$,
  'an account with links and tombstones can be deleted');

SELECT * FROM finish();
ROLLBACK;
