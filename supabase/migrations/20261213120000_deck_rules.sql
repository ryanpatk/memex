-- Milestone A, one deck concept (docs/decks.md): a deck's cards are
--   (cards matching its rule) + (cards added by hand) − (cards hidden).
--
-- Additive only. Two columns, both safe for every existing row:
--
--   deck_links.hidden  a link the deck's rule matches that this deck leaves
--                      out. false for every existing row (they're all
--                      hand-added links), so nothing changes meaning.
--   decks.color        the deck's own colour, `#rrggbb` like profiles.color;
--                      NULL (every existing deck) = its space's colour, else
--                      neutral.
--
-- decks.query (jsonb, there since 20261212120000 and unused) now holds the
-- rule; decks.kind keeps its constraint and is written 'smart' when a rule
-- exists, 'manual' otherwise (the app derives behaviour from the rule, not
-- from kind).
--
-- Rollback (nothing reads these once the app is rolled back):
--   ALTER TABLE public.deck_links DROP COLUMN hidden;
--   ALTER TABLE public.decks DROP COLUMN color;

ALTER TABLE public.deck_links ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.decks ADD COLUMN IF NOT EXISTS color TEXT
  CHECK (color IS NULL OR color ~ '^#[0-9a-f]{6}$');

COMMENT ON COLUMN public.deck_links.hidden IS 'true: a link the deck''s rule matches that this deck leaves out (never shown, opened or shared).';
COMMENT ON COLUMN public.decks.color IS 'The deck''s colour (#rrggbb), NULL = its space''s colour, else neutral.';
COMMENT ON COLUMN public.decks.query IS 'The deck''s rule (a structured search, @memex/core query.ts); NULL = a hand-picked deck.';
