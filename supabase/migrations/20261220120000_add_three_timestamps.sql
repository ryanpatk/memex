-- Three timestamps on a link (docs/extension-sync.md → Dates; docs/DECISIONS.md
-- 2026-12-20): when the thing was published, when you saved it on the
-- platform it came from, and when it entered HyperGarden. created_at stays
-- the one date every card, sort, Timeline and scroll rail uses ("saved");
-- these three say where that date came from.
--
--   posted_at          when the post, video, pin or article was published
--                      (an X post: its Snowflake id or legacy.created_at)
--   platform_saved_at  when you saved it on its platform, only when the
--                      platform gives a real time (a Pinterest save's
--                      created_at); never guessed, NULL for X bookmarks
--   hg_saved_at        when the row entered HyperGarden: the server's time on
--                      insert (a past time the client sends is kept, a future
--                      one is clamped to now) and never changed once set
--
-- Additive only: three nullable columns, one default, one trigger function
-- and one trigger. Nothing existing is dropped, renamed, retyped or
-- rewritten, and no row is backfilled here: existing rows get NULL in all
-- three (the default is set after the column is added, so it applies only to
-- new inserts). The backfill is a separate, explicit step:
-- scripts/backfill-three-timestamps.mjs (dry-run by default; --apply only
-- after scripts/backup-supabase.sh and the owner's go-ahead).
--
-- Until this is applied everything still works: the web app reads only
-- columns it already had, and memex-api leaves the three out of an insert
-- when the database doesn't have them yet (it retries without them).
--
-- NOT applied to production from this branch. Back up first
-- (scripts/backup-supabase.sh) and follow docs/database-migrations.md.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS keep_link_hg_saved_at ON public.links;
--   DROP FUNCTION IF EXISTS public.keep_link_hg_saved_at();
--   ALTER TABLE public.links DROP COLUMN IF EXISTS hg_saved_at;
--   ALTER TABLE public.links DROP COLUMN IF EXISTS platform_saved_at;
--   ALTER TABLE public.links DROP COLUMN IF EXISTS posted_at;

-- ── 1. The columns ─────────────────────────────────────────────────────────
ALTER TABLE public.links ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;
ALTER TABLE public.links ADD COLUMN IF NOT EXISTS platform_saved_at TIMESTAMPTZ;
ALTER TABLE public.links ADD COLUMN IF NOT EXISTS hg_saved_at TIMESTAMPTZ;

-- Set after ADD COLUMN, so existing rows stay NULL (a default given in ADD
-- COLUMN would stamp every existing row with this migration's time).
ALTER TABLE public.links ALTER COLUMN hg_saved_at SET DEFAULT NOW();

COMMENT ON COLUMN public.links.posted_at IS
  'When the post, video, pin or article itself was published, when known (an X post''s Snowflake id or its legacy.created_at). Never a save time.';
COMMENT ON COLUMN public.links.platform_saved_at IS
  'When the person saved it on its own platform, only when the platform gives a real time (a Pinterest save''s created_at). NULL for X bookmarks: X exposes no bookmark time.';
COMMENT ON COLUMN public.links.hg_saved_at IS
  'When the row entered HyperGarden: the server''s time on insert (a past time sent on insert is kept, a future one is clamped), never changed once set (keep_link_hg_saved_at). created_at stays the date cards and sorts use.';

-- ── 2. hg_saved_at is set once ─────────────────────────────────────────────
-- On insert: the time sent (a restore or import keeping its own), or now; a
-- time in the future is clamped to now. On update: once set, it can't change
-- (any value sent is replaced with the old one); while NULL (rows from
-- before this migration) it can be filled once, as the backfill does.
CREATE OR REPLACE FUNCTION public.keep_link_hg_saved_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.hg_saved_at := LEAST(COALESCE(NEW.hg_saved_at, NOW()), NOW());
  ELSIF OLD.hg_saved_at IS NOT NULL THEN
    NEW.hg_saved_at := OLD.hg_saved_at;
  ELSIF NEW.hg_saved_at IS NOT NULL THEN
    NEW.hg_saved_at := LEAST(NEW.hg_saved_at, NOW());
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.keep_link_hg_saved_at() IS
  'links.hg_saved_at: the insert time (a past one sent is kept, a future one clamped), then never changed (migration 20261220120000).';

DROP TRIGGER IF EXISTS keep_link_hg_saved_at ON public.links;
CREATE TRIGGER keep_link_hg_saved_at
  BEFORE INSERT OR UPDATE ON public.links
  FOR EACH ROW EXECUTE FUNCTION public.keep_link_hg_saved_at();
