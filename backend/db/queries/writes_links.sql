-- Link writes, as the Supabase adapter makes them (packages/core/src/
-- supabase/links.ts). Every statement carries the caller's user id: an
-- INSERT sets user_id from it, an UPDATE or DELETE filters by it, and a
-- link_tags write goes through the owning link (and tag) filtered by it. RLS
-- and the same-owner triggers apply behind each one (auth.UserTx.Write).
--
-- Presence-aware updates: `set_<col>` says the client sent the field; when
-- false the column keeps its value, when true it takes the new one (NULL
-- included).

-- The hidden "Library" project every link needs (links.project_id is NOT NULL).
-- name: FindLibraryProject :many
SELECT p.id FROM public.projects p
WHERE p.user_id = sqlc.arg(user_id) AND p.name = 'Library'
ORDER BY p.created_at, p.id
LIMIT 1;

-- name: CreateLibraryProject :one
INSERT INTO public.projects (user_id, name, description, is_starred)
VALUES (sqlc.arg(user_id), 'Library', 'Default link library (hidden)', false)
RETURNING id;

-- The top of a project's order stack: a new link goes just above it.
-- name: TopLinkOrder :one
SELECT coalesce(min(l.order_index), 1)::int AS top
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id) AND l.project_id = sqlc.arg(project_id);

-- A retried create (same id) inserts nothing; the handler then reads the row
-- back, which it finds only if it is this user's.
-- name: InsertLink :one
INSERT INTO public.links (
  id, user_id, project_id, url, title, description, favicon_url, preview_image_url, tag_id,
  order_index, source, source_id, lists, captured_by, captured_client, url_key, excerpt,
  content_meta, content_status, content_fetched_at, to_read_at, read_at, created_at
) VALUES (
  coalesce(sqlc.narg(id)::uuid, gen_random_uuid()), sqlc.arg(user_id), sqlc.arg(project_id),
  sqlc.arg(url), sqlc.narg(title), sqlc.narg(description), sqlc.narg(favicon_url),
  sqlc.narg(preview_image_url), sqlc.narg(tag_id)::uuid, sqlc.arg(order_index)::int,
  sqlc.narg(source), sqlc.narg(source_id), coalesce(sqlc.narg(lists)::text[], '{}'::text[]),
  sqlc.narg(captured_by), sqlc.narg(captured_client), sqlc.narg(url_key), sqlc.narg(excerpt),
  sqlc.narg(content_meta)::jsonb, sqlc.narg(content_status),
  sqlc.narg(content_fetched_at)::text::timestamptz, sqlc.narg(to_read_at)::text::timestamptz,
  sqlc.narg(read_at)::text::timestamptz,
  coalesce(sqlc.narg(created_at)::text::timestamptz, now())
)
ON CONFLICT (id) DO NOTHING
RETURNING *;

-- createMany: one statement per row in one batch; a row sent before is left as it is.
-- name: InsertLinkIgnore :batchexec
INSERT INTO public.links (
  id, user_id, project_id, url, title, description, favicon_url, preview_image_url, tag_id,
  order_index, source, source_id, lists, captured_by, captured_client, url_key, excerpt,
  content_meta, content_status, content_fetched_at, to_read_at, read_at, created_at
) VALUES (
  sqlc.arg(id)::uuid, sqlc.arg(user_id), sqlc.arg(project_id),
  sqlc.arg(url), sqlc.narg(title), sqlc.narg(description), sqlc.narg(favicon_url),
  sqlc.narg(preview_image_url), sqlc.narg(tag_id)::uuid, sqlc.arg(order_index)::int,
  sqlc.narg(source), sqlc.narg(source_id), coalesce(sqlc.narg(lists)::text[], '{}'::text[]),
  sqlc.narg(captured_by), sqlc.narg(captured_client), sqlc.narg(url_key), sqlc.narg(excerpt),
  sqlc.narg(content_meta)::jsonb, sqlc.narg(content_status),
  sqlc.narg(content_fetched_at)::text::timestamptz, sqlc.narg(to_read_at)::text::timestamptz,
  sqlc.narg(read_at)::text::timestamptz,
  coalesce(sqlc.narg(created_at)::text::timestamptz, now())
)
ON CONFLICT (id) DO NOTHING;

-- name: GetLinkRow :one
SELECT l.* FROM public.links l
WHERE l.user_id = sqlc.arg(user_id) AND l.id = sqlc.arg(id);

-- name: LinkExists :one
SELECT EXISTS (
  SELECT 1 FROM public.links l WHERE l.user_id = sqlc.arg(user_id) AND l.id = sqlc.arg(id)
) AS found;

