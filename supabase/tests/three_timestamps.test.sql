-- Three timestamps on a link (migration 20261220120000_add_three_timestamps.sql):
-- posted_at, platform_saved_at and hg_saved_at exist, are nullable
-- timestamptz, and only hg_saved_at has a default; hg_saved_at is the
-- insert time, kept when a past one is sent, clamped when it's in the future,
-- and never changed once set; rows from before the migration (NULL) can be
-- filled once; the triggers that were there (updated_at, changed_at, the
-- same-owner check, tombstones) and RLS work as before; and a backfill that
-- disables the updated_at trigger for its transaction keeps updated_at.
--
-- Run with scripts/test-db.sh --since 20261219000000. Everything happens
-- inside one transaction that is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(48);

-- ── the schema ──────────────────────────────────────────────────────────────
SELECT has_column('public', 'links', 'posted_at', 'links has posted_at');
SELECT has_column('public', 'links', 'platform_saved_at', 'links has platform_saved_at');
SELECT has_column('public', 'links', 'hg_saved_at', 'links has hg_saved_at');
SELECT col_type_is('public', 'links', 'posted_at', 'timestamp with time zone', 'posted_at is timestamptz');
SELECT col_type_is('public', 'links', 'platform_saved_at', 'timestamp with time zone', 'platform_saved_at is timestamptz');
SELECT col_type_is('public', 'links', 'hg_saved_at', 'timestamp with time zone', 'hg_saved_at is timestamptz');
SELECT col_is_null('public', 'links', 'posted_at', 'posted_at is nullable');
SELECT col_is_null('public', 'links', 'platform_saved_at', 'platform_saved_at is nullable');
SELECT col_is_null('public', 'links', 'hg_saved_at', 'hg_saved_at is nullable (rows from before the migration)');
SELECT col_hasnt_default('public', 'links', 'posted_at', 'posted_at has no default');
SELECT col_hasnt_default('public', 'links', 'platform_saved_at', 'platform_saved_at has no default');
SELECT col_default_is('public', 'links', 'hg_saved_at', 'now()', 'hg_saved_at defaults to now()');
SELECT has_function('public', 'keep_link_hg_saved_at', ARRAY[]::text[], 'the hg_saved_at trigger function exists');
SELECT has_trigger('public', 'links', 'keep_link_hg_saved_at', 'links has the hg_saved_at trigger');
SELECT has_trigger('public', 'links', 'update_links_updated_at', 'the updated_at trigger is still there');
SELECT has_trigger('public', 'links', 'set_link_changed_at', 'the changed_at trigger is still there');
SELECT has_trigger('public', 'links', 'memex_same_owner', 'the same-owner trigger is still there');
SELECT has_trigger('public', 'links', 'record_link_deletion', 'the tombstone trigger is still there');

-- ── fixtures (as the table owner) ───────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.invalid'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'b@test.invalid');
INSERT INTO projects (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000c2', 'aaaaaaaa-0000-4000-8000-000000000001', 'Library'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'bbbbbbbb-0000-4000-8000-000000000001', 'Library');

-- A row from before the migration: every new column NULL (the trigger off
-- for this one insert, as the migration leaves existing rows).
ALTER TABLE links DISABLE TRIGGER keep_link_hg_saved_at;
INSERT INTO links (id, user_id, project_id, url, title, created_at, updated_at, hg_saved_at) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a0', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2',
   'https://x.com/test/status/1800000000000000000', '[test] old sync', '2026-12-18T23:44:00Z', '2026-12-18T23:44:00Z', NULL);
ALTER TABLE links ENABLE TRIGGER keep_link_hg_saved_at;

