package httpapi

// The /v1 write endpoints (Phase 2): every write method of the Repository
// (packages/core/src/repository.ts), behaving as the Supabase adapter's
// (packages/core/src/supabase/*.ts) does. Each request is parsed first, then
// runs as one read-write transaction as the caller (auth.UserTx.Write: SET
// LOCAL ROLE authenticated, so the RLS policies and same-owner triggers
// apply behind every query's own `user_id = $user_id`).
//
// Status codes: a create answers 201 (200 when a retried create with the
// same id finds the row already saved); an update answers 200 with the row
// as PostgREST's `.select().single()` would; deletes, removals, revokes and
// other writes with nothing to return answer 204. A row that isn't the
// caller's is "not found" (404), never "forbidden". A delete of a row that
// isn't there (or isn't yours) answers 204, as a Supabase delete succeeds
// with nothing matched.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// A write handler: parse the request (outside any transaction), then return
// the work to run inside one.
type txWork func(ctx context.Context, q *store.Queries) (status int, out any, err error)
type writeFunc func(r *http.Request, userID string) (txWork, error)

// write runs fn's work in one read-write, RLS-scoped transaction as the
// request's user and writes its answer.
func (s *Server) write(fn writeFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := auth.FromContext(r.Context())
		if !ok {
			writeError(w, r, errUnauthorized)
			return
		}
		work, err := fn(r, id.UserID)
		if err != nil {
			writeError(w, r, err)
			return
		}
		var (
			status int
			out    any
		)
		err = s.DB.Write(r.Context(), id.UserID, func(tx pgx.Tx) error {
			var err error
			status, out, err = work(r.Context(), store.New(tx))
			return err
		})
		if err != nil {
			writeError(w, r, err)
			return
		}
		if status == http.StatusNoContent {
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		writeJSON(w, status, out)
	}
}

func noContent() (int, any, error) { return http.StatusNoContent, nil, nil }

// created answers a create: 201 for a new row, 200 for one already saved.
func created(row any, isNew bool) (int, any, error) {
	if isNew {
		return http.StatusCreated, row, nil
	}
	return http.StatusOK, row, nil
}

// replay handles an INSERT … ON CONFLICT (id) DO NOTHING that inserted
// nothing: the row already saved under that id comes back if it is the
// caller's; otherwise it is someone else's id, a unique violation.
func replay[T any](row T, err error, get func() (T, error)) (T, bool, error) {
	if err == nil {
		return row, true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return row, false, err
	}
	existing, gerr := get()
	if errors.Is(gerr, pgx.ErrNoRows) {
		return row, false, errDuplicateID
	}
	return existing, false, gerr
}

var errDuplicateID = &apiError{http.StatusConflict, "23505", "duplicate key value violates unique constraint (id)"}

func nilIfNull(raw json.RawMessage) json.RawMessage {
	if len(raw) == 0 || isNull(raw) {
		return nil
	}
	return raw
}

// emptyToNil treats "" as left out (links.create: `project_id || default`).
func emptyToNil(s *string) *string {
	if s == nil || *s == "" {
		return nil
	}
	return s
}

// ── links ──────────────────────────────────────────────────────────────────

type createLinkBody struct {
	ID               *string         `json:"id"`
	CreatedAt        *string         `json:"created_at"`
	ProjectID        *string         `json:"project_id"`
	URL              *string         `json:"url"`
	Source           *string         `json:"source"`
	SourceID         *string         `json:"source_id"`
	Lists            []string        `json:"lists"`
	CapturedBy       *string         `json:"captured_by"`
	CapturedClient   *string         `json:"captured_client"`
	URLKey           *string         `json:"url_key"`
	Title            *string         `json:"title"`
	Description      *string         `json:"description"`
	FaviconURL       *string         `json:"favicon_url"`
	PreviewImageURL  *string         `json:"preview_image_url"`
	TagID            *string         `json:"tag_id"`
	OrderIndex       *int32          `json:"order_index"`
	Excerpt          *string         `json:"excerpt"`
	ContentMeta      json.RawMessage `json:"content_meta"`
	ContentStatus    *string         `json:"content_status"`
	ContentFetchedAt *string         `json:"content_fetched_at"`
	ToReadAt         *string         `json:"to_read_at"`
	ReadAt           *string         `json:"read_at"`
}

