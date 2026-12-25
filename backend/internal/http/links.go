package httpapi

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// A link as the Repository reads it: LINK_COLUMNS (packages/core/src/
// supabase/linkColumns.ts) plus changed_at, the legacy single tag, and the
// tags through link_tags. The three link queries return the same columns,
// so their rows convert to this one type.
type linkRow = store.ListLinksByCreatedRow

type linkOut struct {
	linkRow
	Tag      *store.Tag   `json:"tag"`
	LinkTags []linkTagOut `json:"link_tags"`
}

type linkTagOut struct {
	ID        string      `json:"id"`
	LinkID    string      `json:"link_id"`
	TagID     string      `json:"tag_id"`
	CreatedAt pgjson.Time `json:"created_at"`
	Tag       *store.Tag  `json:"tag"`
}

type linksPage struct {
	Items      []linkOut `json:"items"`
	NextCursor *string   `json:"next_cursor"`
	Total      *int64    `json:"total,omitempty"`
}

const (
	defaultLinkLimit = 1000
	maxLinkLimit     = 5000
	maxIDsPerRequest = 1000
	zeroUUID         = "00000000-0000-0000-0000-000000000000"
)

var linkOrders = map[string]string{"created": "infinity", "changed": "1970-01-01T00:00:00Z", "manual": "0"}

type linkQuery struct {
	order  string
	limit  int
	cursor *cursor
	params store.ListLinksByCreatedParams
	empty  bool // ids= was sent with no ids: nothing can match
}

func parseLinkQuery(qs url.Values, userID string) (*linkQuery, error) {
	lq := &linkQuery{order: qs.Get("order")}
	if lq.order == "" {
		lq.order = "created"
	}
	if _, ok := linkOrders[lq.order]; !ok {
		return nil, badRequest("order must be created, changed or manual")
	}
	var err error
	if lq.limit, err = parseLimit(qs.Get("limit"), defaultLinkLimit, maxLinkLimit); err != nil {
		return nil, err
	}
	if lq.cursor, err = decodeCursor(qs.Get("cursor"), lq.order); err != nil {
		return nil, err
	}
	p := &lq.params
	p.UserID = userID
	if qs.Has("ids") {
		if p.Ids, err = uuidList(qs.Get("ids"), "ids"); err != nil {
			return nil, err
		}
		lq.empty = len(p.Ids) == 0
	}
	if v := qs.Get("tag_id"); v != "" {
		id, ok := auth.NormalizeUUID(v)
		if !ok {
			return nil, badRequest("tag_id must be a UUID")
		}
		p.TagID = &id
	}
	if qs.Has("project_id") {
		if p.ProjectIds, err = uuidList(strings.Join(qs["project_id"], ","), "project_id"); err != nil {
			return nil, err
		}
		lq.empty = lq.empty || len(p.ProjectIds) == 0
	}
	if p.ChangedSince, err = parseTime("changed_since", qs.Get("changed_since")); err != nil {
		return nil, err
	}
	// The cursor's values are always bound (a valid placeholder when there is
	// none) so the casts in the query never see an empty string.
	p.CursorKey, p.CursorID = linkOrders[lq.order], zeroUUID
	if lq.cursor != nil {
		p.HasCursor, p.CursorKey, p.CursorID = true, lq.cursor.Key, lq.cursor.ID
	}
	p.RowLimit = int32(lq.limit + 1) // one more says whether there is a next page
	return lq, nil
}

func (lq *linkQuery) fetch(ctx context.Context, q *store.Queries) ([]linkRow, error) {
	if lq.empty {
		return []linkRow{}, nil
	}
	switch lq.order {
	case "changed":
		rows, err := q.ListLinksByChanged(ctx, store.ListLinksByChangedParams(lq.params))
		return convertRows(rows, func(r store.ListLinksByChangedRow) linkRow { return linkRow(r) }), err
	case "manual":
		rows, err := q.ListLinksByManual(ctx, store.ListLinksByManualParams(lq.params))
		return convertRows(rows, func(r store.ListLinksByManualRow) linkRow { return linkRow(r) }), err
	default:
		return q.ListLinksByCreated(ctx, lq.params)
	}
}

func convertRows[T any](rows []T, f func(T) linkRow) []linkRow {
	out := make([]linkRow, len(rows))
	for i, r := range rows {
		out[i] = f(r)
	}
	return out
}

func sortKey(order string, r linkRow) string {
	switch order {
	case "changed":
		return r.ChangedAt.CursorKey()
	case "manual":
		if r.OrderIndex == nil {
			return "9223372036854775807"
		}
		return strconv.FormatInt(int64(*r.OrderIndex), 10)
	default:
		return r.CreatedAt.CursorKey()
	}
}

// GET /v1/links: one keyset page of links.
func (s *Server) listLinks(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	lq, err := parseLinkQuery(r.URL.Query(), userID)
	if err != nil {
		return nil, err
	}
	rows, err := lq.fetch(ctx, q)
	if err != nil {
		return nil, err
	}
	page := linksPage{}
	if len(rows) > lq.limit {
		rows = rows[:lq.limit]
		last := rows[len(rows)-1]
		next := encodeCursor(cursor{Order: lq.order, Key: sortKey(lq.order, last), ID: last.ID})
		page.NextCursor = &next
	}
	if page.Items, err = decorateLinks(ctx, q, userID, rows); err != nil {
		return nil, err
	}
	if r.URL.Query().Get("include_total") == "1" && lq.cursor == nil {
		total := int64(0)
		if !lq.empty {
			p := lq.params
			total, err = q.CountLinks(ctx, store.CountLinksParams{
				UserID: p.UserID, Ids: p.Ids, TagID: p.TagID, ProjectIds: p.ProjectIds, ChangedSince: p.ChangedSince,
			})
			if err != nil {
				return nil, err
			}
		}
		page.Total = &total
	}
	return page, nil
}

