-- Decks (migration 20261212120000_add_decks.sql): owner-only RLS on decks,
-- deck_links and deck_shares; the same-owner triggers refuse a deck link to
-- another user's deck or link and a share of another user's deck, whoever
-- writes; anon reads nothing; deleting a space leaves its decks (home
-- cleared); opening a deck doesn't count as editing it.
--
-- Run with scripts/test-db.sh --since 20261212000000. Everything happens
-- inside one transaction that is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(24);

SELECT has_table('public', 'decks', 'decks exists');
SELECT has_table('public', 'deck_links', 'deck_links exists');
SELECT has_table('public', 'deck_shares', 'deck_shares exists');
SELECT col_default_is('public', 'decks', 'kind', 'manual'::text, 'a deck is manual by default');

-- ── fixtures (as the table owner) ───────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.invalid'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'b@test.invalid');
INSERT INTO profiles (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001', '[test] A space'),
  ('bbbbbbbb-0000-4000-8000-0000000000b1', 'bbbbbbbb-0000-4000-8000-000000000001', '[test] B space');
INSERT INTO projects (id, user_id, name) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000001', 'Library'),
  ('bbbbbbbb-0000-4000-8000-0000000000b2', 'bbbbbbbb-0000-4000-8000-000000000001', 'Library');
INSERT INTO links (id, user_id, project_id, url) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a4', 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000a2', 'https://a.test'),
  ('bbbbbbbb-0000-4000-8000-0000000000b4', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000b2', 'https://b.test');
INSERT INTO decks (id, user_id, name, space_id, updated_at) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-000000000001', '[test] A deck', 'aaaaaaaa-0000-4000-8000-0000000000a1', '2026-01-01T00:00:00Z'),
  ('bbbbbbbb-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-000000000001', '[test] B deck', NULL, '2026-01-01T00:00:00Z');
INSERT INTO deck_links (user_id, deck_id, link_id, position) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000a4', 1),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000b4', 1);
INSERT INTO deck_shares (user_id, deck_id, token_hash) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', repeat('a', 64)),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000d1', repeat('b', 64));

-- ── the same-owner triggers (as the table owner, like memex-api's service role) ──
SELECT throws_ok(
  $$INSERT INTO deck_links (user_id, deck_id, link_id, position) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000b4', 2)$$,
  '42501', NULL, 'a deck link can’t hold another user’s link'
);
SELECT throws_ok(
  $$INSERT INTO deck_links (user_id, deck_id, link_id, position) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000a4', 2)$$,
  '42501', NULL, 'a deck link can’t join another user’s deck'
);
SELECT throws_ok(
  $$INSERT INTO deck_shares (user_id, deck_id, token_hash) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000d1', repeat('c', 64))$$,
  '42501', NULL, 'a share can’t point at another user’s deck'
);
SELECT throws_ok(
  $$INSERT INTO decks (user_id, name, space_id) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', '[test] x', 'bbbbbbbb-0000-4000-8000-0000000000b1')$$,
  '42501', NULL, 'a deck’s home space must be its owner’s'
);
SELECT throws_ok(
  $$INSERT INTO decks (user_id, name, kind) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', '[test] x', 'other')$$,
  '23514', NULL, 'kind is manual, session or smart'
);
SELECT throws_ok(
  $$INSERT INTO deck_shares (user_id, deck_id, token_hash) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', repeat('a', 64))$$,
  '23505', NULL, 'token hashes are unique'
);

-- ── opening isn't editing ───────────────────────────────────────────────────
UPDATE decks SET last_opened_at = '2026-06-01T00:00:00Z' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1';
SELECT is((SELECT updated_at FROM decks WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1'), '2026-01-01T00:00:00Z'::timestamptz, 'opening a deck leaves updated_at');
UPDATE decks SET name = '[test] A deck, renamed' WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1';
SELECT ok((SELECT updated_at FROM decks WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1') > '2026-01-01T00:00:00Z'::timestamptz, 'renaming it moves updated_at');

-- ── as user A, through RLS ──────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT is((SELECT count(*)::integer FROM decks), 1, 'A sees only A’s decks');
SELECT is((SELECT count(*)::integer FROM deck_links), 1, 'A sees only A’s deck links');
SELECT is((SELECT count(*)::integer FROM deck_shares), 1, 'A sees only A’s shares');

UPDATE decks SET name = 'hijacked' WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000d1';
DELETE FROM deck_links WHERE deck_id = 'bbbbbbbb-0000-4000-8000-0000000000d1';
UPDATE deck_shares SET revoked_at = now() WHERE deck_id = 'bbbbbbbb-0000-4000-8000-0000000000d1';
SELECT throws_ok(
  $$INSERT INTO decks (user_id, name) VALUES ('bbbbbbbb-0000-4000-8000-000000000001', '[test] planted')$$,
  '42501', NULL, 'A can’t make a deck as B'
);
SELECT throws_ok(
  $$INSERT INTO deck_links (user_id, deck_id, link_id, position) VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000b4', 5)$$,
  '42501', NULL, 'A can’t put B’s link in A’s deck'
);
UPDATE deck_shares SET revoked_at = now() WHERE deck_id = 'aaaaaaaa-0000-4000-8000-0000000000d1';
SELECT isnt((SELECT revoked_at FROM deck_shares WHERE deck_id = 'aaaaaaaa-0000-4000-8000-0000000000d1'), NULL, 'A revokes A’s own share');
RESET ROLE;

SELECT is((SELECT name FROM decks WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000d1'), '[test] B deck', 'A can’t rename B’s deck');
SELECT is((SELECT count(*)::integer FROM deck_links WHERE deck_id = 'bbbbbbbb-0000-4000-8000-0000000000d1'), 1, 'A can’t empty B’s deck');
SELECT is((SELECT revoked_at FROM deck_shares WHERE deck_id = 'bbbbbbbb-0000-4000-8000-0000000000d1'), NULL, 'A can’t revoke B’s share');

-- ── anon reads nothing ──────────────────────────────────────────────────────
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT is((SELECT count(*)::integer FROM decks) + (SELECT count(*)::integer FROM deck_links) + (SELECT count(*)::integer FROM deck_shares), 0, 'anon reads no decks, deck links or shares');
RESET ROLE;

-- ── deleting a space leaves its decks ───────────────────────────────────────
DELETE FROM profiles WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
SELECT is((SELECT count(*)::integer FROM decks WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1'), 1, 'deleting its home space keeps the deck');
SELECT is((SELECT space_id FROM decks WHERE id = 'aaaaaaaa-0000-4000-8000-0000000000d1'), NULL::uuid, '…and clears its home');

SELECT * FROM finish();
ROLLBACK;
