-- Decks (Milestone 1, docs/decks.md): an ordered set of links you open
-- together as tabs. Separate from spaces: a deck may have a home space and
-- may hold links from any space; a link can be in many decks.
--
-- Additive only: three new tables, their indexes, policies and triggers.
-- Nothing existing is altered, dropped or backfilled.
--
--   decks        the deck: name, optional home space, kind, layout, order
--   deck_links   its links in order (position 1…n, renumbered like pin_position)
--   deck_shares  private read-only share links: only the SHA-256 of the token
--                is stored; revoking sets revoked_at, nothing is deleted
--
-- `kind` is reserved for later milestones: 'manual' now, 'session' and
-- 'smart' allowed by the constraint but unused, as is `query`. `layout` holds
-- an optional density and sort, read forgivingly by @memex/core. In the vault
-- a deck becomes `decks/<id>.json` (docs/vault-format.md); shares never leave
-- the database.

-- ── decks ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.decks (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  -- Deleting a space never deletes a deck: it just loses its home
  space_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  kind TEXT DEFAULT 'manual' NOT NULL CHECK (kind IN ('manual', 'session', 'smart')),
  query JSONB,
  layout JSONB DEFAULT '{}'::jsonb NOT NULL,
  position INTEGER,
  last_opened_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_decks_user_position ON public.decks(user_id, position);
CREATE INDEX IF NOT EXISTS idx_decks_space ON public.decks(space_id);

-- ── deck_links ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.deck_links (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  deck_id UUID REFERENCES public.decks(id) ON DELETE CASCADE NOT NULL,
  link_id UUID REFERENCES public.links(id) ON DELETE CASCADE NOT NULL,
  position INTEGER NOT NULL,
  section TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  UNIQUE (deck_id, link_id)
);

CREATE INDEX IF NOT EXISTS idx_deck_links_deck_position ON public.deck_links(deck_id, position);
CREATE INDEX IF NOT EXISTS idx_deck_links_link ON public.deck_links(link_id);

-- ── deck_shares ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.deck_shares (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  deck_id UUID REFERENCES public.decks(id) ON DELETE CASCADE NOT NULL,
  -- SHA-256 hex of the token (`mxd_…`); the token itself is never stored
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT CHECK (label IS NULL OR char_length(label) <= 80),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE,
  revoked_at TIMESTAMP WITH TIME ZONE,
  last_viewed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_deck_shares_deck ON public.deck_shares(deck_id);

-- ── Row level security: owner only, each verb ───────────────────────────────
ALTER TABLE public.decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deck_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deck_shares ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own decks" ON public.decks;
CREATE POLICY "Users can view their own decks" ON public.decks
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own decks" ON public.decks;
CREATE POLICY "Users can insert their own decks" ON public.decks
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own decks" ON public.decks;
CREATE POLICY "Users can update their own decks" ON public.decks
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own decks" ON public.decks;
CREATE POLICY "Users can delete their own decks" ON public.decks
  FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view their own deck links" ON public.deck_links;
CREATE POLICY "Users can view their own deck links" ON public.deck_links
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own deck links" ON public.deck_links;
CREATE POLICY "Users can insert their own deck links" ON public.deck_links
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own deck links" ON public.deck_links;
CREATE POLICY "Users can update their own deck links" ON public.deck_links
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own deck links" ON public.deck_links;
CREATE POLICY "Users can delete their own deck links" ON public.deck_links
  FOR DELETE USING (auth.uid() = user_id);

-- Shares are made by memex-api (POST /deck-shares, it generates the token);
-- the app lists them and revokes them (sets revoked_at) through these.
DROP POLICY IF EXISTS "Users can view their own deck shares" ON public.deck_shares;
CREATE POLICY "Users can view their own deck shares" ON public.deck_shares
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own deck shares" ON public.deck_shares;
CREATE POLICY "Users can insert their own deck shares" ON public.deck_shares
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own deck shares" ON public.deck_shares;
CREATE POLICY "Users can update their own deck shares" ON public.deck_shares
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own deck shares" ON public.deck_shares;
CREATE POLICY "Users can delete their own deck shares" ON public.deck_shares
  FOR DELETE USING (auth.uid() = user_id);

-- ── Same owner (20261104120000_same_owner_checks.sql) ───────────────────────
-- A deck's home space, a deck link's deck and link, and a share's deck must
-- all be the same user's, whoever writes (memex-api uses the service role).
DROP TRIGGER IF EXISTS memex_same_owner ON public.decks;
CREATE TRIGGER memex_same_owner BEFORE INSERT OR UPDATE ON public.decks
  FOR EACH ROW EXECUTE FUNCTION public.memex_assert_same_owner('profiles', 'space_id');
DROP TRIGGER IF EXISTS memex_same_owner ON public.deck_links;
CREATE TRIGGER memex_same_owner BEFORE INSERT OR UPDATE ON public.deck_links
  FOR EACH ROW EXECUTE FUNCTION public.memex_assert_same_owner('decks', 'deck_id', 'links', 'link_id');
DROP TRIGGER IF EXISTS memex_same_owner ON public.deck_shares;
CREATE TRIGGER memex_same_owner BEFORE INSERT OR UPDATE ON public.deck_shares
  FOR EACH ROW EXECUTE FUNCTION public.memex_assert_same_owner('decks', 'deck_id');

-- updated_at moves with edits, but not when only last_opened_at changes:
-- opening a deck isn't editing it.
CREATE OR REPLACE FUNCTION public.memex_decks_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'last_opened_at' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'last_opened_at' - 'updated_at') THEN
    NEW.updated_at := now();
  ELSE
    NEW.updated_at := OLD.updated_at;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.memex_decks_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS update_decks_updated_at ON public.decks;
CREATE TRIGGER update_decks_updated_at BEFORE UPDATE ON public.decks
  FOR EACH ROW EXECUTE FUNCTION public.memex_decks_updated_at();