func (b *createLinkBody) params(userID string) (store.InsertLinkParams, error) {
	if b.URL == nil {
		return store.InsertLinkParams{}, badRequest("url is required")
	}
	id, err := optUUID(b.ID, "id")
	if err != nil {
		return store.InsertLinkParams{}, err
	}
	project, err := optUUID(emptyToNil(b.ProjectID), "project_id")
	if err != nil {
		return store.InsertLinkParams{}, err
	}
	tag, err := optUUID(b.TagID, "tag_id")
	if err != nil {
		return store.InsertLinkParams{}, err
	}
	p := store.InsertLinkParams{
		ID: id, UserID: userID, Url: *b.URL, Title: b.Title, Description: b.Description,
		FaviconUrl: b.FaviconURL, PreviewImageUrl: b.PreviewImageURL, TagID: tag,
		Source: b.Source, SourceID: b.SourceID, Lists: b.Lists, CapturedBy: b.CapturedBy,
		CapturedClient: b.CapturedClient, UrlKey: b.URLKey, Excerpt: b.Excerpt,
		ContentMeta: nilIfNull(b.ContentMeta), ContentStatus: b.ContentStatus,
		ContentFetchedAt: b.ContentFetchedAt, ToReadAt: b.ToReadAt, ReadAt: b.ReadAt, CreatedAt: b.CreatedAt,
	}
	if project != nil {
		p.ProjectID = *project
	}
	if b.OrderIndex != nil {
		p.OrderIndex = *b.OrderIndex
	}
	return p, nil
}

// libraryProject is the user's hidden Library project, made on first use.
func libraryProject(ctx context.Context, q *store.Queries, userID string) (string, error) {
	ids, err := q.FindLibraryProject(ctx, userID)
	if err != nil {
		return "", err
	}
	if len(ids) > 0 {
		return ids[0], nil
	}
	return q.CreateLibraryProject(ctx, userID)
}

// POST /v1/links: links.create. At the top of its project's order (the
// hidden Library by default) unless order_index is given.
func (s *Server) createLink(r *http.Request, userID string) (txWork, error) {
	var body createLinkBody
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	p, err := body.params(userID)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if p.ProjectID == "" {
			if p.ProjectID, err = libraryProject(ctx, q, userID); err != nil {
				return 0, nil, err
			}
		}
		if body.OrderIndex == nil {
			top, err := q.TopLinkOrder(ctx, store.TopLinkOrderParams{UserID: userID, ProjectID: p.ProjectID})
			if err != nil {
				return 0, nil, err
			}
			p.OrderIndex = top - 1
		}
		row, err := q.InsertLink(ctx, p)
		row, isNew, err := replay(row, err, func() (store.Link, error) {
			return q.GetLinkRow(ctx, store.GetLinkRowParams{UserID: userID, ID: *p.ID})
		})
		if err != nil {
			return 0, nil, err
		}
		return created(row, isNew)
	}, nil
}

