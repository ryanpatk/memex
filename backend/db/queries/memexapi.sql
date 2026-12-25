-- memex-api on Postgres (internal/memexapi, internal/pgstore): the capture
-- store (api/src/store.ts), token auth (api/src/index.ts, mcp/auth.ts) and
-- the small routes. Every statement carries the caller's user id, as
-- `userScope` (api/src/db.ts) added it to every PostgREST call; the two
-- token-hash lookups are the exception, because they are how the user is
-- found (the guard test lists them by name).

-- ── token auth ──────────────────────────────────────────────────────────

-- An extension / Shortcut token (mx_…) by its SHA-256. No user yet: run
-- through auth.ServiceTx; allowlisted in the guard test.
-- name: LookupAPITokenByHash :one
SELECT t.id, t.user_id
FROM public.api_tokens t
WHERE t.token_hash = sqlc.arg(token_hash)
LIMIT 1;

-- name: TouchAPIToken :exec
UPDATE public.api_tokens t SET last_used_at = now()
WHERE t.id = sqlc.arg(id) AND t.user_id = sqlc.arg(user_id);

-- An agent token (mxa_…) by its SHA-256, never the hash itself. No user
-- yet: auth.ServiceTx; allowlisted in the guard test.
-- name: LookupAgentTokenByHash :one
SELECT t.id, t.user_id, t.client_name, t.scope, t.expires_at, t.revoked_at, t.last_used_at
FROM public.agent_tokens t
WHERE t.token_hash = sqlc.arg(token_hash)
LIMIT 1;

-- name: TouchAgentToken :exec
UPDATE public.agent_tokens t SET last_used_at = sqlc.arg(at)::timestamptz
WHERE t.id = sqlc.arg(id) AND t.user_id = sqlc.arg(user_id);

-- One mcp_audit_log row (no INSERT policy for users: auth.ServiceTx).
-- name: InsertAuditRow :exec
INSERT INTO public.mcp_audit_log (
  user_id, token_id, client_name, method, tool, args_summary, status, error,
  result_count, duration_ms, result_ref
) VALUES (
  sqlc.arg(user_id), sqlc.narg(token_id)::uuid, sqlc.narg(client_name), sqlc.arg(method), sqlc.narg(tool),
  sqlc.arg(args_summary)::jsonb, sqlc.arg(status), sqlc.narg(error), sqlc.narg(result_count)::int,
  sqlc.narg(duration_ms)::int, sqlc.narg(result_ref)
);

-- ── the capture store (api/src/store.ts) ───────────────────────────────

-- Links that might be the same thing as one or more matches: the same
-- (source, source_id), url_key, an exact spelling, or an id fragment inside
-- the URL. Over-fetches on purpose; the service re-checks every row.
-- name: CaptureCandidates :many
SELECT l.id, l.url, l.title, l.description, l.favicon_url, l.preview_image_url, l.source,
       l.source_id, l.lists, l.captured_by, l.captured_client, l.url_key, l.created_at,
       l.excerpt, l.content_meta, l.content_status, l.content_fetched_at
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id)
  AND (
    -- (source, source_id) pairs, sent as "<source>\x1f<source_id>"
    (l.source_id = ANY (sqlc.arg(source_ids)::text[])
     AND l.source || chr(31) || l.source_id = ANY (sqlc.arg(source_keys)::text[]))
    OR l.url_key = ANY (sqlc.arg(url_keys)::text[])
    OR l.url = ANY (sqlc.arg(urls)::text[])
    OR l.url LIKE ANY (sqlc.arg(like_patterns)::text[])
  )
ORDER BY l.created_at ASC, l.id ASC
LIMIT sqlc.arg(row_limit);

-- name: CaptureGetLink :one
SELECT l.id, l.url, l.title, l.description, l.favicon_url, l.preview_image_url, l.source,
       l.source_id, l.lists, l.captured_by, l.captured_client, l.url_key, l.created_at,
       l.excerpt, l.content_meta, l.content_status, l.content_fetched_at
