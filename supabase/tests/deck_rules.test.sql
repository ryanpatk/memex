-- Milestone A (migrations 20261213120000_deck_rules.sql and
-- 20261213120100_spaces_to_decks.sql): the new columns and their defaults,
-- hidden rows, and folding spaces into decks: exactly one deck per space,
-- nothing made twice, no existing row changed, RLS and the same-owner
-- triggers as before.
--
-- Run with scripts/test-db.sh --since 20261213000000 (a backup's schema from
-- 2026-12-12 on already has the decks tables; --since 20261212000000 on an
-- older one). Everything happens
-- inside one transaction that is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(36);

-- ── the columns ─────────────────────────────────────────────────────────────
SELECT has_column('public', 'deck_links', 'hidden', 'deck_links.hidden exists');
SELECT col_not_null('public', 'deck_links', 'hidden', 'hidden is never null');
SELECT col_default_is('public', 'deck_links', 'hidden', 'false', 'a deck link isn’t hidden by default');
SELECT has_column('public', 'decks', 'color', 'decks.color exists');
SELECT col_is_null('public', 'decks', 'color', 'a deck needs no colour');
SELECT col_type_is('public', 'decks', 'query', 'jsonb', 'the rule is jsonb');

-- ── fixtures (as the table owner) ───────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.invalid'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'b@test.invalid');
INSERT INTO profiles (id, user_id, name, color, position, hidden) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001', '[test] First space', '#ff5a4d', 1, false),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000001', '[test] Hidden space', NULL, 2, true),
  ('aaaaaaaa-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-000000000001', '[test] Empty space', NULL, NULL, false),
  ('bbbbbbbb-0000-4000-8000-0000000000b1', 'bbbbbbbb-0000-4000-8000-000000000001', '[test] B space', NULL, NULL, false);
