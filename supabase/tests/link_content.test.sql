-- Milestone B1 (migration 20261213130000_link_content.sql): the four link
-- content columns exist and are nullable, the status check refuses anything
-- else, rows written the old way keep NULL in each, and a link's excerpt is
-- as private as the rest of the row.
--
-- Run with scripts/test-db.sh --since 20261213000000. Everything happens
-- inside one transaction that is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(30);

-- ── the columns ─────────────────────────────────────────────────────────────
SELECT has_column('public', 'links', 'excerpt', 'links.excerpt exists');
SELECT col_type_is('public', 'links', 'excerpt', 'text', 'an excerpt is text');
SELECT col_is_null('public', 'links', 'excerpt', 'a link needs no excerpt');
SELECT col_hasnt_default('public', 'links', 'excerpt', 'an excerpt has no default');
SELECT has_column('public', 'links', 'content_meta', 'links.content_meta exists');
SELECT col_type_is('public', 'links', 'content_meta', 'jsonb', 'content_meta is jsonb');
SELECT col_is_null('public', 'links', 'content_meta', 'a link needs no content_meta');
SELECT col_hasnt_default('public', 'links', 'content_meta', 'content_meta has no default');
SELECT has_column('public', 'links', 'content_status', 'links.content_status exists');
SELECT col_type_is('public', 'links', 'content_status', 'text', 'a status is text');
SELECT col_is_null('public', 'links', 'content_status', 'a link needs no status');
SELECT col_hasnt_default('public', 'links', 'content_status', 'a status has no default');
SELECT has_column('public', 'links', 'content_fetched_at', 'links.content_fetched_at exists');
SELECT col_type_is('public', 'links', 'content_fetched_at', 'timestamp with time zone', 'fetched_at is a timestamptz');
SELECT col_is_null('public', 'links', 'content_fetched_at', 'a link needs no fetched_at');
SELECT has_index('public', 'links', 'idx_links_content_todo', 'the index for rows waiting on a try exists');
SELECT col_type_is('public', 'links', 'description', 'text', 'description is as it was');

-- ── fixtures (as the table owner) ───────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.invalid'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'b@test.invalid');
INSERT INTO projects (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000c2', 'aaaaaaaa-0000-4000-8000-000000000001', 'Library'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'bbbbbbbb-0000-4000-8000-000000000001', 'Library');
-- Written the way every row was before B1: none of the new columns named
INSERT INTO links (id, user_id, project_id, url, title, description) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a4', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://x.com/lee_sample/status/1', '[test] Lee Sample (@lee_sample) on X', '[test] an old post’s words'),
  ('bbbbbbbb-0000-4000-8000-0000000000b4', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000c2', 'https://b.test', '[test] B', NULL);

SELECT is(
  (SELECT count(*)::int FROM links WHERE excerpt IS NULL AND content_meta IS NULL AND content_status IS NULL AND content_fetched_at IS NULL),
  2, 'a row written the old way has NULL in all four');
SELECT is(
  (SELECT title || '/' || description FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'),
  '[test] Lee Sample (@lee_sample) on X/[test] an old post’s words', 'its title and description are what was written');

-- ── the status check ────────────────────────────────────────────────────────
SELECT lives_ok(
  $t$DO $do$ DECLARE s text; BEGIN
      FOREACH s IN ARRAY ARRAY['pending','done','failed','skipped', NULL] LOOP
        UPDATE links SET content_status = s WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b4';
      END LOOP;
    END $do$ $t$,
  'pending, done, failed, skipped and NULL are statuses');
SELECT throws_ok(
  $$UPDATE links SET content_status = 'fetched' WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b4'$$,
  '23514', NULL, 'any other status is refused');
SELECT throws_ok(
  $$UPDATE links SET content_status = '' WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b4'$$,
  '23514', NULL, 'an empty status is refused');
UPDATE links SET content_status = NULL WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b4';

-- ── RLS, as for every other column of a link ────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT lives_ok(
  $$UPDATE links SET excerpt = E'[test] line one\nline two', content_status = 'done',
      content_meta = '{"kind":"x-post","source":"fxtwitter","author":{"name":"Lee Sample","handle":"lee_sample"},"attempts":1}'::jsonb,
      content_fetched_at = now()
    WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'$$,
  'A can write their own link’s content');
SELECT is(
  (SELECT excerpt || '/' || (content_meta->'author'->>'handle') || '/' || content_status FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'),
  E'[test] line one\nline two/lee_sample/done', 'A reads it back as written');
SELECT is(
  (SELECT title || '/' || description FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'),
  '[test] Lee Sample (@lee_sample) on X/[test] an old post’s words', 'writing the content left the title and description alone');
SELECT is((SELECT count(*)::int FROM links WHERE user_id <> 'aaaaaaaa-0000-4000-8000-000000000001'), 0, 'A sees no link of B’s');

SELECT set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM links WHERE excerpt IS NOT NULL), 0, 'B can’t read A’s excerpt');
SELECT is((SELECT count(*)::int FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'), 0, 'B can’t see A’s link at all');
UPDATE links SET excerpt = '[test] B was here', content_status = 'failed', content_meta = '{}'::jsonb
  WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4';
RESET ROLE;
SELECT is(
  (SELECT excerpt || '/' || content_status FROM links WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4'),
  E'[test] line one\nline two/done', 'B’s write to A’s excerpt changed nothing');
SELECT is(
  (SELECT count(*)::int FROM links WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000b4' AND excerpt IS NULL AND content_meta IS NULL AND content_status IS NULL),
  1, 'B’s own row is still empty');

SELECT * FROM finish();
ROLLBACK;
