-- The MCP tools' storage (internal/pgstore → internal/agent), ports of
-- api/src/mcp/store.ts and writeStore.ts. One list query per item type
-- serves search, the Journal, overviews, images and activity:
--   - terms: every term must appear (ILIKE, case-insensitive) in one of the
--     type's text columns, as `or(col.ilike.*t*, …)` per term did;
--   - space_id: only items filed there (jots: profile_id);
--   - from_at / to_at: the created_at range [from, to);
--   - after_*: the keyset bound from agent.KeysetBound (op against
--     after_at; with tie_id, rows at the same instant past that id);
--   - dir: asc or desc on (created_at, id);
--   - item_id: one item (get_item).
-- Rows without created_at are left out (the TypeScript store could not page
-- past one either). Memberships and tags are read under the owned row,
-- filtered by the same user.

-- name: AgentListLinks :many
SELECT l.id, l.created_at, l.updated_at, l.title, l.description, l.url, l.source, l.source_id,
       l.lists, l.captured_by, l.captured_client, l.preview_image_url, l.favicon_url, l.excerpt,
       l.content_meta,
       array(SELECT pl.profile_id::text FROM public.profile_links pl
             JOIN public.profiles sp ON sp.id = pl.profile_id AND sp.user_id = sqlc.arg(user_id)
             WHERE pl.link_id = l.id ORDER BY pl.created_at, pl.id)::text[] AS space_ids,
       array(SELECT tg.name FROM public.link_tags lt
             JOIN public.tags tg ON tg.id = lt.tag_id AND tg.user_id = sqlc.arg(user_id)
             WHERE lt.link_id = l.id ORDER BY lt.created_at, lt.id)::text[] AS tag_names
FROM public.links l
WHERE l.user_id = sqlc.arg(user_id)
  AND l.created_at IS NOT NULL
  AND (sqlc.narg(item_id)::uuid IS NULL OR l.id = sqlc.narg(item_id)::uuid)
  AND (sqlc.narg(space_id)::uuid IS NULL OR EXISTS (
        SELECT 1 FROM public.profile_links fp
        JOIN public.profiles fs ON fs.id = fp.profile_id AND fs.user_id = sqlc.arg(user_id)
        WHERE fp.link_id = l.id AND fp.profile_id = sqlc.narg(space_id)::uuid))
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR l.created_at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR l.created_at < sqlc.narg(to_at)::timestamptz)
  AND (sqlc.narg(after_op)::text IS NULL OR
       CASE sqlc.narg(after_op)::text
         WHEN 'lt' THEN l.created_at < sqlc.narg(after_at)::timestamptz
         WHEN 'lte' THEN l.created_at <= sqlc.narg(after_at)::timestamptz
         WHEN 'gt' THEN l.created_at > sqlc.narg(after_at)::timestamptz
         ELSE l.created_at >= sqlc.narg(after_at)::timestamptz
       END
       OR (sqlc.narg(tie_id)::uuid IS NOT NULL AND l.created_at = sqlc.narg(after_at)::timestamptz AND
           CASE WHEN sqlc.narg(tie_op)::text = 'lt' THEN l.id < sqlc.narg(tie_id)::uuid ELSE l.id > sqlc.narg(tie_id)::uuid END))
  AND NOT EXISTS (
        SELECT 1 FROM unnest(sqlc.arg(terms)::text[]) AS term(t)
        WHERE NOT coalesce(l.title ILIKE '%' || term.t || '%' OR l.description ILIKE '%' || term.t || '%'
                           OR l.url ILIKE '%' || term.t || '%' OR l.excerpt ILIKE '%' || term.t || '%', false))
  AND (sqlc.narg(source_hint)::text IS NULL OR l.source = sqlc.narg(source_hint)::text
       OR l.source LIKE sqlc.narg(source_hint)::text || ':%' OR l.url ILIKE ANY (sqlc.arg(host_patterns)::text[]))
ORDER BY CASE WHEN sqlc.arg(dir)::text = 'asc' THEN l.created_at END ASC,
         CASE WHEN sqlc.arg(dir)::text = 'asc' THEN l.id END ASC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN l.created_at END DESC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN l.id END DESC
