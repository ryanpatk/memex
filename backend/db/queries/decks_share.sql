-- GET /share/decks/<token> (internal/decks, api/src/publicDeck.ts): the
-- reads behind a public share link. Only the hash lookup runs before the
-- owner is known (auth.ServiceTx; allowlisted in the guard test); every
-- other query runs as the share's owner through auth.UserTx and names the
-- owner in its own predicate.

-- A share by its token's SHA-256. Revoked and expired shares are filtered in
-- Go (the guard allows a hash lookup only in this plain form).
-- name: LookupDeckShareByHash :one
SELECT s.id, s.user_id, s.deck_id, s.last_viewed_at, s.revoked_at, s.expires_at
FROM public.deck_shares s
WHERE s.token_hash = sqlc.arg(token_hash)
LIMIT 1;

-- name: ShareDeck :one
SELECT d.id, d.name, d.query, d.layout
FROM public.decks d
WHERE d.id = sqlc.arg(deck_id) AND d.user_id = sqlc.arg(user_id);

-- A hand-picked deck's shown rows: never hidden ones, only the owner's links.
-- name: ShareHandPickedLinks :many
SELECT l.url, l.title, l.favicon_url
FROM public.deck_links dl
JOIN public.links l ON l.id = dl.link_id AND l.user_id = sqlc.arg(user_id)
WHERE dl.deck_id = sqlc.arg(deck_id)
  AND dl.user_id = sqlc.arg(user_id)
  AND dl.hidden = false
ORDER BY dl.position ASC, dl.created_at ASC, dl.link_id ASC
LIMIT sqlc.arg(row_limit);

-- name: ShareAllDecks :many
SELECT d.id, d.name, d.query, d.layout
FROM public.decks d
WHERE d.user_id = sqlc.arg(user_id)
ORDER BY d.id ASC;

-- One deck's rows, or every row of the owner's when deck_id is null.
-- name: ShareDeckLinkRows :many
SELECT dl.deck_id, dl.link_id, dl.position, dl.created_at, dl.hidden
FROM public.deck_links dl
WHERE dl.user_id = sqlc.arg(user_id)
  AND (sqlc.narg(deck_id)::uuid IS NULL OR dl.deck_id = sqlc.narg(deck_id)::uuid)
ORDER BY dl.deck_id ASC, dl.link_id ASC;

-- name: ShareLibraryLinks :many
SELECT l.id, l.url, l.title, l.description, l.favicon_url, l.source, l.created_at,
       l.excerpt, l.content_meta, l.tag_id
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id)
ORDER BY l.id ASC;

-- Space memberships under the owner's links (read only when a rule asks).
-- name: ShareLibrarySpaces :many
SELECT pl.link_id, pl.profile_id, pl.is_super_favorite, pl.pin_position
FROM public.profile_links pl
JOIN public.links l ON l.id = pl.link_id AND l.user_id = sqlc.arg(user_id)
JOIN public.profiles sp ON sp.id = pl.profile_id AND sp.user_id = sqlc.arg(user_id)
ORDER BY pl.link_id, pl.created_at, pl.id;

-- Tags under the owner's links (read only when a rule asks).
-- name: ShareLibraryTags :many
SELECT lt.link_id, lt.tag_id
FROM public.link_tags lt
JOIN public.links l ON l.id = lt.link_id AND l.user_id = sqlc.arg(user_id)
ORDER BY lt.link_id, lt.created_at, lt.id;

-- name: TouchDeckShare :exec
UPDATE public.deck_shares s SET last_viewed_at = sqlc.arg(at)
WHERE s.id = sqlc.arg(id) AND s.user_id = sqlc.arg(user_id);
