-- Scale to 20,000+ links (docs/scale-20k.md): read indexes, the time the
-- server last saw each link change, and a record of deleted links, so a
-- device can ask only for what changed since it last looked (a delta)
-- instead of reading every link again.
--
-- Additive only: one new column (with a default, so no table rewrite), three
-- indexes, one new table with its policy and index, two trigger functions and
-- two triggers on links. Nothing existing is dropped, renamed, retyped or
-- rewritten, and no row is backfilled. The triggers write only the new column
-- and the new table; a link's own insert, update and delete are unchanged.
--
-- Until this is applied the app still works: the client reads every link in
-- parallel pages (a full sync) whenever `link_deletions` is missing, and the
-- indexes only make reads faster.
--
-- NOT applied to production from this branch. Back up first
-- (scripts/backup-supabase.sh) and follow docs/database-migrations.md.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS record_link_deletion ON public.links;
--   DROP FUNCTION IF EXISTS public.record_link_deletion();
--   DROP TABLE IF EXISTS public.link_deletions;
--   DROP TRIGGER IF EXISTS set_link_changed_at ON public.links;
--   DROP FUNCTION IF EXISTS public.set_link_changed_at();
--   DROP INDEX IF EXISTS public.idx_links_user_changed_id;
--   ALTER TABLE public.links DROP COLUMN IF EXISTS changed_at;
--   DROP INDEX IF EXISTS public.idx_links_user_updated_id;
--   DROP INDEX IF EXISTS public.idx_links_user_created_id;
-- (The client falls back to full syncs as soon as the table is gone.)

-- ── 1. Read indexes ────────────────────────────────────────────────────────
-- A full read pages through one user's links newest first with a tiebreak
-- (ORDER BY created_at DESC, id), five pages at a time.
CREATE INDEX IF NOT EXISTS idx_links_user_created_id
  ON public.links (user_id, created_at DESC, id);

-- Reads that sort or filter one user's links by updated_at.
CREATE INDEX IF NOT EXISTS idx_links_user_updated_id
  ON public.links (user_id, updated_at DESC, id);

-- ── 2. When the server last saw a link change ──────────────────────────────
-- updated_at can't say what changed since a moment: a capture with savedAt
-- (memex-api /api/capture and /api/capture/batch, the extension's resync)
-- inserts a link with updated_at set to when it was first saved elsewhere,
-- years back or up to five minutes ahead. changed_at is the server's own
-- time, set by the trigger below on every insert and update whatever the
-- client sends, so a delta (changed_at >= since) never misses a row.
--
-- The default fills existing rows with the time this runs, without
-- rewriting the table (a constant default since Postgres 11). The first delta
-- after it therefore reads every link once, and a device's copy is complete
-- from then on.
ALTER TABLE public.links
  ADD COLUMN IF NOT EXISTS changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMENT ON COLUMN public.links.changed_at IS
  'When the server last saw this link inserted or updated (set by set_link_changed_at, never by a client): what a delta sync reads from.';

CREATE INDEX IF NOT EXISTS idx_links_user_changed_id
  ON public.links (user_id, changed_at DESC, id);

-- BEFORE INSERT OR UPDATE, per row: overwrites whatever the client sent. Not
-- SECURITY DEFINER: it only sets a field on the row being written.
CREATE OR REPLACE FUNCTION public.set_link_changed_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.changed_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_link_changed_at ON public.links;
CREATE TRIGGER set_link_changed_at
  BEFORE INSERT OR UPDATE ON public.links
  FOR EACH ROW EXECUTE FUNCTION public.set_link_changed_at();

-- ── 3. Tombstones ──────────────────────────────────────────────────────────
-- One row per deleted link: which link, whose, and when. No title, URL or
-- other content, so nothing deleted lingers here.
CREATE TABLE IF NOT EXISTS public.link_deletions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  link_id UUID NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.link_deletions IS
  'Deleted links (id and time only), written by the record_link_deletion trigger, so a device can sync only what changed since it last looked.';

CREATE INDEX IF NOT EXISTS idx_link_deletions_user_deleted
  ON public.link_deletions (user_id, deleted_at DESC);

-- Owner-only, like every table. People read their own tombstones; nobody
-- writes them directly (only the trigger below does, as its owner).
ALTER TABLE public.link_deletions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own link deletions" ON public.link_deletions;
CREATE POLICY "Users can view their own link deletions" ON public.link_deletions
  FOR SELECT USING (auth.uid() = user_id);

-- ── 4. The tombstone trigger ───────────────────────────────────────────────
-- AFTER DELETE, per row: whoever deletes (the app through RLS, memex-api with
-- the service role, a cascade from a deleted project), the tombstone is
-- written. SECURITY DEFINER so it can write past RLS; it reads nothing but
-- the deleted row and returns nothing to the caller.
--
-- When a whole account is deleted, its links go by cascade after the user's
-- row is gone: a tombstone then would point at a missing user and fail the
-- delete, and would be removed by the same cascade anyway, so none is written.
-- Restores load data with session_replication_role = replica
-- (docs/backups.md), which skips triggers: a restore writes no tombstones.
CREATE OR REPLACE FUNCTION public.record_link_deletion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = OLD.user_id) THEN
    INSERT INTO public.link_deletions (user_id, link_id, deleted_at)
    VALUES (OLD.user_id, OLD.id, NOW());
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS record_link_deletion ON public.links;
CREATE TRIGGER record_link_deletion
  AFTER DELETE ON public.links
  FOR EACH ROW EXECUTE FUNCTION public.record_link_deletion();
