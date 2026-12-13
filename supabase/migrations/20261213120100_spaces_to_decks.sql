-- Milestone A, spaces fold into decks (docs/decks.md → “Decks made from
-- spaces”; docs/DECISIONS.md 2026-12-12). Phase 1: additive. Nothing is
-- deleted, dropped or rewritten; profiles and the profile_* joins stay as
-- they are and keep working.
--
-- For each space (profiles row) that has no such deck yet, one new deck:
--   name      the space's name
--   query     a rule on that space: {"filters": {"spaces": ["<profile id>"]}}
--             so what's filed there (links, notes, tasks), now or later, shows
--   color     the space's colour
--   space_id  the space (its home, as Milestone 1 decks have)
--   layout    {"from_space": "<profile id>"}: says where the deck came from
--             even after its rule is changed or frozen
--   position  after the user's existing decks, in the spaces' order
-- Hidden spaces and empty spaces get a deck too.
--
-- Idempotent: a space that already has its deck (by the layout marker, or a
-- rule on exactly that space) is skipped, so running this twice makes
-- nothing twice. The only rows written are new rows in public.decks.
--
-- Rollback: DELETE FROM public.decks WHERE layout ? 'from_space';
-- (only the decks this made; needs the owner's OK like any delete).

CREATE OR REPLACE FUNCTION public.memex_fold_spaces_into_decks()
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  made integer;
BEGIN
  INSERT INTO public.decks (user_id, name, space_id, kind, query, color, layout, position)
  SELECT
    p.user_id,
    COALESCE(NULLIF(left(btrim(p.name), 80), ''), 'Space'),
    p.id,
    'smart',
    jsonb_build_object('filters', jsonb_build_object('spaces', jsonb_build_array(p.id::text))),
    p.color,
    jsonb_build_object('from_space', p.id::text),
    COALESCE((SELECT max(d.position) FROM public.decks d WHERE d.user_id = p.user_id), 0)
      + row_number() OVER (PARTITION BY p.user_id ORDER BY p.position NULLS LAST, p.created_at, p.id)
  FROM public.profiles p
  WHERE NOT EXISTS (
    SELECT 1 FROM public.decks d
    WHERE d.user_id = p.user_id
      AND (
        d.layout->>'from_space' = p.id::text
        OR d.query->'filters'->'spaces' = jsonb_build_array(p.id::text)
      )
  );
  GET DIAGNOSTICS made = ROW_COUNT;
  RETURN made;
END;
$$;
REVOKE ALL ON FUNCTION public.memex_fold_spaces_into_decks() FROM PUBLIC, anon, authenticated;

SELECT public.memex_fold_spaces_into_decks();
