-- Notes, tasks, tags, jots, spaces, saved views and projects: the writes of
-- their Supabase adapters (packages/core/src/supabase/*.ts). Same rules as
-- writes_links.sql: user_id from the caller on every INSERT, a user_id
-- filter on every UPDATE and DELETE, join rows only through owned parents.

-- ── notes ──────────────────────────────────────────────────────────────────

-- name: InsertNote :one
INSERT INTO public.notes (id, user_id, title, body, order_index, created_at)
VALUES (
  coalesce(sqlc.narg(id)::uuid, gen_random_uuid()), sqlc.arg(user_id), sqlc.narg(title),
  coalesce(sqlc.narg(body)::text, ''), coalesce(sqlc.narg(order_index)::int, 0),
  coalesce(sqlc.narg(created_at)::text::timestamptz, now())
)
ON CONFLICT (id) DO NOTHING
RETURNING *;

-- name: GetNoteRow :one
SELECT n.* FROM public.notes n
WHERE n.user_id = sqlc.arg(user_id) AND n.id = sqlc.arg(id);

-- name: UpdateNote :one
UPDATE public.notes n SET
  title = CASE WHEN sqlc.arg(set_title)::bool THEN sqlc.narg(title)::text ELSE n.title END,
  body = CASE WHEN sqlc.arg(set_body)::bool THEN sqlc.narg(body)::text ELSE n.body END,
  order_index = CASE WHEN sqlc.arg(set_order_index)::bool THEN sqlc.narg(order_index)::int ELSE n.order_index END
WHERE n.user_id = sqlc.arg(user_id) AND n.id = sqlc.arg(id)
RETURNING *;

-- name: DeleteNote :execrows
DELETE FROM public.notes n
WHERE n.user_id = sqlc.arg(user_id) AND n.id = sqlc.arg(id);

-- name: ClearNoteTags :exec
DELETE FROM public.note_tags nt
WHERE nt.note_id IN (
  SELECT n.id FROM public.notes n WHERE n.user_id = sqlc.arg(user_id) AND n.id = sqlc.arg(note_id)
);

-- name: AddNoteTags :exec
INSERT INTO public.note_tags (note_id, tag_id)
SELECT n.id, t.id
FROM unnest(sqlc.arg(tag_ids)::uuid[]) WITH ORDINALITY AS x(tag_id, ord)
JOIN public.notes n ON n.id = sqlc.arg(note_id) AND n.user_id = sqlc.arg(user_id)
JOIN public.tags t ON t.id = x.tag_id AND t.user_id = sqlc.arg(user_id)
ORDER BY x.ord;

-- ── tasks ──────────────────────────────────────────────────────────────────

-- The top of the task stack: a new task goes just above it.
-- name: TopTaskOrder :one
SELECT coalesce(min(t.order_index), 1)::int AS top
FROM public.tasks t
WHERE t.user_id = sqlc.arg(user_id);

-- name: InsertTask :one
INSERT INTO public.tasks (id, user_id, title, detail, due_date, order_index, created_at)
VALUES (
  coalesce(sqlc.narg(id)::uuid, gen_random_uuid()), sqlc.arg(user_id), sqlc.arg(title),
  sqlc.narg(detail), sqlc.narg(due_date)::text::date, sqlc.arg(order_index)::int,
  coalesce(sqlc.narg(created_at)::text::timestamptz, now())
)
ON CONFLICT (id) DO NOTHING
RETURNING *;

-- name: GetTaskRow :one
SELECT t.* FROM public.tasks t
WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(id);

-- name: UpdateTask :one
UPDATE public.tasks t SET
  title = CASE WHEN sqlc.arg(set_title)::bool THEN sqlc.narg(title)::text ELSE t.title END,
  detail = CASE WHEN sqlc.arg(set_detail)::bool THEN sqlc.narg(detail)::text ELSE t.detail END,
  is_done = CASE WHEN sqlc.arg(set_is_done)::bool THEN sqlc.narg(is_done)::bool ELSE t.is_done END,
  due_date = CASE WHEN sqlc.arg(set_due_date)::bool THEN sqlc.narg(due_date)::text::date ELSE t.due_date END,
  order_index = CASE WHEN sqlc.arg(set_order_index)::bool THEN sqlc.narg(order_index)::int ELSE t.order_index END
WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(id)
RETURNING *;

-- name: DeleteTask :execrows
DELETE FROM public.tasks t
WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(id);

-- name: ClearTaskTags :exec
DELETE FROM public.task_tags tt
WHERE tt.task_id IN (
  SELECT t.id FROM public.tasks t WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(task_id)
);

-- name: AddTaskTags :exec
INSERT INTO public.task_tags (task_id, tag_id)
SELECT t.id, g.id
FROM unnest(sqlc.arg(tag_ids)::uuid[]) WITH ORDINALITY AS x(tag_id, ord)
JOIN public.tasks t ON t.id = sqlc.arg(task_id) AND t.user_id = sqlc.arg(user_id)
JOIN public.tags g ON g.id = x.tag_id AND g.user_id = sqlc.arg(user_id)
ORDER BY x.ord;

-- ── tags ───────────────────────────────────────────────────────────────────

-- name: InsertTag :one
INSERT INTO public.tags (user_id, name, color)
VALUES (sqlc.arg(user_id), sqlc.arg(name), sqlc.arg(color))
RETURNING *;

-- name: UpdateTag :one
UPDATE public.tags t SET
  name = CASE WHEN sqlc.arg(set_name)::bool THEN sqlc.narg(name)::text ELSE t.name END,
  color = CASE WHEN sqlc.arg(set_color)::bool THEN sqlc.narg(color)::text ELSE t.color END
WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(id)
RETURNING *;

-- Deleting a tag: first off every link that carries it as its single tag...
-- name: DetachTagFromLinks :exec
UPDATE public.links l SET tag_id = NULL
WHERE l.user_id = sqlc.arg(user_id) AND l.tag_id = sqlc.arg(tag_id);

-- ...and out of link_tags...
-- name: DeleteLinkTagsForTag :exec
DELETE FROM public.link_tags lt
WHERE lt.tag_id IN (
  SELECT t.id FROM public.tags t WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(tag_id)
)
AND lt.link_id IN (SELECT l.id FROM public.links l WHERE l.user_id = sqlc.arg(user_id));

-- ...then the tag.
-- name: DeleteTag :execrows
DELETE FROM public.tags t
WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(id);

-- ── jots (self_messages) ───────────────────────────────────────────────────

-- name: InsertJot :one
INSERT INTO public.self_messages (id, user_id, profile_id, body, created_at)
VALUES (
  coalesce(sqlc.narg(id)::uuid, gen_random_uuid()), sqlc.arg(user_id), sqlc.narg(profile_id)::uuid,
  sqlc.arg(body), coalesce(sqlc.narg(created_at)::text::timestamptz, now())
)
ON CONFLICT (id) DO NOTHING
RETURNING *;

-- name: GetJotRow :one
SELECT m.* FROM public.self_messages m
WHERE m.user_id = sqlc.arg(user_id) AND m.id = sqlc.arg(id);

-- Only the two things a jot lets you change: its text and where it lives.
-- name: UpdateJot :one
UPDATE public.self_messages m SET
  body = CASE WHEN sqlc.arg(set_body)::bool THEN sqlc.narg(body)::text ELSE m.body END,
  profile_id = CASE WHEN sqlc.arg(set_profile_id)::bool THEN sqlc.narg(profile_id)::uuid ELSE m.profile_id END
WHERE m.user_id = sqlc.arg(user_id) AND m.id = sqlc.arg(id)
RETURNING *;

-- name: DeleteJot :execrows
DELETE FROM public.self_messages m
WHERE m.user_id = sqlc.arg(user_id) AND m.id = sqlc.arg(id);

-- ── spaces (profiles) ──────────────────────────────────────────────────────

-- name: InsertSpace :one
INSERT INTO public.profiles (id, user_id, name, color)
VALUES (coalesce(sqlc.narg(id)::uuid, gen_random_uuid()), sqlc.arg(user_id), sqlc.arg(name), sqlc.narg(color))
ON CONFLICT (id) DO NOTHING
RETURNING *;

-- name: GetSpaceRow :one
SELECT p.* FROM public.profiles p
WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id);

-- name: UpdateSpace :one
UPDATE public.profiles p SET
  name = CASE WHEN sqlc.arg(set_name)::bool THEN sqlc.narg(name)::text ELSE p.name END,
  color = CASE WHEN sqlc.arg(set_color)::bool THEN sqlc.narg(color)::text ELSE p.color END,
  position = CASE WHEN sqlc.arg(set_position)::bool THEN sqlc.narg(position)::int ELSE p.position END,
  hidden = CASE WHEN sqlc.arg(set_hidden)::bool THEN sqlc.narg(hidden)::bool ELSE p.hidden END
WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id)
RETURNING *;

-- name: DeleteSpace :execrows
DELETE FROM public.profiles p
WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id);

-- ── saved views ────────────────────────────────────────────────────────────

-- name: InsertSavedView :one
INSERT INTO public.saved_views (id, user_id, name, definition, position)
VALUES (
  coalesce(sqlc.narg(id)::uuid, gen_random_uuid()), sqlc.arg(user_id), sqlc.arg(name),
  sqlc.arg(definition)::jsonb, coalesce(sqlc.narg(position)::int, 0)
)
ON CONFLICT (id) DO NOTHING
RETURNING *;

-- name: GetSavedViewRow :one
SELECT v.* FROM public.saved_views v
WHERE v.user_id = sqlc.arg(user_id) AND v.id = sqlc.arg(id);

-- name: UpdateSavedView :one
UPDATE public.saved_views v SET
  name = CASE WHEN sqlc.arg(set_name)::bool THEN sqlc.narg(name)::text ELSE v.name END,
  definition = CASE WHEN sqlc.arg(set_definition)::bool THEN sqlc.narg(definition)::jsonb ELSE v.definition END,
  position = CASE WHEN sqlc.arg(set_position)::bool THEN sqlc.narg(position)::int ELSE v.position END
WHERE v.user_id = sqlc.arg(user_id) AND v.id = sqlc.arg(id)
RETURNING *;

-- name: DeleteSavedView :execrows
DELETE FROM public.saved_views v
WHERE v.user_id = sqlc.arg(user_id) AND v.id = sqlc.arg(id);

-- ── projects (legacy) ──────────────────────────────────────────────────────

-- name: InsertProject :one
INSERT INTO public.projects (user_id, name, description, is_starred)
VALUES (sqlc.arg(user_id), sqlc.arg(name), sqlc.narg(description), coalesce(sqlc.narg(is_starred)::bool, false))
RETURNING *;

-- name: UpdateProject :one
UPDATE public.projects p SET
  name = CASE WHEN sqlc.arg(set_name)::bool THEN sqlc.narg(name)::text ELSE p.name END,
  description = CASE WHEN sqlc.arg(set_description)::bool THEN sqlc.narg(description)::text ELSE p.description END,
  is_starred = CASE WHEN sqlc.arg(set_is_starred)::bool THEN sqlc.narg(is_starred)::bool ELSE p.is_starred END
WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id)
RETURNING *;

-- name: DeleteProject :execrows
DELETE FROM public.projects p
WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id);