// GET /v1/links/{id}
func (s *Server) getLink(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	id, ok := auth.NormalizeUUID(r.PathValue("id"))
	if !ok {
		return nil, notFound("no such link")
	}
	rows, err := q.ListLinksByCreated(ctx, store.ListLinksByCreatedParams{
		UserID: userID, Ids: []string{id}, CursorKey: "infinity", CursorID: zeroUUID, RowLimit: 1,
	})
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, notFound("no such link")
	}
	out, err := decorateLinks(ctx, q, userID, rows)
	if err != nil {
		return nil, err
	}
	return out[0], nil
}

// decorateLinks adds each link's legacy tag and link_tags (with their tags),
// two queries for the whole page.
func decorateLinks(ctx context.Context, q *store.Queries, userID string, rows []linkRow) ([]linkOut, error) {
	out := make([]linkOut, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	ids := make([]string, len(rows))
	tagIDs := []string{}
	seenTag := map[string]bool{}
	for i, r := range rows {
		ids[i] = r.ID
		if r.TagID != nil && !seenTag[*r.TagID] {
			seenTag[*r.TagID] = true
			tagIDs = append(tagIDs, *r.TagID)
		}
	}
	tags := map[string]*store.Tag{}
	if len(tagIDs) > 0 {
		found, err := q.ListTagsByIDs(ctx, store.ListTagsByIDsParams{UserID: userID, Ids: tagIDs})
		if err != nil {
			return nil, err
		}
		for i := range found {
			tags[found[i].ID] = &found[i]
		}
	}
	lts, err := q.ListLinkTagsForLinks(ctx, store.ListLinkTagsForLinksParams{UserID: userID, LinkIds: ids})
	if err != nil {
		return nil, err
	}
	byLink := map[string][]linkTagOut{}
	for _, lt := range lts {
		item := linkTagOut{ID: lt.ID, LinkID: lt.LinkID, TagID: lt.TagID, CreatedAt: lt.CreatedAt}
		if lt.TID != nil {
			item.Tag = &store.Tag{
				ID: *lt.TID, UserID: deref(lt.TUserID), Name: deref(lt.TName), Color: deref(lt.TColor),
				CreatedAt: lt.TCreatedAt, UpdatedAt: lt.TUpdatedAt,
			}
		}
		byLink[lt.LinkID] = append(byLink[lt.LinkID], item)
	}
	for i, r := range rows {
		out[i] = linkOut{linkRow: r, LinkTags: byLink[r.ID]}
		if out[i].LinkTags == nil {
			out[i].LinkTags = []linkTagOut{}
		}
		if r.TagID != nil {
			out[i].Tag = tags[*r.TagID]
		}
	}
	return out, nil
}

type deletionOut struct {
	LinkID    string      `json:"link_id"`
	DeletedAt pgjson.Time `json:"deleted_at"`
}

type deletionsPage struct {
	Items      []deletionOut `json:"items"`
	NextCursor *string       `json:"next_cursor"`
}

// GET /v1/link-deletions?since=: tombstones of deleted links, newest first.
func (s *Server) listLinkDeletions(ctx context.Context, q *store.Queries, r *http.Request, userID string) (any, error) {
	qs := r.URL.Query()
	limit, err := parseLimit(qs.Get("limit"), defaultLinkLimit, maxLinkLimit)
	if err != nil {
		return nil, err
	}
	cur, err := decodeCursor(qs.Get("cursor"), "deletions")
	if err != nil {
		return nil, err
	}
	since, err := parseTime("since", qs.Get("since"))
	if err != nil {
		return nil, err
	}
	p := store.ListLinkDeletionsParams{
		UserID: userID, Since: since, CursorKey: "1970-01-01T00:00:00Z", CursorID: zeroUUID, RowLimit: int32(limit + 1),
	}
	if cur != nil {
		p.HasCursor, p.CursorKey, p.CursorID = true, cur.Key, cur.ID
	}
	rows, err := q.ListLinkDeletions(ctx, p)
	if err != nil {
		return nil, err
	}
	page := deletionsPage{Items: make([]deletionOut, 0, len(rows))}
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[len(rows)-1]
		next := encodeCursor(cursor{Order: "deletions", Key: last.DeletedAt.CursorKey(), ID: last.ID})
		page.NextCursor = &next
	}
	for _, d := range rows {
		page.Items = append(page.Items, deletionOut{LinkID: d.LinkID, DeletedAt: d.DeletedAt})
	}
	return page, nil
}

func parseLimit(v string, def, max int) (int, error) {
	if v == "" {
		return def, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 1 || n > max {
		return 0, badRequest("limit must be 1–" + strconv.Itoa(max))
	}
	return n, nil
}

// uuidList reads "a,b,c" (deduplicated, order kept).
func uuidList(v, name string) ([]string, error) {
	out := []string{}
	seen := map[string]bool{}
	for _, part := range strings.Split(v, ",") {
		if strings.TrimSpace(part) == "" {
			continue
		}
		id, ok := auth.NormalizeUUID(part)
		if !ok {
			return nil, badRequest(name + " must be UUIDs separated by commas")
		}
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	if len(out) > maxIDsPerRequest {
		return nil, badRequest(name + ": at most " + strconv.Itoa(maxIDsPerRequest) + " ids")
	}
	return out, nil
}

func deref[T any](p *T) T {
	var zero T
	if p == nil {
		return zero
	}
	return *p
}