// POST /v1/links/batch {"rows": [...]}: links.createMany. Every row carries
// its own id; a row sent before is left as it is.
func (s *Server) createLinks(r *http.Request, userID string) (txWork, error) {
	var body struct {
		Rows []createLinkBody `json:"rows"`
	}
	if err := decodeStrict(r, maxBatchBody, &body); err != nil {
		return nil, err
	}
	params := make([]store.InsertLinkIgnoreParams, len(body.Rows))
	for i := range body.Rows {
		if body.Rows[i].ID == nil {
			return nil, badRequest("every row needs an id")
		}
		p, err := body.Rows[i].params(userID)
		if err != nil {
			return nil, err
		}
		params[i] = store.InsertLinkIgnoreParams{
			ID: *p.ID, UserID: p.UserID, ProjectID: p.ProjectID, Url: p.Url, Title: p.Title,
			Description: p.Description, FaviconUrl: p.FaviconUrl, PreviewImageUrl: p.PreviewImageUrl,
			TagID: p.TagID, OrderIndex: p.OrderIndex, Source: p.Source, SourceID: p.SourceID, Lists: p.Lists,
			CapturedBy: p.CapturedBy, CapturedClient: p.CapturedClient, UrlKey: p.UrlKey, Excerpt: p.Excerpt,
			ContentMeta: p.ContentMeta, ContentStatus: p.ContentStatus, ContentFetchedAt: p.ContentFetchedAt,
			ToReadAt: p.ToReadAt, ReadAt: p.ReadAt, CreatedAt: p.CreatedAt,
		}
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(params) == 0 {
			return noContent()
		}
		library, err := libraryProject(ctx, q, userID)
		if err != nil {
			return 0, nil, err
		}
		for i := range params {
			if params[i].ProjectID == "" {
				params[i].ProjectID = library
			}
		}
		results := q.InsertLinkIgnore(ctx, params)
		var first error
		results.Exec(func(_ int, err error) {
			if first == nil && err != nil {
				first = err
			}
		})
		if err := results.Close(); first == nil && err != nil {
			first = err
		}
		if first != nil {
			return 0, nil, first
		}
		return noContent()
	}, nil
}

var linkPatchFields = []string{
	"project_id", "url", "lists", "title", "description", "favicon_url", "preview_image_url", "tag_id",
	"order_index", "is_super_favorite", "pin_position", "excerpt", "content_meta", "content_status",
	"content_fetched_at", "to_read_at", "read_at",
}

