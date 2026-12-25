-- Space membership, decks, deck links, shares, tokens and Inbox decisions:
-- the writes of their Supabase adapters. Same rules as writes_links.sql.

-- ── space membership (profile_links, profile_notes, profile_tasks) ────────

-- name: SpaceExists :one
SELECT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id)
) AS found;

-- Pin or unpin a link in one space; pin_position only when sent.
-- name: SetSpaceLinkPin :exec
UPDATE public.profile_links pl SET
  is_super_favorite = sqlc.arg(is_super_favorite)::bool,
  pin_position = CASE WHEN sqlc.arg(set_pin_position)::bool THEN sqlc.narg(pin_position)::int ELSE pl.pin_position END
WHERE pl.profile_id = sqlc.arg(space_id) AND pl.link_id = sqlc.arg(link_id)
  AND pl.profile_id IN (SELECT p.id FROM public.profiles p WHERE p.user_id = sqlc.arg(user_id));

-- name: CountOwnedLinks :one
SELECT count(DISTINCT l.id)::int AS n FROM public.links l
WHERE l.user_id = sqlc.arg(user_id) AND l.id = ANY (sqlc.arg(ids)::uuid[]);

-- New links after the space's existing ones, in the order given; ones
-- already filed are skipped.
-- name: AddSpaceLinks :exec
INSERT INTO public.profile_links (profile_id, link_id, order_index)
SELECT p.id, l.id,
       greatest(coalesce((SELECT max(pl.order_index) FROM public.profile_links pl WHERE pl.profile_id = p.id), 0), 0)
         + row_number() OVER (ORDER BY x.ord)
FROM unnest(sqlc.arg(link_ids)::uuid[]) WITH ORDINALITY AS x(link_id, ord)
JOIN public.profiles p ON p.id = sqlc.arg(space_id) AND p.user_id = sqlc.arg(user_id)
JOIN public.links l ON l.id = x.link_id AND l.user_id = sqlc.arg(user_id)
WHERE NOT EXISTS (
  SELECT 1 FROM public.profile_links pe WHERE pe.profile_id = p.id AND pe.link_id = l.id
)
ORDER BY x.ord;

-- name: RemoveSpaceLink :exec
DELETE FROM public.profile_links pl
WHERE pl.profile_id = sqlc.arg(space_id) AND pl.link_id = sqlc.arg(link_id)
  AND pl.profile_id IN (SELECT p.id FROM public.profiles p WHERE p.user_id = sqlc.arg(user_id));

-- name: CountOwnedNotes :one
SELECT count(DISTINCT n.id)::int AS n FROM public.notes n
WHERE n.user_id = sqlc.arg(user_id) AND n.id = ANY (sqlc.arg(ids)::uuid[]);

-- name: AddSpaceNotes :exec
INSERT INTO public.profile_notes (profile_id, note_id, order_index)
SELECT p.id, n.id,
       greatest(coalesce((SELECT max(pn.order_index) FROM public.profile_notes pn WHERE pn.profile_id = p.id), 0), 0)
         + row_number() OVER (ORDER BY x.ord)
FROM unnest(sqlc.arg(note_ids)::uuid[]) WITH ORDINALITY AS x(note_id, ord)
JOIN public.profiles p ON p.id = sqlc.arg(space_id) AND p.user_id = sqlc.arg(user_id)
JOIN public.notes n ON n.id = x.note_id AND n.user_id = sqlc.arg(user_id)
WHERE NOT EXISTS (
  SELECT 1 FROM public.profile_notes pe WHERE pe.profile_id = p.id AND pe.note_id = n.id
)
ORDER BY x.ord;

-- name: RemoveSpaceNote :exec
DELETE FROM public.profile_notes pn
WHERE pn.profile_id = sqlc.arg(space_id) AND pn.note_id = sqlc.arg(note_id)
  AND pn.profile_id IN (SELECT p.id FROM public.profiles p WHERE p.user_id = sqlc.arg(user_id));

