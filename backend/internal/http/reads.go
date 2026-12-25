package httpapi

import (
	"context"
	"net/http"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// list is the envelope of every unpaged list: {"items": [...]}.
type list[T any] struct {
	Items []T `json:"items"`
}

func items[T any](rows []T, err error) (any, error) {
	if err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []T{}
	}
	return list[T]{Items: rows}, nil
}

// pathID is the {id} path segment as a UUID; anything else is a 404, since
// no row can have it.
func pathID(r *http.Request, what string) (string, error) {
	id, ok := auth.NormalizeUUID(r.PathValue("id"))
	if !ok {
		return "", notFound("no such " + what)
	}
	return id, nil
}

// GET /v1/counts: ItemCounts in one query.
func (s *Server) getCounts(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	c, err := q.GetCounts(ctx, userID)
	if err != nil {
		return nil, err
	}
	return map[string]int64{"links": c.Links, "notes": c.Notes, "tasks": c.Tasks, "openTasks": c.OpenTasks, "jots": c.Jots}, nil
}

// tagRef is one entry of note_tags / task_tags: `{ "tag": {...} }`.
type tagRef struct {
	Tag store.Tag `json:"tag"`
}

type noteOut struct {
	store.Note
	NoteTags []tagRef `json:"note_tags"`
}

// GET /v1/notes: most recently edited first, with note_tags(tag).
func (s *Server) listNotes(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	notes, err := q.ListNotes(ctx, userID)
	if err != nil {
		return nil, err
	}
	tags, err := q.ListNoteTags(ctx, userID)
	if err != nil {
		return nil, err
	}
	by := map[string][]tagRef{}
	for _, t := range tags {
		by[t.NoteID] = append(by[t.NoteID], tagRef{store.Tag{ID: t.ID, UserID: t.UserID, Name: t.Name, Color: t.Color, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt}})
	}
	out := make([]noteOut, len(notes))
	for i, n := range notes {
		out[i] = noteOut{Note: n, NoteTags: orEmpty(by[n.ID])}
	}
	return list[noteOut]{Items: out}, nil
}

type taskOut struct {
	store.Task
	TaskTags []tagRef `json:"task_tags"`
}

// GET /v1/tasks: manual order, with task_tags(tag).
func (s *Server) listTasks(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	tasks, err := q.ListTasks(ctx, userID)
	if err != nil {
		return nil, err
	}
	tags, err := q.ListTaskTags(ctx, userID)
	if err != nil {
		return nil, err
	}
	by := map[string][]tagRef{}
	for _, t := range tags {
		by[t.TaskID] = append(by[t.TaskID], tagRef{store.Tag{ID: t.ID, UserID: t.UserID, Name: t.Name, Color: t.Color, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt}})
	}
	out := make([]taskOut, len(tasks))
	for i, t := range tasks {
		out[i] = taskOut{Task: t, TaskTags: orEmpty(by[t.ID])}
	}
	return list[taskOut]{Items: out}, nil
}

func orEmpty[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

// GET /v1/jots: oldest first.
func (s *Server) listJots(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListJots(ctx, userID))
}

// GET /v1/saved-views: tab order.
func (s *Server) listSavedViews(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListSavedViews(ctx, userID))
}

// GET /v1/tags: by name.
func (s *Server) listTags(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListTags(ctx, userID))
}

// GET /v1/tags/{id}
func (s *Server) getTag(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	id, err := pathID(r, "tag")
	if err != nil {
		return nil, err
	}
	return q.GetTag(ctx, store.GetTagParams{UserID: userID, ID: id})
}

// GET /v1/tags/{id}/usage: {"count": n} links carrying it as their single tag.
func (s *Server) getTagUsage(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	id, err := pathID(r, "tag")
	if err != nil {
		return nil, err
	}
	n, err := q.CountTagUsage(ctx, store.CountTagUsageParams{UserID: userID, TagID: id})
	if err != nil {
		return nil, err
	}
	return map[string]int64{"count": n}, nil
}

// GET /v1/spaces: in the spaces' order (spaceOrder.ts).
func (s *Server) listSpaces(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListSpaces(ctx, userID))
}

// GET /v1/spaces/{id}
func (s *Server) getSpace(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	id, err := pathID(r, "space")
	if err != nil {
		return nil, err
	}
	return q.GetSpace(ctx, store.GetSpaceParams{UserID: userID, ID: id})
}