LIMIT sqlc.arg(row_limit);

-- name: AgentListNotes :many
SELECT n.id, n.created_at, n.updated_at, n.title, n.body, n.captured_by, n.captured_client,
       array(SELECT pn.profile_id::text FROM public.profile_notes pn
             JOIN public.profiles sp ON sp.id = pn.profile_id AND sp.user_id = sqlc.arg(user_id)
             WHERE pn.note_id = n.id ORDER BY pn.created_at, pn.id)::text[] AS space_ids,
       array(SELECT tg.name FROM public.note_tags nt
             JOIN public.tags tg ON tg.id = nt.tag_id AND tg.user_id = sqlc.arg(user_id)
             WHERE nt.note_id = n.id ORDER BY nt.created_at, nt.id)::text[] AS tag_names
FROM public.notes n
WHERE n.user_id = sqlc.arg(user_id)
  AND n.created_at IS NOT NULL
  AND (sqlc.narg(item_id)::uuid IS NULL OR n.id = sqlc.narg(item_id)::uuid)
  AND (sqlc.narg(space_id)::uuid IS NULL OR EXISTS (
        SELECT 1 FROM public.profile_notes fp
        JOIN public.profiles fs ON fs.id = fp.profile_id AND fs.user_id = sqlc.arg(user_id)
        WHERE fp.note_id = n.id AND fp.profile_id = sqlc.narg(space_id)::uuid))
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR n.created_at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR n.created_at < sqlc.narg(to_at)::timestamptz)
  AND (sqlc.narg(after_op)::text IS NULL OR
       CASE sqlc.narg(after_op)::text
         WHEN 'lt' THEN n.created_at < sqlc.narg(after_at)::timestamptz
         WHEN 'lte' THEN n.created_at <= sqlc.narg(after_at)::timestamptz
         WHEN 'gt' THEN n.created_at > sqlc.narg(after_at)::timestamptz
         ELSE n.created_at >= sqlc.narg(after_at)::timestamptz
       END
       OR (sqlc.narg(tie_id)::uuid IS NOT NULL AND n.created_at = sqlc.narg(after_at)::timestamptz AND
           CASE WHEN sqlc.narg(tie_op)::text = 'lt' THEN n.id < sqlc.narg(tie_id)::uuid ELSE n.id > sqlc.narg(tie_id)::uuid END))
  AND NOT EXISTS (
        SELECT 1 FROM unnest(sqlc.arg(terms)::text[]) AS term(t)
        WHERE NOT coalesce(n.title ILIKE '%' || term.t || '%' OR n.body ILIKE '%' || term.t || '%', false))
ORDER BY CASE WHEN sqlc.arg(dir)::text = 'asc' THEN n.created_at END ASC,
         CASE WHEN sqlc.arg(dir)::text = 'asc' THEN n.id END ASC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN n.created_at END DESC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN n.id END DESC
LIMIT sqlc.arg(row_limit);

-- name: AgentListTasks :many
SELECT k.id, k.created_at, k.updated_at, k.title, k.detail, k.is_done, k.due_date,
       k.captured_by, k.captured_client,
       array(SELECT pt.profile_id::text FROM public.profile_tasks pt
             JOIN public.profiles sp ON sp.id = pt.profile_id AND sp.user_id = sqlc.arg(user_id)
             WHERE pt.task_id = k.id ORDER BY pt.created_at, pt.id)::text[] AS space_ids,
       array(SELECT tg.name FROM public.task_tags tt
             JOIN public.tags tg ON tg.id = tt.tag_id AND tg.user_id = sqlc.arg(user_id)
             WHERE tt.task_id = k.id ORDER BY tt.created_at, tt.id)::text[] AS tag_names
