-- Notes, tasks, jots, tags, spaces, saved views, projects: each the columns,
-- filter and order of its Supabase adapter (packages/core/src/supabase/*.ts),
-- with id appended where the adapter left ties to chance.

-- name: ListNotes :many
SELECT n.* FROM public.notes n
WHERE n.user_id = sqlc.arg(user_id)
ORDER BY n.updated_at DESC, n.id;

-- note_tags(tag:tags(*)) for the user's notes.
-- name: ListNoteTags :many
SELECT nt.note_id, t.id, t.user_id, t.name, t.color, t.created_at, t.updated_at
FROM public.note_tags nt
JOIN public.notes n ON n.id = nt.note_id AND n.user_id = sqlc.arg(user_id)
JOIN public.tags t ON t.id = nt.tag_id AND t.user_id = sqlc.arg(user_id)
ORDER BY nt.created_at, nt.id;

-- name: ListTasks :many
SELECT t.* FROM public.tasks t
WHERE t.user_id = sqlc.arg(user_id)
ORDER BY t.order_index, t.id;

-- task_tags(tag:tags(*)) for the user's tasks.
-- name: ListTaskTags :many
SELECT tt.task_id, g.id, g.user_id, g.name, g.color, g.created_at, g.updated_at
FROM public.task_tags tt
JOIN public.tasks t ON t.id = tt.task_id AND t.user_id = sqlc.arg(user_id)
JOIN public.tags g ON g.id = tt.tag_id AND g.user_id = sqlc.arg(user_id)
ORDER BY tt.created_at, tt.id;

-- name: ListJots :many
SELECT m.* FROM public.self_messages m
WHERE m.user_id = sqlc.arg(user_id)
ORDER BY m.created_at, m.id;

-- name: ListTags :many
SELECT t.* FROM public.tags t
WHERE t.user_id = sqlc.arg(user_id)
ORDER BY t.name, t.id;

-- name: ListTagsByIDs :many
SELECT t.* FROM public.tags t
WHERE t.user_id = sqlc.arg(user_id) AND t.id = ANY (sqlc.arg(ids)::uuid[]);

-- name: GetTag :one
SELECT t.* FROM public.tags t
WHERE t.user_id = sqlc.arg(user_id) AND t.id = sqlc.arg(id);

-- How many links carry the tag as their legacy single tag.
-- name: CountTagUsage :one
SELECT count(*)::bigint AS count FROM public.links l
WHERE l.user_id = sqlc.arg(user_id) AND l.tag_id = sqlc.arg(tag_id)::uuid;

-- Spaces (profiles) in their order (spaceOrder.ts orderSpaces): numbered
-- first, then by created_at, ties by id.
-- name: ListSpaces :many
SELECT p.* FROM public.profiles p
WHERE p.user_id = sqlc.arg(user_id)
ORDER BY p.position NULLS LAST, p.created_at, p.id;

-- name: GetSpace :one
SELECT p.* FROM public.profiles p
WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id);

-- name: ListSavedViews :many
SELECT v.* FROM public.saved_views v
WHERE v.user_id = sqlc.arg(user_id)
ORDER BY v.position, v.created_at, v.id;

-- Legacy projects with their link counts (`*, links(count)`).
-- name: ListProjects :many
SELECT p.id, p.user_id, p.name, p.description, p.is_starred, p.created_at, p.updated_at,
       p.last_modified,
       (SELECT count(*) FROM public.links l
         WHERE l.project_id = p.id AND l.user_id = sqlc.arg(user_id))::bigint AS link_count
FROM public.projects p
WHERE p.user_id = sqlc.arg(user_id)
ORDER BY p.is_starred DESC, p.last_modified DESC, p.id;

-- name: GetProject :one
SELECT p.* FROM public.projects p
WHERE p.user_id = sqlc.arg(user_id) AND p.id = sqlc.arg(id);