type spaceLinkOut struct {
	store.ProfileLink
	Link *linkOut `json:"link"`
}

// GET /v1/spaces/{id}/links: the space's links with their link rows, in
// the space's order (getBySpace).
func (s *Server) listSpaceLinks(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	id, err := pathID(r, "space")
	if err != nil {
		return nil, err
	}
	rows, err := q.ListSpaceLinks(ctx, store.ListSpaceLinksParams{UserID: userID, SpaceID: id})
	if err != nil {
		return nil, err
	}
	out := make([]spaceLinkOut, len(rows))
	if len(rows) == 0 {
		return list[spaceLinkOut]{Items: out}, nil
	}
	ids := make([]string, len(rows))
	for i, row := range rows {
		ids[i] = row.LinkID
	}
	links, err := q.ListLinksByCreated(ctx, store.ListLinksByCreatedParams{
		UserID: userID, Ids: ids, CursorKey: "infinity", CursorID: zeroUUID, RowLimit: int32(len(ids)),
	})
	if err != nil {
		return nil, err
	}
	decorated, err := decorateLinks(ctx, q, userID, links)
	if err != nil {
		return nil, err
	}
	byID := map[string]*linkOut{}
	for i := range decorated {
		byID[decorated[i].ID] = &decorated[i]
	}
	for i, row := range rows {
		out[i] = spaceLinkOut{ProfileLink: row, Link: byID[row.LinkID]}
	}
	return list[spaceLinkOut]{Items: out}, nil
}

// GET /v1/space-links: which links are in which spaces, with per-space pins.
func (s *Server) listSpaceLinkMemberships(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListSpaceLinkMemberships(ctx, userID))
}

// GET /v1/space-notes
func (s *Server) listSpaceNoteMemberships(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListSpaceNoteMemberships(ctx, userID))
}

// GET /v1/space-tasks
func (s *Server) listSpaceTaskMemberships(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListSpaceTaskMemberships(ctx, userID))
}

// GET /v1/decks
func (s *Server) listDecks(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListDecks(ctx, userID))
}

// GET /v1/deck-links: every deck link of yours.
func (s *Server) listDeckLinks(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListDeckLinks(ctx, userID))
}

// GET /v1/decks/{id}/links: one deck's links at their places.
func (s *Server) listDeckLinksForDeck(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	id, err := pathID(r, "deck")
	if err != nil {
		return nil, err
	}
	found, err := q.DeckExists(ctx, store.DeckExistsParams{UserID: userID, ID: id})
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, notFound("no such deck")
	}
	return items(q.ListDeckLinksForDeck(ctx, store.ListDeckLinksForDeckParams{UserID: userID, DeckID: id}))
}

// GET /v1/deck-shares: newest first, never the hash.
func (s *Server) listDeckShares(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListDeckShares(ctx, userID))
}

// GET /v1/api-tokens: newest first, never the hash.
func (s *Server) listAPITokens(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListApiTokens(ctx, userID))
}

// GET /v1/agent-tokens: newest first, never the hash.
func (s *Server) listAgentTokens(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListAgentTokens(ctx, userID))
}

// GET /v1/inbox-proposals: pending, oldest first, at most 200.
func (s *Server) listInboxProposals(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	return items(q.ListPendingProposals(ctx, userID))
}

type countRef struct {
	Count int64 `json:"count"`
}

type projectOut struct {
	store.Project
	Links []countRef `json:"links"`
}

// GET /v1/projects: legacy projects with `links: [{count}]`.
func (s *Server) listProjects(ctx context.Context, q *store.Queries, _ *http.Request, userID string) (any, error) {
	rows, err := q.ListProjects(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]projectOut, len(rows))
	for i, p := range rows {
		out[i] = projectOut{
			Project: store.Project{
				ID: p.ID, UserID: p.UserID, Name: p.Name, Description: p.Description, IsStarred: p.IsStarred,
				CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt, LastModified: p.LastModified,
			},
			Links: []countRef{{Count: p.LinkCount}},
		}
	}
	return list[projectOut]{Items: out}, nil
}

// GET /v1/projects/{id}
func (s *Server) getProject(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	id, err := pathID(r, "project")
	if err != nil {
		return nil, err
	}
	return q.GetProject(ctx, store.GetProjectParams{UserID: userID, ID: id})
}