FROM public.tasks k
WHERE k.user_id = sqlc.arg(user_id)
  AND k.created_at IS NOT NULL
  AND (sqlc.narg(item_id)::uuid IS NULL OR k.id = sqlc.narg(item_id)::uuid)
  AND (sqlc.narg(space_id)::uuid IS NULL OR EXISTS (
        SELECT 1 FROM public.profile_tasks fp
        JOIN public.profiles fs ON fs.id = fp.profile_id AND fs.user_id = sqlc.arg(user_id)
        WHERE fp.task_id = k.id AND fp.profile_id = sqlc.narg(space_id)::uuid))
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR k.created_at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR k.created_at < sqlc.narg(to_at)::timestamptz)
  AND (sqlc.narg(after_op)::text IS NULL OR
       CASE sqlc.narg(after_op)::text
         WHEN 'lt' THEN k.created_at < sqlc.narg(after_at)::timestamptz
         WHEN 'lte' THEN k.created_at <= sqlc.narg(after_at)::timestamptz
         WHEN 'gt' THEN k.created_at > sqlc.narg(after_at)::timestamptz
         ELSE k.created_at >= sqlc.narg(after_at)::timestamptz
       END
       OR (sqlc.narg(tie_id)::uuid IS NOT NULL AND k.created_at = sqlc.narg(after_at)::timestamptz AND
           CASE WHEN sqlc.narg(tie_op)::text = 'lt' THEN k.id < sqlc.narg(tie_id)::uuid ELSE k.id > sqlc.narg(tie_id)::uuid END))
  AND NOT EXISTS (
        SELECT 1 FROM unnest(sqlc.arg(terms)::text[]) AS term(t)
        WHERE NOT coalesce(k.title ILIKE '%' || term.t || '%' OR k.detail ILIKE '%' || term.t || '%', false))
ORDER BY CASE WHEN sqlc.arg(dir)::text = 'asc' THEN k.created_at END ASC,
         CASE WHEN sqlc.arg(dir)::text = 'asc' THEN k.id END ASC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN k.created_at END DESC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN k.id END DESC
LIMIT sqlc.arg(row_limit);

-- name: AgentListJots :many
SELECT j.id, j.created_at, j.updated_at, j.body, j.profile_id, j.captured_by, j.captured_client
FROM public.self_messages j
WHERE j.user_id = sqlc.arg(user_id)
  AND j.created_at IS NOT NULL
  AND (sqlc.narg(item_id)::uuid IS NULL OR j.id = sqlc.narg(item_id)::uuid)
  AND (sqlc.narg(space_id)::uuid IS NULL OR j.profile_id = sqlc.narg(space_id)::uuid)
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR j.created_at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR j.created_at < sqlc.narg(to_at)::timestamptz)
  AND (sqlc.narg(after_op)::text IS NULL OR
       CASE sqlc.narg(after_op)::text
         WHEN 'lt' THEN j.created_at < sqlc.narg(after_at)::timestamptz
         WHEN 'lte' THEN j.created_at <= sqlc.narg(after_at)::timestamptz
         WHEN 'gt' THEN j.created_at > sqlc.narg(after_at)::timestamptz
         ELSE j.created_at >= sqlc.narg(after_at)::timestamptz
       END
       OR (sqlc.narg(tie_id)::uuid IS NOT NULL AND j.created_at = sqlc.narg(after_at)::timestamptz AND
           CASE WHEN sqlc.narg(tie_op)::text = 'lt' THEN j.id < sqlc.narg(tie_id)::uuid ELSE j.id > sqlc.narg(tie_id)::uuid END))
  AND NOT EXISTS (
        SELECT 1 FROM unnest(sqlc.arg(terms)::text[]) AS term(t)
        WHERE NOT coalesce(j.body ILIKE '%' || term.t || '%', false))
ORDER BY CASE WHEN sqlc.arg(dir)::text = 'asc' THEN j.created_at END ASC,
         CASE WHEN sqlc.arg(dir)::text = 'asc' THEN j.id END ASC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN j.created_at END DESC,
         CASE WHEN sqlc.arg(dir)::text <> 'asc' THEN j.id END DESC
LIMIT sqlc.arg(row_limit);

-- Every space with how much is filed in it, by name (list_spaces).
-- name: AgentListSpaces :many
SELECT p.id, p.name, p.created_at,
       (SELECT count(*) FROM public.profile_links pl WHERE pl.profile_id = p.id)::int AS links,
       (SELECT count(*) FROM public.profile_notes pn WHERE pn.profile_id = p.id)::int AS notes,
       (SELECT count(*) FROM public.profile_tasks pt WHERE pt.profile_id = p.id)::int AS tasks,
       (SELECT count(*) FROM public.self_messages sm
        WHERE sm.profile_id = p.id AND sm.user_id = sqlc.arg(user_id))::int AS jots