// PATCH /v1/links/{id}: links.update (UpdateLinkData's fields only).
func (s *Server) updateLink(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "link")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, linkPatchFields...)
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateLinkParams{UserID: userID, ID: id}
	p.SetProjectID, p.ProjectID = f.uuid(b, "project_id")
	p.SetUrl, p.Url = f.str(b, "url")
	p.SetLists, p.Lists = f.strings(b, "lists")
	p.SetTitle, p.Title = f.str(b, "title")
	p.SetDescription, p.Description = f.str(b, "description")
	p.SetFaviconUrl, p.FaviconUrl = f.str(b, "favicon_url")
	p.SetPreviewImageUrl, p.PreviewImageUrl = f.str(b, "preview_image_url")
	p.SetTagID, p.TagID = f.uuid(b, "tag_id")
	p.SetOrderIndex, p.OrderIndex = f.int(b, "order_index")
	p.SetIsSuperFavorite, p.IsSuperFavorite = f.bool(b, "is_super_favorite")
	p.SetPinPosition, p.PinPosition = f.int(b, "pin_position")
	p.SetExcerpt, p.Excerpt = f.str(b, "excerpt")
	p.SetContentMeta, p.ContentMeta = jsonField(b, "content_meta")
	p.SetContentStatus, p.ContentStatus = f.str(b, "content_status")
	p.SetContentFetchedAt, p.ContentFetchedAt = f.str(b, "content_fetched_at")
	p.SetToReadAt, p.ToReadAt = f.str(b, "to_read_at")
	p.SetReadAt, p.ReadAt = f.str(b, "read_at")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetLinkRow(ctx, store.GetLinkRowParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateLink(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/links/{id}: the record_link_deletion trigger keeps a tombstone.
func (s *Server) deleteLink(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "link")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.DeleteLink(ctx, store.DeleteLinkParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// POST /v1/links/reorder {"links": [{"id", "order_index"}]}: links.reorder.
func (s *Server) reorderLinks(r *http.Request, userID string) (txWork, error) {
	var body struct {
		Links []struct {
			ID         string `json:"id"`
			OrderIndex *int32 `json:"order_index"`
		} `json:"links"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	p := store.ReorderLinksParams{UserID: userID}
	for _, l := range body.Links {
		id, ok := auth.NormalizeUUID(l.ID)
		if !ok || l.OrderIndex == nil {
			return nil, badRequest("each link needs a UUID id and an order_index")
		}
		p.Ids = append(p.Ids, id)
		p.OrderIndexes = append(p.OrderIndexes, *l.OrderIndex)
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(p.Ids) == 0 {
			return noContent()
		}
		if _, err := q.ReorderLinks(ctx, p); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

type tagIDsBody struct {
	TagIDs []string `json:"tag_ids"`
}

// parseTagIDs reads {"tag_ids": [...]}.
func parseTagIDs(r *http.Request) ([]string, error) {
	var body tagIDsBody
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.TagIDs == nil {
		return nil, badRequest("tag_ids is required")
	}
	ids, err := uuids(body.TagIDs, "tag_ids")
	return dedupe(ids), err
}

func distinct(ids []string) int {
	seen := map[string]bool{}
	for _, id := range ids {
		seen[id] = true
	}
	return len(seen)
}

// ownedTags refuses tag ids that aren't all the caller's.
func ownedTags(ctx context.Context, q *store.Queries, userID string, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	n, err := q.CountOwnedTags(ctx, store.CountOwnedTagsParams{UserID: userID, Ids: ids})
	if err != nil {
		return err
	}
	if int(n) != distinct(ids) {
		return notFound("no such tag")
	}
	return nil
}

// PUT /v1/links/{id}/tags {"tag_ids": [...]}: links.setTags. Replaces the
// link's tags; the first also becomes its legacy single tag (none: NULL).
func (s *Server) setLinkTags(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "link")
	if err != nil {
		return nil, err
	}
	tags, err := parseTagIDs(r)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		found, err := q.LinkExists(ctx, store.LinkExistsParams{UserID: userID, ID: id})
		if err != nil {
			return 0, nil, err
		}
		if !found {
			return 0, nil, notFound("no such link")
		}
		if err := ownedTags(ctx, q, userID, tags); err != nil {
			return 0, nil, err
		}
		if err := q.ClearLinkTags(ctx, store.ClearLinkTagsParams{UserID: userID, LinkID: id}); err != nil {
			return 0, nil, err
		}
		if len(tags) > 0 {
			if err := q.AddLinkTags(ctx, store.AddLinkTagsParams{UserID: userID, LinkID: id, TagIds: tags}); err != nil {
				return 0, nil, err
			}
		}
		var first *string
		if len(tags) > 0 {
			first = &tags[0]
		}
		if err := q.SetLinkSingleTag(ctx, store.SetLinkSingleTagParams{UserID: userID, ID: id, TagID: first}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ── notes ──────────────────────────────────────────────────────────────────

// POST /v1/notes: notes.create (a retried id returns the note already saved).
func (s *Server) createNote(r *http.Request, userID string) (txWork, error) {
	var body struct {
		ID         *string `json:"id"`
		CreatedAt  *string `json:"created_at"`
		Title      *string `json:"title"`
		Body       *string `json:"body"`
		OrderIndex *int32  `json:"order_index"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	id, err := optUUID(body.ID, "id")
	if err != nil {
		return nil, err
	}
	p := store.InsertNoteParams{ID: id, UserID: userID, Title: body.Title, Body: body.Body, OrderIndex: body.OrderIndex, CreatedAt: body.CreatedAt}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertNote(ctx, p)
		row, isNew, err := replay(row, err, func() (store.Note, error) {
			return q.GetNoteRow(ctx, store.GetNoteRowParams{UserID: userID, ID: *id})
		})
		if err != nil {
			return 0, nil, err
		}
		return created(row, isNew)
	}, nil
}

// PATCH /v1/notes/{id}
func (s *Server) updateNote(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "note")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "title", "body", "order_index")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateNoteParams{UserID: userID, ID: id}
	p.SetTitle, p.Title = f.str(b, "title")
	p.SetBody, p.Body = f.str(b, "body")
	p.SetOrderIndex, p.OrderIndex = f.int(b, "order_index")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetNoteRow(ctx, store.GetNoteRowParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateNote(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/notes/{id}
func (s *Server) deleteNote(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "note")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		_, err := q.DeleteNote(ctx, store.DeleteNoteParams{UserID: userID, ID: id})
		if err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// PUT /v1/notes/{id}/tags {"tag_ids": [...]}
func (s *Server) setNoteTags(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "note")
	if err != nil {
		return nil, err
	}
	tags, err := parseTagIDs(r)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.GetNoteRow(ctx, store.GetNoteRowParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		if err := ownedTags(ctx, q, userID, tags); err != nil {
			return 0, nil, err
		}
		if err := q.ClearNoteTags(ctx, store.ClearNoteTagsParams{UserID: userID, NoteID: id}); err != nil {
			return 0, nil, err
		}
		if len(tags) > 0 {
			if err := q.AddNoteTags(ctx, store.AddNoteTagsParams{UserID: userID, NoteID: id, TagIds: tags}); err != nil {
				return 0, nil, err
			}
		}
		return noContent()
	}, nil
}

// ── tasks ──────────────────────────────────────────────────────────────────

// POST /v1/tasks: tasks.create, at the top of the order unless order_index is given.
func (s *Server) createTask(r *http.Request, userID string) (txWork, error) {
	var body struct {
		ID         *string `json:"id"`
		CreatedAt  *string `json:"created_at"`
		Title      *string `json:"title"`
		Detail     *string `json:"detail"`
		DueDate    *string `json:"due_date"`
		OrderIndex *int32  `json:"order_index"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Title == nil {
		return nil, badRequest("title is required")
	}
	id, err := optUUID(body.ID, "id")
	if err != nil {
		return nil, err
	}
	p := store.InsertTaskParams{ID: id, UserID: userID, Title: *body.Title, Detail: body.Detail, DueDate: body.DueDate, CreatedAt: body.CreatedAt}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if body.OrderIndex != nil {
			p.OrderIndex = *body.OrderIndex
		} else {
			top, err := q.TopTaskOrder(ctx, userID)
			if err != nil {
				return 0, nil, err
			}
			p.OrderIndex = top - 1
		}
		row, err := q.InsertTask(ctx, p)
		row, isNew, err := replay(row, err, func() (store.Task, error) {
			return q.GetTaskRow(ctx, store.GetTaskRowParams{UserID: userID, ID: *id})
		})
		if err != nil {
			return 0, nil, err
		}
		return created(row, isNew)
	}, nil
}

// PATCH /v1/tasks/{id}
func (s *Server) updateTask(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "task")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "title", "detail", "is_done", "due_date", "order_index")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateTaskParams{UserID: userID, ID: id}
	p.SetTitle, p.Title = f.str(b, "title")
	p.SetDetail, p.Detail = f.str(b, "detail")
	p.SetIsDone, p.IsDone = f.bool(b, "is_done")
	p.SetDueDate, p.DueDate = f.str(b, "due_date")
	p.SetOrderIndex, p.OrderIndex = f.int(b, "order_index")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetTaskRow(ctx, store.GetTaskRowParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateTask(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/tasks/{id}
func (s *Server) deleteTask(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "task")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.DeleteTask(ctx, store.DeleteTaskParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// PUT /v1/tasks/{id}/tags {"tag_ids": [...]}
func (s *Server) setTaskTags(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "task")
	if err != nil {
		return nil, err
	}
	tags, err := parseTagIDs(r)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.GetTaskRow(ctx, store.GetTaskRowParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		if err := ownedTags(ctx, q, userID, tags); err != nil {
			return 0, nil, err
		}
		if err := q.ClearTaskTags(ctx, store.ClearTaskTagsParams{UserID: userID, TaskID: id}); err != nil {
			return 0, nil, err
		}
		if len(tags) > 0 {
			if err := q.AddTaskTags(ctx, store.AddTaskTagsParams{UserID: userID, TaskID: id, TagIds: tags}); err != nil {
				return 0, nil, err
			}
		}
		return noContent()
	}, nil
}

// ── tags ───────────────────────────────────────────────────────────────────

// POST /v1/tags {"name", "color"}
func (s *Server) createTag(r *http.Request, userID string) (txWork, error) {
	var body struct {
		Name  *string `json:"name"`
		Color *string `json:"color"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Name == nil || body.Color == nil {
		return nil, badRequest("name and color are required")
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertTag(ctx, store.InsertTagParams{UserID: userID, Name: *body.Name, Color: *body.Color})
		if err != nil {
			return 0, nil, err
		}
		return http.StatusCreated, row, nil
	}, nil
}

// PATCH /v1/tags/{id}
func (s *Server) updateTag(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "tag")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "name", "color")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateTagParams{UserID: userID, ID: id}
	p.SetName, p.Name = f.str(b, "name")
	p.SetColor, p.Color = f.str(b, "color")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetTag(ctx, store.GetTagParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateTag(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/tags/{id}: off every link first (single tag and link_tags), then the tag.
func (s *Server) deleteTag(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "tag")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if err := q.DetachTagFromLinks(ctx, store.DetachTagFromLinksParams{UserID: userID, TagID: &id}); err != nil {
			return 0, nil, err
		}
		if err := q.DeleteLinkTagsForTag(ctx, store.DeleteLinkTagsForTagParams{UserID: userID, TagID: id}); err != nil {
			return 0, nil, err
		}
		if _, err := q.DeleteTag(ctx, store.DeleteTagParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ── jots ───────────────────────────────────────────────────────────────────

// POST /v1/jots {"id"?, "created_at"?, "body", "profile_id"}
func (s *Server) createJot(r *http.Request, userID string) (txWork, error) {
	var body struct {
		ID        *string `json:"id"`
		CreatedAt *string `json:"created_at"`
		Body      *string `json:"body"`
		ProfileID *string `json:"profile_id"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Body == nil {
		return nil, badRequest("body is required")
	}
	id, err := optUUID(body.ID, "id")
	if err != nil {
		return nil, err
	}
	space, err := optUUID(body.ProfileID, "profile_id")
	if err != nil {
		return nil, err
	}
	p := store.InsertJotParams{ID: id, UserID: userID, ProfileID: space, Body: *body.Body, CreatedAt: body.CreatedAt}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertJot(ctx, p)
		row, isNew, err := replay(row, err, func() (store.SelfMessage, error) {
			return q.GetJotRow(ctx, store.GetJotRowParams{UserID: userID, ID: *id})
		})
		if err != nil {
			return 0, nil, err
		}
		return created(row, isNew)
	}, nil
}

// PATCH /v1/jots/{id}: only body and profile_id (where it lives; null = the Journal).
func (s *Server) updateJot(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "jot")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "body", "profile_id")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateJotParams{UserID: userID, ID: id}
	p.SetBody, p.Body = f.str(b, "body")
	p.SetProfileID, p.ProfileID = f.uuid(b, "profile_id")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetJotRow(ctx, store.GetJotRowParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateJot(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/jots/{id}
func (s *Server) deleteJot(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "jot")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.DeleteJot(ctx, store.DeleteJotParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ── spaces ─────────────────────────────────────────────────────────────────

// POST /v1/spaces {"id"?, "name", "color"?}
func (s *Server) createSpace(r *http.Request, userID string) (txWork, error) {
	var body struct {
		ID    *string `json:"id"`
		Name  *string `json:"name"`
		Color *string `json:"color"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Name == nil {
		return nil, badRequest("name is required")
	}
	id, err := optUUID(body.ID, "id")
	if err != nil {
		return nil, err
	}
	p := store.InsertSpaceParams{ID: id, UserID: userID, Name: *body.Name, Color: body.Color}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertSpace(ctx, p)
		row, isNew, err := replay(row, err, func() (store.Profile, error) {
			return q.GetSpaceRow(ctx, store.GetSpaceRowParams{UserID: userID, ID: *id})
		})
		if err != nil {
			return 0, nil, err
		}
		return created(row, isNew)
	}, nil
}

// PATCH /v1/spaces/{id}
func (s *Server) updateSpace(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "space")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "name", "color", "position", "hidden")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateSpaceParams{UserID: userID, ID: id}
	p.SetName, p.Name = f.str(b, "name")
	p.SetColor, p.Color = f.str(b, "color")
	p.SetPosition, p.Position = f.int(b, "position")
	p.SetHidden, p.Hidden = f.bool(b, "hidden")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetSpaceRow(ctx, store.GetSpaceRowParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateSpace(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/spaces/{id}
func (s *Server) deleteSpace(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "space")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.DeleteSpace(ctx, store.DeleteSpaceParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ── saved views ────────────────────────────────────────────────────────────

// POST /v1/saved-views {"id"?, "name", "definition", "position"?}
func (s *Server) createSavedView(r *http.Request, userID string) (txWork, error) {
	var body struct {
		ID         *string         `json:"id"`
		Name       *string         `json:"name"`
		Definition json.RawMessage `json:"definition"`
		Position   *int32          `json:"position"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Name == nil || nilIfNull(body.Definition) == nil {
		return nil, badRequest("name and definition are required")
	}
	id, err := optUUID(body.ID, "id")
	if err != nil {
		return nil, err
	}
	p := store.InsertSavedViewParams{ID: id, UserID: userID, Name: *body.Name, Definition: body.Definition, Position: body.Position}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertSavedView(ctx, p)
		row, isNew, err := replay(row, err, func() (store.SavedView, error) {
			return q.GetSavedViewRow(ctx, store.GetSavedViewRowParams{UserID: userID, ID: *id})
		})
		if err != nil {
			return 0, nil, err
		}
		return created(row, isNew)
	}, nil
}

// PATCH /v1/saved-views/{id}
func (s *Server) updateSavedView(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "saved view")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "name", "definition", "position")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateSavedViewParams{UserID: userID, ID: id}
	p.SetName, p.Name = f.str(b, "name")
	p.SetDefinition, p.Definition = jsonField(b, "definition")
	p.SetPosition, p.Position = f.int(b, "position")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetSavedViewRow(ctx, store.GetSavedViewRowParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateSavedView(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/saved-views/{id}
func (s *Server) deleteSavedView(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "saved view")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.DeleteSavedView(ctx, store.DeleteSavedViewParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ── projects (legacy) ──────────────────────────────────────────────────────

// POST /v1/projects {"name", "description"?, "is_starred"?}
func (s *Server) createProject(r *http.Request, userID string) (txWork, error) {
	var body struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		IsStarred   *bool   `json:"is_starred"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Name == nil {
		return nil, badRequest("name is required")
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertProject(ctx, store.InsertProjectParams{UserID: userID, Name: *body.Name, Description: body.Description, IsStarred: body.IsStarred})
		if err != nil {
			return 0, nil, err
		}
		return http.StatusCreated, row, nil
	}, nil
}

// PATCH /v1/projects/{id}
func (s *Server) updateProject(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "project")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "name", "description", "is_starred")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateProjectParams{UserID: userID, ID: id}
	p.SetName, p.Name = f.str(b, "name")
	p.SetDescription, p.Description = f.str(b, "description")
	p.SetIsStarred, p.IsStarred = f.bool(b, "is_starred")
	if f.err != nil {
		return nil, f.err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetProject(ctx, store.GetProjectParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateProject(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/projects/{id}
func (s *Server) deleteProject(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "project")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.DeleteProject(ctx, store.DeleteProjectParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}