-- ── inserts, as a signed-in person ──────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- What every client sends today: none of the new columns
SELECT lives_ok(
  $$INSERT INTO links (id, user_id, project_id, url, title) VALUES
    ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a1.test', '[test] A1')$$,
  'an insert without the new columns works as before');
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), NOW(), 'it entered HyperGarden now');
SELECT ok((SELECT posted_at IS NULL AND platform_saved_at IS NULL FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'),
  'and has no posted or platform-saved time');

-- A synced X bookmark: dated by its post, no platform save time
SELECT lives_ok(
  $$INSERT INTO links (id, user_id, project_id, url, title, source, source_id, captured_by, created_at, updated_at, posted_at) VALUES
    ('aaaaaaaa-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2',
     'https://x.com/test/status/1200000000000000000', '[test] A2', 'x', '1200000000000000000', 'resync',
     '2019-11-28T10:00:00Z', '2019-11-28T10:00:00Z', '2019-11-28T10:00:00Z')$$,
  'a synced post inserts with created_at = posted_at');
SELECT is((SELECT created_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a2'), '2019-11-28T10:00:00Z'::timestamptz, 'created_at is what was sent');
SELECT is((SELECT posted_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a2'), '2019-11-28T10:00:00Z'::timestamptz, 'posted_at is kept');
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a2'), NOW(), 'hg_saved_at is the sync''s own time, not the post''s');

-- A synced Pinterest save: dated by the save
INSERT INTO links (id, user_id, project_id, url, title, source, source_id, captured_by, created_at, platform_saved_at) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2',
   'https://www.pinterest.com/pin/123456/', '[test] A3', 'pinterest', '123456', 'resync', '2020-03-05T18:21:33Z', '2020-03-05T18:21:33Z');
SELECT is((SELECT platform_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a3'), '2020-03-05T18:21:33Z'::timestamptz, 'platform_saved_at is kept');

-- hg_saved_at sent on insert: a past one is kept (a restore), a future one is clamped
INSERT INTO links (id, user_id, project_id, url, title, hg_saved_at) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a4', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a4.test', '[test] A4', '2026-01-02T03:04:05Z'),
  ('aaaaaaaa-0000-4000-8000-0000000000a5', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a5.test', '[test] A5', NOW() + interval '1 year');
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'), '2026-01-02T03:04:05Z'::timestamptz, 'a past hg_saved_at sent on insert is kept');
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a5'), NOW(), 'a future one is clamped to now');
SELECT throws_ok(
  $$INSERT INTO links (user_id, project_id, url, title) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000c2', 'https://a6.test', '[test] A6')$$,
  NULL, NULL, 'a link in someone else''s project is still refused');

-- ── updates ─────────────────────────────────────────────────────────────────
RESET ROLE;
-- Age the rows so the triggers' NOW() is visible
ALTER TABLE links DISABLE TRIGGER USER;
UPDATE links SET updated_at = '2026-12-01T00:00:00Z', changed_at = '2026-12-01T00:00:00Z' WHERE id IN
  ('aaaaaaaa-0000-4000-8000-0000000000a0', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a2');
UPDATE links SET hg_saved_at = '2026-12-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
ALTER TABLE links ENABLE TRIGGER USER;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);

UPDATE links SET title = '[test] A1 renamed' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), '2026-12-01T00:00:00Z'::timestamptz, 'an edit leaves hg_saved_at alone');
SELECT is((SELECT updated_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), NOW(), 'and still moves updated_at');
SELECT is((SELECT changed_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), NOW(), 'and changed_at');

UPDATE links SET hg_saved_at = '2030-01-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), '2026-12-01T00:00:00Z'::timestamptz, 'once set, hg_saved_at can''t be changed');
UPDATE links SET hg_saved_at = NULL WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), '2026-12-01T00:00:00Z'::timestamptz, 'or cleared');

UPDATE links SET posted_at = '2024-05-06T07:08:09Z', platform_saved_at = '2024-05-07T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
SELECT is((SELECT posted_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), '2024-05-06T07:08:09Z'::timestamptz, 'posted_at can be written later');
SELECT is((SELECT platform_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), '2024-05-07T00:00:00Z'::timestamptz, 'so can platform_saved_at');

-- A row from before the migration is filled once
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), NULL::timestamptz, 'a row from before the migration has no hg_saved_at');
UPDATE links SET title = '[test] old sync renamed' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0';
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), NULL::timestamptz, 'an edit doesn''t invent one');
UPDATE links SET hg_saved_at = created_at WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0';
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), '2026-12-18T23:44:00Z'::timestamptz, 'the backfill can fill it');
UPDATE links SET hg_saved_at = '2027-06-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0';
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), '2026-12-18T23:44:00Z'::timestamptz, 'once');

-- ── the backfill's transaction: updated_at kept, changed_at moved ──────────
RESET ROLE;
ALTER TABLE links DISABLE TRIGGER USER;
UPDATE links SET updated_at = '2026-12-18T23:44:00Z', changed_at = '2026-12-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0';
ALTER TABLE links ENABLE TRIGGER USER;
ALTER TABLE links DISABLE TRIGGER update_links_updated_at;
ALTER TABLE links DISABLE TRIGGER update_project_last_modified_on_links_change;
UPDATE links SET posted_at = '2024-06-01T12:00:00Z', created_at = '2024-06-01T12:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0';
ALTER TABLE links ENABLE TRIGGER update_links_updated_at;
ALTER TABLE links ENABLE TRIGGER update_project_last_modified_on_links_change;
SELECT is((SELECT created_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), '2024-06-01T12:00:00Z'::timestamptz, 'the backfill moves created_at to posted_at');
SELECT is((SELECT updated_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), '2026-12-18T23:44:00Z'::timestamptz, 'with the updated_at trigger off, updated_at is kept');
SELECT is((SELECT changed_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), NOW(), 'and changed_at moves, so devices pick the change up');
SELECT is((SELECT hg_saved_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a0'), '2026-12-18T23:44:00Z'::timestamptz, 'and hg_saved_at stays');

-- ── owner-only ──────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM links WHERE posted_at IS NOT NULL OR hg_saved_at IS NOT NULL), 0, 'B sees none of A''s dates');
UPDATE links SET posted_at = '2001-01-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a2';
RESET ROLE;
SELECT is((SELECT posted_at FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a2'), '2019-11-28T10:00:00Z'::timestamptz, 'and can''t change them');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT lives_ok($$DELETE FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'$$, 'A deletes a link as before');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM link_deletions WHERE link_id = 'aaaaaaaa-0000-4000-8000-0000000000a4'), 1, 'and it leaves its tombstone');

SELECT * FROM finish();
ROLLBACK;