FROM public.links l
WHERE l.id = sqlc.arg(id) AND l.user_id = sqlc.arg(user_id);

-- The smallest order_index of the Library project: a new capture goes just above it.
-- name: CaptureTopOrder :one
SELECT coalesce(min(l.order_index), 1)::bigint AS top
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id) AND l.project_id = sqlc.arg(project_id);

-- A captured link. created_at / updated_at only when the capture dates it;
-- hg_saved_at is never sent (the database's own time).
-- name: CaptureInsertLink :one
INSERT INTO public.links (
  user_id, project_id, url, title, description, favicon_url, preview_image_url, source, source_id,
  lists, captured_by, captured_client, url_key, excerpt, content_meta, content_status, order_index,
  created_at, updated_at, posted_at, platform_saved_at
) VALUES (
  sqlc.arg(user_id), sqlc.arg(project_id), sqlc.arg(url), sqlc.narg(title), sqlc.narg(description),
  sqlc.narg(favicon_url), sqlc.narg(preview_image_url), sqlc.narg(source), sqlc.narg(source_id),
  sqlc.arg(lists)::text[], sqlc.narg(captured_by), sqlc.narg(captured_client), sqlc.narg(url_key),
  sqlc.narg(excerpt), sqlc.narg(content_meta)::jsonb, sqlc.narg(content_status), sqlc.arg(order_index)::int,
  coalesce(sqlc.narg(created_at)::timestamptz, now()), coalesce(sqlc.narg(created_at)::timestamptz, now()),
  sqlc.narg(posted_at)::timestamptz, sqlc.narg(platform_saved_at)::timestamptz
)
RETURNING id, url, title, description, favicon_url, preview_image_url, source, source_id, lists,
          captured_by, captured_client, url_key, created_at, excerpt, content_meta, content_status,
          content_fetched_at;

-- name: CaptureSetLists :exec
UPDATE public.links l SET lists = sqlc.arg(lists)::text[]
WHERE l.id = sqlc.arg(id) AND l.user_id = sqlc.arg(user_id);

-- name: OwnedLinkIDs :many
SELECT l.id FROM public.links l WHERE l.user_id = sqlc.arg(user_id) AND l.id = ANY (sqlc.arg(ids)::uuid[]);

-- name: OwnedSpaceIDs :many
SELECT p.id FROM public.profiles p WHERE p.user_id = sqlc.arg(user_id) AND p.id = ANY (sqlc.arg(ids)::uuid[]);

-- name: OwnedTagIDs :many
SELECT t.id FROM public.tags t WHERE t.user_id = sqlc.arg(user_id) AND t.id = ANY (sqlc.arg(ids)::uuid[]);

-- File a link in a space; already filed counts as done.
-- name: CaptureAddToSpace :exec
INSERT INTO public.profile_links (profile_id, link_id)
SELECT p.id, l.id
FROM public.profiles p
JOIN public.links l ON l.id = sqlc.arg(link_id) AND l.user_id = sqlc.arg(user_id)
WHERE p.id = sqlc.arg(space_id) AND p.user_id = sqlc.arg(user_id)
ON CONFLICT (profile_id, link_id) DO NOTHING;

-- name: CaptureAddTags :exec
INSERT INTO public.link_tags (link_id, tag_id)
SELECT l.id, t.id
FROM public.links l
JOIN public.tags t ON t.user_id = sqlc.arg(user_id) AND t.id = ANY (sqlc.arg(tag_ids)::uuid[])
WHERE l.id = sqlc.arg(link_id) AND l.user_id = sqlc.arg(user_id)
ON CONFLICT (link_id, tag_id) DO NOTHING;

-- name: CaptureDeleteLink :many
DELETE FROM public.links l WHERE l.id = sqlc.arg(id) AND l.user_id = sqlc.arg(user_id) RETURNING l.id;

-- What the read behind a capture writes: the content columns when a read
-- finished (set_content), and title, description, icon and picture only when
-- given (the enricher already checked they were empty).
-- name: CaptureUpdateContent :exec
UPDATE public.links l SET
  excerpt = CASE WHEN sqlc.arg(set_content)::bool THEN sqlc.narg(excerpt) ELSE l.excerpt END,
  content_meta = CASE WHEN sqlc.arg(set_content)::bool THEN sqlc.narg(content_meta)::jsonb ELSE l.content_meta END,
  content_status = CASE WHEN sqlc.arg(set_content)::bool THEN sqlc.narg(content_status) ELSE l.content_status END,
  content_fetched_at = CASE WHEN sqlc.arg(set_content)::bool THEN sqlc.narg(content_fetched_at)::timestamptz ELSE l.content_fetched_at END,
  title = coalesce(sqlc.narg(title), l.title),
  description = coalesce(sqlc.narg(description), l.description),
  favicon_url = coalesce(sqlc.narg(favicon_url), l.favicon_url),
  preview_image_url = coalesce(sqlc.narg(preview_image_url), l.preview_image_url)
WHERE l.id = sqlc.arg(id) AND l.user_id = sqlc.arg(user_id);

-- ── the small routes ────────────────────────────────────────────────────

-- name: APIListSpaces :many
SELECT p.id, p.name FROM public.profiles p WHERE p.user_id = sqlc.arg(user_id) ORDER BY p.name ASC, p.id;

-- name: APIListTags :many
SELECT t.id, t.name FROM public.tags t WHERE t.user_id = sqlc.arg(user_id) ORDER BY t.name ASC, t.id;

-- A jot written by a client (the Shortcut's text, an agent's add_jot).
-- name: InsertCapturedJot :one
INSERT INTO public.self_messages (user_id, body, profile_id, captured_by, captured_client)
VALUES (sqlc.arg(user_id), sqlc.arg(body), sqlc.narg(profile_id)::uuid, sqlc.arg(captured_by), sqlc.narg(captured_client))
RETURNING id, created_at;

-- Live (not revoked, not expired) agent tokens, counted up to a cap.
-- name: CountLiveAgentTokens :one
SELECT count(*)::int FROM (
  SELECT 1 FROM public.agent_tokens t
  WHERE t.user_id = sqlc.arg(user_id) AND t.revoked_at IS NULL
    AND (t.expires_at IS NULL OR t.expires_at > sqlc.arg(now)::timestamptz)
  LIMIT sqlc.arg(row_limit)
) live;

-- name: InsertAgentToken :one
INSERT INTO public.agent_tokens (user_id, client_name, scope, token_hash, expires_at)
VALUES (sqlc.arg(user_id), sqlc.arg(client_name), sqlc.arg(scope), sqlc.arg(token_hash), sqlc.narg(expires_at)::timestamptz)
RETURNING id, client_name, scope, created_at, expires_at;

-- name: APIDeckExists :one
SELECT count(*)::int FROM public.decks d WHERE d.id = sqlc.arg(id) AND d.user_id = sqlc.arg(user_id);

-- Every live share's deck, up to a cap (counted per deck by the caller).
-- name: LiveDeckShareDecks :many
SELECT s.deck_id FROM public.deck_shares s
WHERE s.user_id = sqlc.arg(user_id) AND s.revoked_at IS NULL
  AND (s.expires_at IS NULL OR s.expires_at > sqlc.arg(now)::timestamptz)
LIMIT sqlc.arg(row_limit);

-- name: InsertDeckShare :one
INSERT INTO public.deck_shares (user_id, deck_id, token_hash, label, expires_at)
VALUES (sqlc.arg(user_id), sqlc.arg(deck_id), sqlc.arg(token_hash), sqlc.narg(label), sqlc.narg(expires_at)::timestamptz)
RETURNING id, deck_id, label, created_at, expires_at;