-- name: UpdateLink :one
UPDATE public.links l SET
  project_id = CASE WHEN sqlc.arg(set_project_id)::bool THEN sqlc.narg(project_id)::uuid ELSE l.project_id END,
  url = CASE WHEN sqlc.arg(set_url)::bool THEN sqlc.narg(url)::text ELSE l.url END,
  lists = CASE WHEN sqlc.arg(set_lists)::bool THEN sqlc.narg(lists)::text[] ELSE l.lists END,
  title = CASE WHEN sqlc.arg(set_title)::bool THEN sqlc.narg(title)::text ELSE l.title END,
  description = CASE WHEN sqlc.arg(set_description)::bool THEN sqlc.narg(description)::text ELSE l.description END,
  favicon_url = CASE WHEN sqlc.arg(set_favicon_url)::bool THEN sqlc.narg(favicon_url)::text ELSE l.favicon_url END,
  preview_image_url = CASE WHEN sqlc.arg(set_preview_image_url)::bool THEN sqlc.narg(preview_image_url)::text ELSE l.preview_image_url END,
  tag_id = CASE WHEN sqlc.arg(set_tag_id)::bool THEN sqlc.narg(tag_id)::uuid ELSE l.tag_id END,
  order_index = CASE WHEN sqlc.arg(set_order_index)::bool THEN sqlc.narg(order_index)::int ELSE l.order_index END,
  is_super_favorite = CASE WHEN sqlc.arg(set_is_super_favorite)::bool THEN sqlc.narg(is_super_favorite)::bool ELSE l.is_super_favorite END,
  pin_position = CASE WHEN sqlc.arg(set_pin_position)::bool THEN sqlc.narg(pin_position)::int ELSE l.pin_position END,
  excerpt = CASE WHEN sqlc.arg(set_excerpt)::bool THEN sqlc.narg(excerpt)::text ELSE l.excerpt END,
  content_meta = CASE WHEN sqlc.arg(set_content_meta)::bool THEN sqlc.narg(content_meta)::jsonb ELSE l.content_meta END,
  content_status = CASE WHEN sqlc.arg(set_content_status)::bool THEN sqlc.narg(content_status)::text ELSE l.content_status END,
  content_fetched_at = CASE WHEN sqlc.arg(set_content_fetched_at)::bool THEN sqlc.narg(content_fetched_at)::text::timestamptz ELSE l.content_fetched_at END,
  to_read_at = CASE WHEN sqlc.arg(set_to_read_at)::bool THEN sqlc.narg(to_read_at)::text::timestamptz ELSE l.to_read_at END,
  read_at = CASE WHEN sqlc.arg(set_read_at)::bool THEN sqlc.narg(read_at)::text::timestamptz ELSE l.read_at END
WHERE l.user_id = sqlc.arg(user_id) AND l.id = sqlc.arg(id)
RETURNING *;

-- The record_link_deletion trigger writes the tombstone (link_deletions).
-- name: DeleteLink :execrows
DELETE FROM public.links l
WHERE l.user_id = sqlc.arg(user_id) AND l.id = sqlc.arg(id);

-- name: ReorderLinks :execrows
UPDATE public.links l SET order_index = (sqlc.arg(order_indexes)::int[])[m.i]
FROM generate_subscripts(sqlc.arg(ids)::uuid[], 1) AS m(i)
WHERE l.user_id = sqlc.arg(user_id) AND l.id = (sqlc.arg(ids)::uuid[])[m.i];

-- How many of these tags are the user's (setTags refuses any other).
-- name: CountOwnedTags :one
SELECT count(DISTINCT t.id)::int AS n FROM public.tags t
WHERE t.user_id = sqlc.arg(user_id) AND t.id = ANY (sqlc.arg(ids)::uuid[]);

-- name: ClearLinkTags :exec
DELETE FROM public.link_tags lt
WHERE lt.link_id IN (
  SELECT l.id FROM public.links l WHERE l.user_id = sqlc.arg(user_id) AND l.id = sqlc.arg(link_id)
);

-- In the order given; a repeated tag id is a unique violation, as on Supabase.
-- name: AddLinkTags :exec
INSERT INTO public.link_tags (link_id, tag_id)
SELECT l.id, t.id
FROM unnest(sqlc.arg(tag_ids)::uuid[]) WITH ORDINALITY AS x(tag_id, ord)
JOIN public.links l ON l.id = sqlc.arg(link_id) AND l.user_id = sqlc.arg(user_id)
JOIN public.tags t ON t.id = x.tag_id AND t.user_id = sqlc.arg(user_id)
ORDER BY x.ord;

-- The legacy single tag follows the first of the link's tags.
-- name: SetLinkSingleTag :exec
UPDATE public.links l SET tag_id = sqlc.narg(tag_id)::uuid
WHERE l.user_id = sqlc.arg(user_id) AND l.id = sqlc.arg(id);
