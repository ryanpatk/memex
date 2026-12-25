-- Space memberships, decks and their links and shares, tokens and the
-- Inbox. Join tables without a user_id column are scoped through their
-- parent row's owner.

-- name: ListSpaceLinkMemberships :many
SELECT pl.profile_id, pl.link_id, pl.is_super_favorite, pl.pin_position
FROM public.profile_links pl
JOIN public.profiles p ON p.id = pl.profile_id AND p.user_id = sqlc.arg(user_id)
ORDER BY pl.id;

-- One space's links with their link rows, in the space's order (getBySpace).
-- name: ListSpaceLinks :many
SELECT pl.id, pl.profile_id, pl.link_id, pl.order_index, pl.created_at, pl.is_super_favorite,
       pl.pin_position
FROM public.profile_links pl
JOIN public.profiles p ON p.id = pl.profile_id AND p.user_id = sqlc.arg(user_id)
WHERE pl.profile_id = sqlc.arg(space_id)
ORDER BY pl.order_index, pl.id;

-- name: ListSpaceNoteMemberships :many
SELECT pn.profile_id, pn.note_id
FROM public.profile_notes pn
JOIN public.profiles p ON p.id = pn.profile_id AND p.user_id = sqlc.arg(user_id)
ORDER BY pn.id;

-- name: ListSpaceTaskMemberships :many
SELECT pt.profile_id, pt.task_id
FROM public.profile_tasks pt
JOIN public.profiles p ON p.id = pt.profile_id AND p.user_id = sqlc.arg(user_id)
ORDER BY pt.id;

-- name: ListDecks :many
SELECT d.id, d.user_id, d.name, d.space_id, d.kind, d.query, d.color, d.layout, d.position,
       d.last_opened_at, d.created_at, d.updated_at
FROM public.decks d
WHERE d.user_id = sqlc.arg(user_id)
ORDER BY d.id;

-- name: ListDeckLinks :many
SELECT dl.id, dl.user_id, dl.deck_id, dl.link_id, dl.position, dl.hidden, dl.section, dl.created_at
FROM public.deck_links dl
WHERE dl.user_id = sqlc.arg(user_id)
ORDER BY dl.id;

-- One deck's links at their places.
-- name: ListDeckLinksForDeck :many
SELECT dl.id, dl.user_id, dl.deck_id, dl.link_id, dl.position, dl.hidden, dl.section, dl.created_at
FROM public.deck_links dl
WHERE dl.user_id = sqlc.arg(user_id) AND dl.deck_id = sqlc.arg(deck_id)
ORDER BY dl.position, dl.id;

-- name: DeckExists :one
SELECT EXISTS (
  SELECT 1 FROM public.decks d WHERE d.user_id = sqlc.arg(user_id) AND d.id = sqlc.arg(id)
) AS found;

-- Never token_hash.
-- name: ListDeckShares :many
SELECT s.id, s.user_id, s.deck_id, s.label, s.created_at, s.expires_at, s.revoked_at, s.last_viewed_at
FROM public.deck_shares s
WHERE s.user_id = sqlc.arg(user_id)
ORDER BY s.created_at DESC, s.id;

-- Never token_hash.
-- name: ListApiTokens :many
SELECT a.id, a.user_id, a.name, a.created_at, a.last_used_at
FROM public.api_tokens a
WHERE a.user_id = sqlc.arg(user_id)
ORDER BY a.created_at DESC, a.id;

-- Never token_hash.
-- name: ListAgentTokens :many
SELECT a.id, a.client_name, a.scope, a.created_at, a.expires_at, a.revoked_at, a.last_used_at
FROM public.agent_tokens a
WHERE a.user_id = sqlc.arg(user_id)
ORDER BY a.created_at DESC, a.id;

-- Pending proposals, oldest first, at most 200 (getPending).
-- name: ListPendingProposals :many
SELECT i.* FROM public.inbox_proposals i
WHERE i.user_id = sqlc.arg(user_id) AND i.status = 'pending'
ORDER BY i.created_at, i.id
LIMIT 200;
