-- Links, as the Repository reads them (packages/core/src/supabase/links.ts,
-- linkColumns.ts LINK_COLUMNS, plus changed_at for deltas).
--
-- Keyset pages: each ordering has its own query so its index is used, and the
-- cursor is the last row's sort key and id. A NULL created_at sorts first
-- under DESC and a NULL order_index last under ASC, exactly as PostgREST's
-- `order=created_at.desc` / `order=order_index.asc` do; the COALESCE keeps
-- those rows inside the keyset.
--
-- Every filter is optional (NULL = off): ids (getByIds), tag_id (getByTag),
-- project_ids (getByProject/getByProjects), changed_since (getDelta).

-- name: ListLinksByCreated :many
SELECT l.id, l.project_id, l.user_id, l.url, l.title, l.description, l.favicon_url,
       l.preview_image_url, l.tag_id, l.is_super_favorite, l.pin_position, l.source,
       l.source_id, l.lists, l.captured_by, l.captured_client, l.url_key, l.excerpt,
       l.content_meta, l.content_status, l.content_fetched_at, l.to_read_at, l.read_at,
       l.created_at, l.updated_at, l.order_index, l.changed_at
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id)
  AND (sqlc.narg(ids)::uuid[] IS NULL OR l.id = ANY (sqlc.narg(ids)::uuid[]))
  AND (sqlc.narg(tag_id)::uuid IS NULL OR l.tag_id = sqlc.narg(tag_id)::uuid)
  AND (sqlc.narg(project_ids)::uuid[] IS NULL OR l.project_id = ANY (sqlc.narg(project_ids)::uuid[]))
  AND (sqlc.narg(changed_since)::text IS NULL OR l.changed_at >= sqlc.narg(changed_since)::text::timestamptz)
  AND (NOT sqlc.arg(has_cursor)::bool
       OR coalesce(l.created_at, 'infinity'::timestamptz) < sqlc.arg(cursor_key)::text::timestamptz
       OR (coalesce(l.created_at, 'infinity'::timestamptz) = sqlc.arg(cursor_key)::text::timestamptz
           AND l.id > sqlc.arg(cursor_id)::uuid))
ORDER BY coalesce(l.created_at, 'infinity'::timestamptz) DESC, l.id
LIMIT sqlc.arg(row_limit)::int;

-- name: ListLinksByChanged :many
SELECT l.id, l.project_id, l.user_id, l.url, l.title, l.description, l.favicon_url,
       l.preview_image_url, l.tag_id, l.is_super_favorite, l.pin_position, l.source,
       l.source_id, l.lists, l.captured_by, l.captured_client, l.url_key, l.excerpt,
       l.content_meta, l.content_status, l.content_fetched_at, l.to_read_at, l.read_at,
       l.created_at, l.updated_at, l.order_index, l.changed_at
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id)
  AND (sqlc.narg(ids)::uuid[] IS NULL OR l.id = ANY (sqlc.narg(ids)::uuid[]))
  AND (sqlc.narg(tag_id)::uuid IS NULL OR l.tag_id = sqlc.narg(tag_id)::uuid)
  AND (sqlc.narg(project_ids)::uuid[] IS NULL OR l.project_id = ANY (sqlc.narg(project_ids)::uuid[]))
  AND (sqlc.narg(changed_since)::text IS NULL OR l.changed_at >= sqlc.narg(changed_since)::text::timestamptz)
  AND (NOT sqlc.arg(has_cursor)::bool
       OR l.changed_at < sqlc.arg(cursor_key)::text::timestamptz
       OR (l.changed_at = sqlc.arg(cursor_key)::text::timestamptz AND l.id > sqlc.arg(cursor_id)::uuid))
ORDER BY l.changed_at DESC, l.id
LIMIT sqlc.arg(row_limit)::int;

