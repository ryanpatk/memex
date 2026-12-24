-- Pinned and To-Read retire from the interface (docs/decks.md → “Pinned and
-- To-Read became decks”; docs/DECISIONS.md 2026-12-23). What they held moves
-- into decks, the one way to organise. Strictly additive:
--
--   * Nothing is dropped, altered or rewritten. links.is_super_favorite,
--     links.pin_position, links.to_read_at and links.read_at keep every value,
--     so a build that still reads them (the live app) works exactly as before.
--   * The only rows written are new rows in public.decks and public.deck_links.
--
-- For each user with at least one pinned link (links.is_super_favorite) and
-- no Pinned deck yet, one hand-picked deck:
--   name      'Pinned'
--   kind      'manual', query NULL (a hand-picked deck, not a rule)
--   layout    {"from_pins": true}: says where it came from
--   position  ahead of the user's other decks
-- and its links, in pin order (pin_position, then when they were saved).
--
-- Likewise a 'To-Read' deck ({"from_to_read": true}) for each user with links
-- still on To-Read (to_read_at set, read_at not), oldest added first. A user
-- with none gets no deck.
--
-- Idempotent: a deck already marked (or already named so) is reused, never
-- made twice; deck_links inserts are ON CONFLICT (deck_id, link_id) DO
-- NOTHING, so a second run writes nothing and a pin added since is appended.
--
-- Rollback (only the rows this made; needs the owner's OK like any delete):
--   DELETE FROM public.decks WHERE layout ? 'from_pins' OR layout ? 'from_to_read';

CREATE OR REPLACE FUNCTION public.memex_fold_marks_into_decks(
  p_marker text,
  p_name text,
  p_kind text
)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  added integer;
BEGIN
  -- 1. The deck, for each user who has such links and no such deck.
  INSERT INTO public.decks (user_id, name, kind, query, layout, position)
  SELECT
    u.user_id,
    p_name,
    'manual',
    NULL,
    jsonb_build_object(p_marker, true),
    COALESCE((SELECT min(d.position) FROM public.decks d WHERE d.user_id = u.user_id), 1) - 1
  FROM (
    SELECT DISTINCT l.user_id
    FROM public.links l
    WHERE (p_kind = 'pins' AND l.is_super_favorite)
       OR (p_kind = 'to_read' AND l.to_read_at IS NOT NULL AND l.read_at IS NULL)
  ) u
  WHERE NOT EXISTS (
    SELECT 1 FROM public.decks d
    WHERE d.user_id = u.user_id
      AND (d.layout ? p_marker OR d.name = p_name)
  );

  -- 2. Its links, appended after any it already holds.
  WITH target AS (
    SELECT DISTINCT ON (d.user_id) d.user_id, d.id AS deck_id
    FROM public.decks d
    WHERE d.layout ? p_marker OR d.name = p_name
    ORDER BY d.user_id, (d.layout ? p_marker) DESC, d.created_at
  ),
  wanted AS (
    SELECT t.deck_id, l.user_id, l.id AS link_id,
      row_number() OVER (
        PARTITION BY t.deck_id
        ORDER BY
          CASE WHEN p_kind = 'pins' THEN l.pin_position END NULLS LAST,
          CASE WHEN p_kind = 'to_read' THEN l.to_read_at END,
          l.created_at, l.id
      ) AS n
    FROM public.links l
    JOIN target t ON t.user_id = l.user_id
    WHERE ((p_kind = 'pins' AND l.is_super_favorite)
        OR (p_kind = 'to_read' AND l.to_read_at IS NOT NULL AND l.read_at IS NULL))
      AND NOT EXISTS (
        SELECT 1 FROM public.deck_links dl
        WHERE dl.deck_id = t.deck_id AND dl.link_id = l.id
      )
  )
  INSERT INTO public.deck_links (user_id, deck_id, link_id, position)
  SELECT w.user_id, w.deck_id, w.link_id,
    COALESCE((SELECT max(dl.position) FROM public.deck_links dl WHERE dl.deck_id = w.deck_id), 0) + w.n
  FROM wanted w
  ON CONFLICT (deck_id, link_id) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  RETURN added;
END;
$$;
REVOKE ALL ON FUNCTION public.memex_fold_marks_into_decks(text, text, text) FROM PUBLIC, anon, authenticated;

SELECT public.memex_fold_marks_into_decks('from_pins', 'Pinned', 'pins');
SELECT public.memex_fold_marks_into_decks('from_to_read', 'To-Read', 'to_read');