FROM public.profiles p
WHERE p.user_id = sqlc.arg(user_id)
ORDER BY p.name ASC, p.id
LIMIT 1000;

-- ── writes (writeStore.ts) ──────────────────────────────────────────────

-- name: AgentGetSpace :one
SELECT p.id, p.name FROM public.profiles p WHERE p.id = sqlc.arg(id) AND p.user_id = sqlc.arg(user_id);

-- name: AgentEditableLink :one
SELECT l.id, l.title, l.description AS text, l.captured_by, l.captured_client, l.updated_at,
       array(SELECT pl.profile_id::text FROM public.profile_links pl
             JOIN public.profiles sp ON sp.id = pl.profile_id AND sp.user_id = sqlc.arg(user_id)
             WHERE pl.link_id = l.id ORDER BY pl.created_at, pl.id)::text[] AS space_ids
FROM public.links l WHERE l.id = sqlc.arg(id) AND l.user_id = sqlc.arg(user_id);

-- name: AgentEditableNote :one
SELECT n.id, n.title, n.body AS text, n.captured_by, n.captured_client, n.updated_at,
       array(SELECT pn.profile_id::text FROM public.profile_notes pn
             JOIN public.profiles sp ON sp.id = pn.profile_id AND sp.user_id = sqlc.arg(user_id)
             WHERE pn.note_id = n.id ORDER BY pn.created_at, pn.id)::text[] AS space_ids
FROM public.notes n WHERE n.id = sqlc.arg(id) AND n.user_id = sqlc.arg(user_id);

-- name: AgentEditableTask :one
SELECT k.id, k.title, k.detail AS text, k.due_date, k.is_done, k.captured_by,
       k.captured_client, k.updated_at,
       array(SELECT pt.profile_id::text FROM public.profile_tasks pt
             JOIN public.profiles sp ON sp.id = pt.profile_id AND sp.user_id = sqlc.arg(user_id)
             WHERE pt.task_id = k.id ORDER BY pt.created_at, pt.id)::text[] AS space_ids
FROM public.tasks k WHERE k.id = sqlc.arg(id) AND k.user_id = sqlc.arg(user_id);

-- name: AgentEditableJot :one
SELECT j.id, j.body AS text, j.captured_by, j.captured_client, j.updated_at, j.profile_id
FROM public.self_messages j WHERE j.id = sqlc.arg(id) AND j.user_id = sqlc.arg(user_id);

-- name: AgentInsertNote :one
INSERT INTO public.notes (user_id, title, body, captured_by, captured_client, order_index)
VALUES (sqlc.arg(user_id), sqlc.arg(title), sqlc.arg(body), sqlc.arg(captured_by), sqlc.arg(captured_client), 0)
RETURNING id, created_at;

-- A new task goes to the top of the order, like the app's.
-- name: AgentInsertTask :one
INSERT INTO public.tasks (user_id, title, detail, due_date, is_done, captured_by, captured_client, order_index)
VALUES (
  sqlc.arg(user_id), sqlc.arg(title), sqlc.narg(detail), sqlc.narg(due_date)::date, false,
  sqlc.arg(captured_by), sqlc.arg(captured_client),
  coalesce((SELECT k.order_index FROM public.tasks k WHERE k.user_id = sqlc.arg(user_id)
            ORDER BY k.order_index ASC NULLS LAST LIMIT 1), 1) - 1
)
RETURNING id, created_at;

-- name: AgentFileLink :exec
INSERT INTO public.profile_links (profile_id, link_id)
SELECT p.id, l.id FROM public.profiles p
JOIN public.links l ON l.id = sqlc.arg(item_id) AND l.user_id = sqlc.arg(user_id)
WHERE p.id = sqlc.arg(space_id) AND p.user_id = sqlc.arg(user_id)
ON CONFLICT (profile_id, link_id) DO NOTHING;

