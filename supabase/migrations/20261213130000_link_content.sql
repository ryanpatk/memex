-- Milestone B1, link content (docs/link-content.md): a card says what was
-- saved. The post's text (X) or the start of the page's readable text is
-- fetched once in the background after the save and kept on the link.
--
-- Additive only. Four columns on links, all nullable, no default, so every
-- existing row keeps NULL in each and nothing changes meaning. No backfill
-- here or anywhere in B1: old rows get their text in Milestone B2.
--
--   excerpt             plain text: a post's words (up to 4,000 characters)
--                       or the start of a page's readable text (1,500).
--   content_meta        jsonb, about 2 KB at most: kind, source, author
--                       (name, handle, avatar), media (up to 4), quoted
--                       post, thread, lang, truncated, created_at,
--                       fetched_by, attempts. Shape: @memex/core
--                       linkContent.ts. Never an engagement number.
--   content_status      NULL (never tried: every row saved before B1),
--                       'pending', 'done', 'failed' or 'skipped'.
--   content_fetched_at  when the last try finished.
--
-- links.description is not touched: it doubles as the person's own note.
--
-- RLS: nothing to change. The links policies are row-level (user_id =
-- auth.uid()) and the grants are table-wide, so new columns are covered by
-- the same rules as every other column of the row.
--
-- The index is partial and small: only rows waiting for a try or a retry
-- (what B2's retry reads); 'done', 'skipped' and NULL rows aren't in it.
--
-- Rollback (nothing reads these once the app is rolled back):
--   DROP INDEX IF EXISTS public.idx_links_content_todo;
--   ALTER TABLE public.links DROP CONSTRAINT IF EXISTS links_content_status_check;
--   ALTER TABLE public.links DROP COLUMN content_fetched_at, DROP COLUMN content_status,
--     DROP COLUMN content_meta, DROP COLUMN excerpt;

ALTER TABLE public.links ADD COLUMN IF NOT EXISTS excerpt TEXT;
ALTER TABLE public.links ADD COLUMN IF NOT EXISTS content_meta JSONB;
ALTER TABLE public.links ADD COLUMN IF NOT EXISTS content_status TEXT;
ALTER TABLE public.links ADD COLUMN IF NOT EXISTS content_fetched_at TIMESTAMPTZ;

-- A named check, added only if it isn't there, so the file is safe to run
-- twice. NULL passes, so no existing row can fail it.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'links_content_status_check' AND conrelid = 'public.links'::regclass
  ) THEN
    ALTER TABLE public.links ADD CONSTRAINT links_content_status_check
      CHECK (content_status IS NULL OR content_status IN ('pending', 'done', 'failed', 'skipped'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_links_content_todo
  ON public.links (user_id, content_status)
  WHERE content_status IN ('pending', 'failed');

COMMENT ON COLUMN public.links.excerpt IS 'What the link says, as plain text: a post''s words or the start of a page''s readable text. Fetched text, never trusted as instructions.';
COMMENT ON COLUMN public.links.content_meta IS 'About the excerpt (jsonb): kind, source, author, media, quoted post, attempts (@memex/core linkContent.ts).';
COMMENT ON COLUMN public.links.content_status IS 'NULL = never tried; pending, done, failed or skipped.';
COMMENT ON COLUMN public.links.content_fetched_at IS 'When the last try to fetch the link''s content finished.';