INSERT INTO projects (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000c2', 'aaaaaaaa-0000-4000-8000-000000000001', 'Library'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'bbbbbbbb-0000-4000-8000-000000000001', 'Library');
INSERT INTO links (id, user_id, project_id, url) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a4', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a.test'),
  ('aaaaaaaa-0000-4000-8000-0000000000a5', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000c2', 'https://a2.test'),
  ('bbbbbbbb-0000-4000-8000-0000000000b4', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000c2', 'https://b.test');
INSERT INTO profile_links (profile_id, link_id) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a4');
-- A Milestone 1 deck with a home space and one link
INSERT INTO decks (id, user_id, name, space_id, position, updated_at) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-000000000001', '[test] Old deck', 'aaaaaaaa-0000-4000-8000-0000000000a1', 4, '2026-01-01T00:00:00Z');
INSERT INTO deck_links (user_id, deck_id, link_id, position) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000a4', 1);

SELECT is(
  (SELECT hidden FROM deck_links WHERE deck_id = 'aaaaaaaa-0000-4000-8000-0000000000d1'),
  false, 'a row written the old way is a hand-added link');
SELECT is(
  (SELECT kind || '/' || COALESCE(color, 'none') || '/' || COALESCE(query::text, 'no rule') FROM decks WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1'),
  'manual/none/no rule', 'a deck made the old way is hand-picked, with no colour and no rule');

-- ── folding spaces into decks ───────────────────────────────────────────────
CREATE TEMP TABLE before_fold AS
  SELECT (SELECT count(*) FROM profiles) AS profiles,
         (SELECT count(*) FROM profile_links) AS profile_links,
         (SELECT count(*) FROM links) AS links,
         (SELECT count(*) FROM deck_links) AS deck_links,
         (SELECT md5(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id)) FROM decks d) AS decks_hash,
         (SELECT md5(string_agg(to_jsonb(p)::text, '|' ORDER BY p.id)) FROM profiles p) AS profiles_hash;

SELECT is(public.memex_fold_spaces_into_decks(), 4, 'the first run makes one deck per space (hidden and empty ones too)');
SELECT is(public.memex_fold_spaces_into_decks(), 0, 'the second run makes nothing');
SELECT is((SELECT count(*)::int FROM decks WHERE layout ? 'from_space'), 4, 'four decks came from spaces');
SELECT is(
  (SELECT count(*)::int FROM profiles p WHERE (SELECT count(*) FROM decks d WHERE d.layout->>'from_space' = p.id::text) = 1),
  4, 'exactly one deck per space');
SELECT is(
  (SELECT name || '/' || kind || '/' || color || '/' || space_id::text || '/' || (query->'filters'->'spaces'->>0) FROM decks WHERE layout->>'from_space' = 'aaaaaaaa-0000-4000-8000-0000000000a1'),
  '[test] First space/smart/#ff5a4d/aaaaaaaa-0000-4000-8000-0000000000a1/aaaaaaaa-0000-4000-8000-0000000000a1',
  'a space’s deck has its name and colour, follows it, and calls it home');
SELECT is(
  (SELECT array_agg(d.name ORDER BY d.position) FROM decks d WHERE d.user_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  ARRAY['[test] Old deck', '[test] First space', '[test] Hidden space', '[test] Empty space'],
  'the new decks come after the existing ones, in the spaces’ order');
SELECT is(
  (SELECT user_id FROM decks WHERE layout->>'from_space' = 'bbbbbbbb-0000-4000-8000-0000000000b1'),
  'bbbbbbbb-0000-4000-8000-000000000001'::uuid, 'each deck belongs to its space’s owner');
SELECT is(
  (SELECT count(*)::int FROM decks WHERE layout ? 'from_space' AND color IS NULL),
  3, 'a space with no colour gives a deck with none');

-- Nothing that was there changed
SELECT is((SELECT count(*) FROM profiles), (SELECT profiles FROM before_fold), 'no space was added or removed');
SELECT is((SELECT md5(string_agg(to_jsonb(p)::text, '|' ORDER BY p.id)) FROM profiles p), (SELECT profiles_hash FROM before_fold), 'no space row changed');
SELECT is((SELECT count(*) FROM profile_links), (SELECT profile_links FROM before_fold), 'no filing changed');
SELECT is((SELECT count(*) FROM links), (SELECT links FROM before_fold), 'no link changed');
SELECT is((SELECT count(*) FROM deck_links), (SELECT deck_links FROM before_fold), 'no deck link was written');
SELECT is(
  (SELECT md5(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id)) FROM decks d WHERE NOT (d.layout ? 'from_space')),
  (SELECT decks_hash FROM before_fold), 'no existing deck changed');

-- A deck whose rule was changed or frozen still counts as that space's deck
UPDATE decks SET query = NULL, kind = 'manual' WHERE layout->>'from_space' = 'aaaaaaaa-0000-4000-8000-0000000000a3';
SELECT is(public.memex_fold_spaces_into_decks(), 0, 'a frozen space deck isn’t made again');
-- …and so does one that lost its marker but still follows exactly that space
UPDATE decks SET layout = '{}'::jsonb WHERE layout->>'from_space' = 'aaaaaaaa-0000-4000-8000-0000000000a2';
SELECT is(public.memex_fold_spaces_into_decks(), 0, 'a deck that follows exactly one space is that space’s deck, marker or not');
-- A new space gets its deck on the next run
INSERT INTO profiles (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a9', 'aaaaaaaa-0000-4000-8000-000000000001', '[test] Later space');
SELECT is(public.memex_fold_spaces_into_decks(), 1, 'a space made later gets its deck, and only it');

-- ── hidden rows ─────────────────────────────────────────────────────────────
INSERT INTO deck_links (user_id, deck_id, link_id, position, hidden) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000a5', 0, true);
SELECT is(
  (SELECT count(*)::int FROM deck_links WHERE deck_id = 'aaaaaaaa-0000-4000-8000-0000000000d1' AND hidden),
  1, 'a hidden row is a deck_links row');
SELECT throws_ok(
  $$INSERT INTO deck_links (user_id, deck_id, link_id, position, hidden) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000a5', 1, false)$$,
  '23505', NULL, 'a link has one row per deck, hidden or not');
SELECT throws_ok(
  $$INSERT INTO deck_links (user_id, deck_id, link_id, position, hidden) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000b4', 0, true)$$,
  '42501', NULL, 'a hidden row can’t name another user’s link either');
SELECT throws_ok(
  $$UPDATE decks SET color = 'red' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1'$$,
  '23514', NULL, 'a colour is #rrggbb or nothing');
SELECT throws_ok(
  $$UPDATE decks SET color = '#FF5A4D' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1'$$,
  '23514', NULL, 'a colour is lower case');

-- ── RLS, as before ──────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM decks WHERE user_id <> 'aaaaaaaa-0000-4000-8000-000000000001'), 0, 'A sees no deck of B’s, made from a space or not');
SELECT is((SELECT count(*)::int FROM deck_links WHERE hidden), 1, 'A sees their own hidden row');
SELECT lives_ok(
  $$UPDATE decks SET query = '{"words":["ramen"]}'::jsonb, kind = 'smart', color = '#2bb673' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1'$$,
  'A can give their deck a rule and a colour');
SELECT set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM deck_links WHERE hidden), 0, 'B sees none of A’s hidden rows');
SELECT throws_ok(
  $$INSERT INTO deck_links (user_id, deck_id, link_id, position, hidden) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000a4', 0, true)$$,
  '42501', NULL, 'B can’t hide a card in A’s deck');
SELECT throws_ok(
  $$SELECT public.memex_fold_spaces_into_decks()$$,
  '42501', NULL, 'a signed-in user can’t run the fold');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