-- name: AgentFileNote :exec
INSERT INTO public.profile_notes (profile_id, note_id)
SELECT p.id, n.id FROM public.profiles p
JOIN public.notes n ON n.id = sqlc.arg(item_id) AND n.user_id = sqlc.arg(user_id)
WHERE p.id = sqlc.arg(space_id) AND p.user_id = sqlc.arg(user_id)
ON CONFLICT (profile_id, note_id) DO NOTHING;

-- name: AgentFileTask :exec
INSERT INTO public.profile_tasks (profile_id, task_id)
SELECT p.id, k.id FROM public.profiles p
JOIN public.tasks k ON k.id = sqlc.arg(item_id) AND k.user_id = sqlc.arg(user_id)
WHERE p.id = sqlc.arg(space_id) AND p.user_id = sqlc.arg(user_id)
ON CONFLICT (profile_id, task_id) DO NOTHING;

-- Replace a note's body only if nobody changed it since it was read.
-- name: AgentSetNoteBody :many
UPDATE public.notes n SET body = sqlc.arg(body)
WHERE n.id = sqlc.arg(id) AND n.user_id = sqlc.arg(user_id)
  AND n.updated_at IS NOT DISTINCT FROM sqlc.narg(expected_updated_at)::timestamptz
RETURNING n.id;

-- An agent's proposal (no INSERT policy for users: auth.ServiceTx).
-- name: AgentInsertProposal :one
INSERT INTO public.inbox_proposals (
  user_id, token_id, client_name, kind, item_type, item_id, space_id, changes, reason, base_updated_at
) VALUES (
  sqlc.arg(user_id), sqlc.narg(token_id)::uuid, sqlc.arg(client_name), sqlc.arg(kind), sqlc.arg(item_type),
  sqlc.arg(item_id)::uuid, sqlc.narg(space_id)::uuid, sqlc.arg(changes)::jsonb, sqlc.narg(reason),
  sqlc.narg(base_updated_at)::timestamptz
)
RETURNING id, created_at;

-- name: AgentCountPendingProposals :one
SELECT count(*)::int FROM (
  SELECT 1 FROM public.inbox_proposals ip
  WHERE ip.user_id = sqlc.arg(user_id) AND ip.client_name = sqlc.arg(client_name) AND ip.status = 'pending'
  LIMIT 200
) pending;

-- name: AgentFindPendingProposal :many
SELECT ip.id, ip.created_at FROM public.inbox_proposals ip
WHERE ip.user_id = sqlc.arg(user_id) AND ip.client_name = sqlc.arg(client_name) AND ip.status = 'pending'
  AND ip.kind = sqlc.arg(kind) AND ip.item_type = sqlc.arg(item_type) AND ip.item_id = sqlc.arg(item_id)::uuid
  AND ip.space_id IS NOT DISTINCT FROM sqlc.narg(space_id)::uuid
LIMIT 1;

-- Claim an idempotency key; nothing comes back when it was already claimed.
-- name: AgentClaimKey :many
INSERT INTO public.agent_write_keys (user_id, client_name, idempotency_key, tool, fingerprint)
VALUES (sqlc.arg(user_id), sqlc.arg(client_name), sqlc.arg(idempotency_key), sqlc.arg(tool), sqlc.arg(fingerprint))
ON CONFLICT (user_id, client_name, idempotency_key) DO NOTHING
RETURNING id;

-- name: AgentGetKey :one
SELECT k.tool, k.fingerprint, k.result, k.created_at FROM public.agent_write_keys k
WHERE k.user_id = sqlc.arg(user_id) AND k.client_name = sqlc.arg(client_name)
  AND k.idempotency_key = sqlc.arg(idempotency_key);

-- name: AgentCompleteKey :exec
UPDATE public.agent_write_keys k SET result = sqlc.arg(result)::jsonb
WHERE k.user_id = sqlc.arg(user_id) AND k.client_name = sqlc.arg(client_name)
  AND k.idempotency_key = sqlc.arg(idempotency_key);

-- Only an unfinished claim; a completed key is never removed.
-- name: AgentReleaseKey :exec
DELETE FROM public.agent_write_keys k
WHERE k.user_id = sqlc.arg(user_id) AND k.client_name = sqlc.arg(client_name)
  AND k.idempotency_key = sqlc.arg(idempotency_key) AND k.result IS NULL;