-- name: ListLinksByManual :many
SELECT l.id, l.project_id, l.user_id, l.url, l.title, l.description, l.favicon_url,
       l.preview_image_url, l.tag_id, l.is_super_favorite, l.pin_position, l.source,
       l.source_id, l.lists, l.captured_by, l.captured_client, l.url_key, l.excerpt,
       l.content_meta, l.content_status, l.content_fetched_at, l.to_read_at, l.read_at,
       l.created_at, l.updated_at, l.order_index, l.changed_at
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id)
  AND (sqlc.narg(ids)::uuid[] IS NULL OR l.id = ANY (sqlc.narg(ids)::uuid[]))
  AND (sqlc.narg(tag_id)::uuid IS NULL OR l.tag_id = sqlc.narg(tag_id)::uuid)
  AND (sqlc.narg(project_ids)::uuid[] IS NULL OR l.project_id = ANY (sqlc.narg(project_ids)::uuid[]))
  AND (sqlc.narg(changed_since)::text IS NULL OR l.changed_at >= sqlc.narg(changed_since)::text::timestamptz)
  AND (NOT sqlc.arg(has_cursor)::bool
       OR coalesce(l.order_index::bigint, 9223372036854775807) > sqlc.arg(cursor_key)::text::bigint
       OR (coalesce(l.order_index::bigint, 9223372036854775807) = sqlc.arg(cursor_key)::text::bigint
           AND l.id > sqlc.arg(cursor_id)::uuid))
ORDER BY coalesce(l.order_index::bigint, 9223372036854775807), l.id
LIMIT sqlc.arg(row_limit)::int;

-- name: CountLinks :one
SELECT count(*)::bigint AS total
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id)
  AND (sqlc.narg(ids)::uuid[] IS NULL OR l.id = ANY (sqlc.narg(ids)::uuid[]))
  AND (sqlc.narg(tag_id)::uuid IS NULL OR l.tag_id = sqlc.narg(tag_id)::uuid)
  AND (sqlc.narg(project_ids)::uuid[] IS NULL OR l.project_id = ANY (sqlc.narg(project_ids)::uuid[]))
  AND (sqlc.narg(changed_since)::text IS NULL OR l.changed_at >= sqlc.narg(changed_since)::text::timestamptz);

-- The tags through link_tags for a page of links (link_tags(*, tag:tags(*))).
-- name: ListLinkTagsForLinks :many
SELECT lt.id, lt.link_id, lt.tag_id, lt.created_at,
       t.id AS t_id, t.user_id AS t_user_id, t.name AS t_name, t.color AS t_color,
       t.created_at AS t_created_at, t.updated_at AS t_updated_at
FROM public.link_tags lt
JOIN public.links l ON l.id = lt.link_id AND l.user_id = sqlc.arg(user_id)
LEFT JOIN public.tags t ON t.id = lt.tag_id AND t.user_id = sqlc.arg(user_id)
WHERE lt.link_id = ANY (sqlc.arg(link_ids)::uuid[])
ORDER BY lt.created_at, lt.id;

-- Deleted links since a moment (getDelta's tombstones), newest first.
-- name: ListLinkDeletions :many
SELECT d.id, d.link_id, d.deleted_at
FROM public.link_deletions d
WHERE d.user_id = sqlc.arg(user_id)
  AND (sqlc.narg(since)::text IS NULL OR d.deleted_at >= sqlc.narg(since)::text::timestamptz)
  AND (NOT sqlc.arg(has_cursor)::bool
       OR d.deleted_at < sqlc.arg(cursor_key)::text::timestamptz
       OR (d.deleted_at = sqlc.arg(cursor_key)::text::timestamptz AND d.id > sqlc.arg(cursor_id)::uuid))
ORDER BY d.deleted_at DESC, d.id
LIMIT sqlc.arg(row_limit)::int;

-- One query for the five totals the app shows (counts.ts made five calls).
-- name: GetCounts :one
SELECT
  (SELECT count(*) FROM public.links WHERE links.user_id = sqlc.arg(user_id))::bigint AS links,
  (SELECT count(*) FROM public.notes WHERE notes.user_id = sqlc.arg(user_id))::bigint AS notes,
  (SELECT count(*) FROM public.tasks WHERE tasks.user_id = sqlc.arg(user_id))::bigint AS tasks,
  (SELECT count(*) FROM public.tasks WHERE tasks.user_id = sqlc.arg(user_id) AND NOT tasks.is_done)::bigint AS open_tasks,
  (SELECT count(*) FROM public.self_messages WHERE self_messages.user_id = sqlc.arg(user_id))::bigint AS jots;