-- name: CountOwnedTasks :one
SELECT count(DISTINCT t.id)::int AS n FROM public.tasks t
WHERE t.user_id = sqlc.arg(user_id) AND t.id = ANY (sqlc.arg(ids)::uuid[]);

-- name: AddSpaceTasks :exec
INSERT INTO public.profile_tasks (profile_id, task_id, order_index)
SELECT p.id, t.id,
       greatest(coalesce((SELECT max(pt.order_index) FROM public.profile_tasks pt WHERE pt.profile_id = p.id), 0), 0)
         + row_number() OVER (ORDER BY x.ord)
FROM unnest(sqlc.arg(task_ids)::uuid[]) WITH ORDINALITY AS x(task_id, ord)
JOIN public.profiles p ON p.id = sqlc.arg(space_id) AND p.user_id = sqlc.arg(user_id)
JOIN public.tasks t ON t.id = x.task_id AND t.user_id = sqlc.arg(user_id)
WHERE NOT EXISTS (
  SELECT 1 FROM public.profile_tasks pe WHERE pe.profile_id = p.id AND pe.task_id = t.id
)
ORDER BY x.ord;

-- name: RemoveSpaceTask :exec
DELETE FROM public.profile_tasks pt
WHERE pt.profile_id = sqlc.arg(space_id) AND pt.task_id = sqlc.arg(task_id)
  AND pt.profile_id IN (SELECT p.id FROM public.profiles p WHERE p.user_id = sqlc.arg(user_id));

-- ── decks ──────────────────────────────────────────────────────────────────

-- A given created_at sets updated_at too (decks.ts).
-- name: InsertDeck :one
INSERT INTO public.decks (id, user_id, name, space_id, position, layout, query, kind, color, created_at, updated_at)
VALUES (
  coalesce(sqlc.narg(id)::uuid, gen_random_uuid()), sqlc.arg(user_id), sqlc.arg(name),
  sqlc.narg(space_id)::uuid, sqlc.narg(position)::int, sqlc.arg(layout)::jsonb,
  sqlc.narg(query)::jsonb, sqlc.arg(kind), sqlc.narg(color),
  coalesce(sqlc.narg(created_at)::text::timestamptz, now()),
  coalesce(sqlc.narg(created_at)::text::timestamptz, now())
)
ON CONFLICT (id) DO NOTHING
RETURNING id, user_id, name, space_id, kind, query, color, layout, position, last_opened_at, created_at, updated_at;

-- name: GetDeckRow :one
SELECT d.id, d.user_id, d.name, d.space_id, d.kind, d.query, d.color, d.layout, d.position,
       d.last_opened_at, d.created_at, d.updated_at
FROM public.decks d
WHERE d.user_id = sqlc.arg(user_id) AND d.id = sqlc.arg(id);

-- name: UpdateDeck :one
UPDATE public.decks d SET
  name = CASE WHEN sqlc.arg(set_name)::bool THEN sqlc.narg(name)::text ELSE d.name END,
  space_id = CASE WHEN sqlc.arg(set_space_id)::bool THEN sqlc.narg(space_id)::uuid ELSE d.space_id END,
  layout = CASE WHEN sqlc.arg(set_layout)::bool THEN sqlc.narg(layout)::jsonb ELSE d.layout END,
  query = CASE WHEN sqlc.arg(set_query)::bool THEN sqlc.narg(query)::jsonb ELSE d.query END,
  kind = CASE WHEN sqlc.arg(set_kind)::bool THEN sqlc.narg(kind)::text ELSE d.kind END,
  color = CASE WHEN sqlc.arg(set_color)::bool THEN sqlc.narg(color)::text ELSE d.color END,
  position = CASE WHEN sqlc.arg(set_position)::bool THEN sqlc.narg(position)::int ELSE d.position END,
  last_opened_at = CASE WHEN sqlc.arg(set_last_opened_at)::bool THEN sqlc.narg(last_opened_at)::text::timestamptz ELSE d.last_opened_at END
