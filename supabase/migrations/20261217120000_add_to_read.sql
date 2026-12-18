-- To-Read, Hypergarden's reading list (docs/to-read.md).
--
-- Additive only. Two nullable timestamps on links. Every existing row stays
-- NULL, which means "not on the list" and "not marked read". No backfill.
-- Queries that don't name these columns are unchanged. Until this migration
-- is applied the columns are absent, and readers treat a missing value as NULL.
--
-- NOT applied to production from this branch. Do not run `supabase db push`.
--
-- Rollback:
--   DROP INDEX IF EXISTS links_to_read_open_idx;
--   ALTER TABLE links DROP COLUMN IF EXISTS read_at;
--   ALTER TABLE links DROP COLUMN IF EXISTS to_read_at;

ALTER TABLE links ADD COLUMN IF NOT EXISTS to_read_at TIMESTAMPTZ;
ALTER TABLE links ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

COMMENT ON COLUMN links.to_read_at IS 'When this link was added to To-Read. NULL means it is not on the list.';
COMMENT ON COLUMN links.read_at IS 'When this link was marked read. NULL means unread. Kept after it leaves the list, as history.';

-- The open reading list, oldest addition first. Partial, so rows that are
-- not on the list (every row before this migration) are not indexed.
CREATE INDEX IF NOT EXISTS links_to_read_open_idx
  ON links (user_id, to_read_at)
  WHERE to_read_at IS NOT NULL AND read_at IS NULL;
