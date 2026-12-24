-- Pinned and To-Read become decks (migration
-- 20261223120000_pins_and_to_read_to_decks.sql): a user with pins gets one
-- Pinned deck holding them in pin order; a user with open To-Read links gets
-- a To-Read deck; a user with neither gets nothing; running it again writes
-- nothing; a pin added later is appended; no link row or column changes.
--
-- Run with scripts/test-db.sh --since 20261223000000. Everything happens
-- inside one transaction that is rolled back. Invented data only.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(16);

SELECT has_function('public', 'memex_fold_marks_into_decks', ARRAY['text', 'text', 'text'], 'the fold function exists');
SELECT has_column('public', 'links', 'is_super_favorite', 'links.is_super_favorite is still there');
SELECT has_column('public', 'links', 'pin_position', 'links.pin_position is still there');
SELECT has_column('public', 'links', 'to_read_at', 'links.to_read_at is still there');
SELECT has_column('public', 'links', 'read_at', 'links.read_at is still there');

-- ── fixtures ────────────────────────────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.invalid'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'b@test.invalid'),
  ('cccccccc-0000-4000-8000-000000000001', 'c@test.invalid');
INSERT INTO projects (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000c2', 'aaaaaaaa-0000-4000-8000-000000000001', 'Library'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'bbbbbbbb-0000-4000-8000-000000000001', 'Library'),
  ('cccccccc-0000-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-000000000001', 'Library');

-- A: three pins (positions 2, 1, NULL) and one plain link; one open To-Read
-- and one read. B: nothing marked. C: a deck already named Pinned, one pin.
INSERT INTO links (id, user_id, project_id, url, title, is_super_favorite, pin_position, to_read_at, read_at) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://example.test/1', '[test] one', true, 2, NULL, NULL),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://example.test/2', '[test] two', true, 1, NULL, NULL),
  ('aaaaaaaa-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://example.test/3', '[test] three', true, NULL, NULL, NULL),
  ('aaaaaaaa-0000-4000-8000-0000000000a4', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://example.test/4', '[test] plain', false, NULL, now(), NULL),
  ('aaaaaaaa-0000-4000-8000-0000000000a5', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://example.test/5', '[test] read', false, NULL, now(), now()),
  ('bbbbbbbb-0000-4000-8000-0000000000a1', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000c2', 'https://example.test/b', '[test] b', false, NULL, NULL, NULL),
  ('cccccccc-0000-4000-8000-0000000000a1', 'cccccccc-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-0000000000c2', 'https://example.test/c', '[test] c', true, 1, NULL, NULL);
INSERT INTO decks (id, user_id, name, position) VALUES
  ('cccccccc-0000-4000-8000-0000000000d1', 'cccccccc-0000-4000-8000-000000000001', 'Pinned', 3);

CREATE TEMP TABLE links_before AS
  SELECT id, is_super_favorite, pin_position, to_read_at, read_at, updated_at FROM links;

SELECT public.memex_fold_marks_into_decks('from_pins', 'Pinned', 'pins');
SELECT public.memex_fold_marks_into_decks('from_to_read', 'To-Read', 'to_read');

SELECT is((SELECT count(*)::int FROM decks WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND layout ? 'from_pins' AND name = 'Pinned' AND query IS NULL), 1, 'A gets one hand-picked Pinned deck');
SELECT results_eq(
  $$SELECT dl.link_id FROM deck_links dl JOIN decks d ON d.id = dl.deck_id
    WHERE d.user_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND d.name = 'Pinned' ORDER BY dl.position$$,
  $$VALUES ('aaaaaaaa-0000-4000-8000-0000000000a2'::uuid), ('aaaaaaaa-0000-4000-8000-0000000000a1'::uuid), ('aaaaaaaa-0000-4000-8000-0000000000a3'::uuid)$$,
  'A''s Pinned deck holds the three pins in pin order');
SELECT results_eq(
  $$SELECT dl.link_id FROM deck_links dl JOIN decks d ON d.id = dl.deck_id
    WHERE d.user_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND d.name = 'To-Read'$$,
  $$VALUES ('aaaaaaaa-0000-4000-8000-0000000000a4'::uuid)$$,
  'A''s To-Read deck holds only the unread link');
SELECT is((SELECT count(*)::int FROM decks WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000001'), 0, 'B, with nothing marked, gets no deck');
SELECT is((SELECT count(*)::int FROM decks WHERE user_id = 'cccccccc-0000-4000-8000-000000000001'), 1, 'C''s existing Pinned deck is reused, not doubled');
SELECT is((SELECT count(*)::int FROM deck_links WHERE deck_id = 'cccccccc-0000-4000-8000-0000000000d1'), 1, 'C''s pin goes into the deck it already had');

-- Again: nothing new.
SELECT is(public.memex_fold_marks_into_decks('from_pins', 'Pinned', 'pins'), 0, 'a second run adds no deck links');
SELECT is((SELECT count(*)::int FROM decks WHERE name IN ('Pinned', 'To-Read')), 3, 'a second run makes no deck');

SELECT is((SELECT count(*)::int FROM links l JOIN links_before b USING (id)
  WHERE (l.is_super_favorite, l.pin_position, l.to_read_at, l.read_at, l.updated_at)
    IS DISTINCT FROM (b.is_super_favorite, b.pin_position, b.to_read_at, b.read_at, b.updated_at)), 0,
  'no link row changed');

-- A pin added since is appended at the end.
UPDATE links SET is_super_favorite = true, pin_position = 0 WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4';
SELECT is(public.memex_fold_marks_into_decks('from_pins', 'Pinned', 'pins'), 1, 'a later pin is added');
SELECT is((SELECT dl.link_id FROM deck_links dl JOIN decks d ON d.id = dl.deck_id
  WHERE d.user_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND d.name = 'Pinned' ORDER BY dl.position DESC LIMIT 1),
  'aaaaaaaa-0000-4000-8000-0000000000a4'::uuid, 'and goes last');
UPDATE links SET is_super_favorite = false, pin_position = NULL WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a4';

SELECT * FROM finish();
ROLLBACK;