WHERE d.user_id = sqlc.arg(user_id) AND d.id = sqlc.arg(id)
RETURNING d.id, d.user_id, d.name, d.space_id, d.kind, d.query, d.color, d.layout, d.position,
          d.last_opened_at, d.created_at, d.updated_at;

-- Its links and shares go with it (foreign keys); the links themselves stay.
-- name: DeleteDeck :execrows
DELETE FROM public.decks d
WHERE d.user_id = sqlc.arg(user_id) AND d.id = sqlc.arg(id);

-- Rows already in the deck are left as they are. A link that isn't the
-- user's is refused by the same-owner trigger.
-- name: AddDeckLinks :exec
INSERT INTO public.deck_links (id, user_id, deck_id, link_id, position, hidden)
SELECT coalesce(nullif((sqlc.arg(ids)::text[])[x.i], '')::uuid, gen_random_uuid()), sqlc.arg(user_id), d.id,
       (sqlc.arg(link_ids)::uuid[])[x.i], (sqlc.arg(positions)::int[])[x.i], (sqlc.arg(hiddens)::bool[])[x.i]
FROM generate_subscripts(sqlc.arg(link_ids)::uuid[], 1) AS x(i)
JOIN public.decks d ON d.id = sqlc.arg(deck_id) AND d.user_id = sqlc.arg(user_id)
ORDER BY x.i
ON CONFLICT (deck_id, link_id) DO NOTHING;

-- name: RemoveDeckLink :exec
DELETE FROM public.deck_links dl
WHERE dl.user_id = sqlc.arg(user_id) AND dl.deck_id = sqlc.arg(deck_id) AND dl.link_id = sqlc.arg(link_id);

-- One move: a new place, and hidden when sent.
-- name: MoveDeckLink :exec
UPDATE public.deck_links dl SET
  position = sqlc.arg(position)::int,
  hidden = CASE WHEN sqlc.arg(set_hidden)::bool THEN sqlc.arg(hidden)::bool ELSE dl.hidden END
WHERE dl.user_id = sqlc.arg(user_id) AND dl.deck_id = sqlc.arg(deck_id) AND dl.link_id = sqlc.arg(link_id);

-- name: RevokeDeckShare :exec
UPDATE public.deck_shares s SET revoked_at = now()
WHERE s.user_id = sqlc.arg(user_id) AND s.id = sqlc.arg(id) AND s.revoked_at IS NULL;

-- ── tokens ─────────────────────────────────────────────────────────────────

-- Never returns token_hash.
-- name: InsertApiToken :one
INSERT INTO public.api_tokens (user_id, name, token_hash)
VALUES (sqlc.arg(user_id), sqlc.arg(name), sqlc.arg(token_hash))
RETURNING id, user_id, name, created_at, last_used_at;

-- name: DeleteApiToken :exec
DELETE FROM public.api_tokens a
WHERE a.user_id = sqlc.arg(user_id) AND a.id = sqlc.arg(id);

-- name: RevokeAgentToken :exec
UPDATE public.agent_tokens a SET revoked_at = now()
WHERE a.user_id = sqlc.arg(user_id) AND a.id = sqlc.arg(id) AND a.revoked_at IS NULL;

-- The kill switch: every token not revoked yet.
-- name: RevokeAllAgentTokens :execrows
UPDATE public.agent_tokens a SET revoked_at = now()
WHERE a.user_id = sqlc.arg(user_id) AND a.revoked_at IS NULL;

-- ── Inbox ──────────────────────────────────────────────────────────────────

-- Only a pending proposal; the row stays.
-- name: DecideProposal :execrows
UPDATE public.inbox_proposals i SET status = sqlc.arg(status), decided_at = now()
WHERE i.user_id = sqlc.arg(user_id) AND i.id = sqlc.arg(id) AND i.status = 'pending';
