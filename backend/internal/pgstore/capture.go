package pgstore

import (
	"context"
	"encoding/json"
	"strings"
	"sync"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
	"github.com/ryanpatk/memex/backend/internal/store"
)

const (
	// maxCandidates is MAX_CANDIDATES: rows read back for one match.
	maxCandidates = 25
	// maxFilterChars is MAX_FILTER_CHARS. memex-api split a batch's candidate
	// read so no PostgREST URL got long; there is no URL here, but the same
	// split keeps each read's row cap (4 × 25) meaning what it meant.
	maxFilterChars = 4500
)

// CaptureStore is capture.Store and capture.EnrichStore for one user (port
// of api/src/store.ts). Every query runs in auth.UserTx and names the user.
type CaptureStore struct {
	db     *DB
	userID string

	mu        sync.Mutex
	projectID string
}

var (
	_ capture.Store       = (*CaptureStore)(nil)
	_ capture.EnrichStore = (*CaptureStore)(nil)
)

// Capture returns the capture store for one user.
func (d *DB) Capture(userID string) *CaptureStore { return &CaptureStore{db: d, userID: userID} }

// library is defaultProjectId: the hidden legacy "Library" project every
// link still needs (links.project_id is NOT NULL), made on first use.
func (s *CaptureStore) library(ctx context.Context, q *store.Queries) (string, error) {
	s.mu.Lock()
	id := s.projectID
	s.mu.Unlock()
	if id != "" {
		return id, nil
	}
	found, err := q.FindLibraryProject(ctx, s.userID)
	if err != nil {
		return "", err
	}
	if len(found) > 0 {
		id = found[0]
	} else if id, err = q.CreateLibraryProject(ctx, s.userID); err != nil {
		return "", err
	}
	return id, nil
}

func (s *CaptureStore) remember(projectID string) {
	s.mu.Lock()
	s.projectID = projectID
	s.mu.Unlock()
}

func linkOf(r store.CaptureCandidatesRow) capture.Link {
	lists := r.Lists
	if lists == nil {
		lists = []string{}
	}
	return capture.Link{
		ID:               r.ID,
		URL:              r.Url,
		Title:            r.Title,
		Description:      r.Description,
		FaviconURL:       r.FaviconUrl,
		PreviewImageURL:  r.PreviewImageUrl,
		Source:           r.Source,
		SourceID:         r.SourceID,
		Lists:            lists,
		CapturedBy:       r.CapturedBy,
		CapturedClient:   r.CapturedClient,
		URLKey:           r.UrlKey,
		CreatedAt:        r.CreatedAt,
		Excerpt:          r.Excerpt,
		ContentMeta:      r.ContentMeta,
		ContentStatus:    r.ContentStatus,
		ContentFetchedAt: r.ContentFetchedAt,
	}
}

// pgQuote is api/src/db.ts pgQuote, only to measure a term as memex-api did.
func pgQuote(v string) string {
	return `"` + strings.NewReplacer(`"`, `\"`, `\`, `\\`).Replace(v) + `"`
}

// termLengths is candidateTerms, measured: how many PostgREST terms a match
// made and their length with separators, in UTF-16 units.
func termLengths(m capture.LinkMatch) (count, length int) {
	add := func(t string) {
		count++
		length += jscompat.Len(t) + 1
	}
	if m.SourceID != nil && *m.SourceID != "" {
		add("and(source.eq." + pgQuote(m.Source) + ",source_id.eq." + pgQuote(*m.SourceID) + ")")
	}
	if m.URLKey != nil && *m.URLKey != "" {
		add("url_key.eq." + pgQuote(*m.URLKey))
	}
	if len(m.URLs) > 0 {
		quoted := make([]string, len(m.URLs))
		for i, u := range m.URLs {
			quoted[i] = pgQuote(u)
		}
		add("url.in.(" + strings.Join(quoted, ",") + ")")
	}
	for _, f := range m.IDFragments {
		add("url.like." + pgQuote("*"+f+"*"))
	}
	return count, length
}

// candidateParams is one read's filter for some matches.
func (s *CaptureStore) candidateParams(matches []capture.LinkMatch, limit int32) store.CaptureCandidatesParams {
	p := store.CaptureCandidatesParams{
		UserID: s.userID, SourceIds: []string{}, SourceKeys: []string{}, UrlKeys: []string{},
		Urls: []string{}, LikePatterns: []string{}, RowLimit: limit,
	}
	for _, m := range matches {
		if m.SourceID != nil && *m.SourceID != "" {
			p.SourceIds = append(p.SourceIds, *m.SourceID)
			p.SourceKeys = append(p.SourceKeys, m.Source+"\x1f"+*m.SourceID)
		}
		if m.URLKey != nil && *m.URLKey != "" {
			p.UrlKeys = append(p.UrlKeys, *m.URLKey)
		}
		p.Urls = append(p.Urls, m.URLs...)
		// Fragments come from validated ids; the only wildcard they can hold is
		// `_` (YouTube ids), and a looser match only over-fetches.
		for _, f := range m.IDFragments {
			p.LikePatterns = append(p.LikePatterns, "%"+f+"%")
		}
	}
	return p
}

func (s *CaptureStore) FindCandidates(ctx context.Context, m capture.LinkMatch) ([]capture.Link, error) {
	if n, _ := termLengths(m); n == 0 {
		return []capture.Link{}, nil
	}
	var out []capture.Link
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		rows, err := q.CaptureCandidates(ctx, s.candidateParams([]capture.LinkMatch{m}, maxCandidates))
		for _, r := range rows {
			out = append(out, linkOf(r))
		}
		return err
	})
	return out, err
}

// FindCandidatesMany splits the matches as candidateFilters did and reads
// each part (up to 4 × 25 rows), keeping the first copy of a row.
func (s *CaptureStore) FindCandidatesMany(ctx context.Context, matches []capture.LinkMatch) ([]capture.Link, error) {
	var groups [][]capture.LinkMatch
	var cur []capture.LinkMatch
	terms, size := 0, 0
	for _, m := range matches {
		n, length := termLengths(m)
		if terms > 0 && size+length > maxFilterChars {
			groups = append(groups, cur)
			cur, terms, size = nil, 0, 0
		}
		cur = append(cur, m)
		terms += n
		size += length
	}
	if terms > 0 {
		groups = append(groups, cur)
	}
	out := []capture.Link{}
	if len(groups) == 0 {
		return out, nil
	}
	seen := map[string]bool{}
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		for _, g := range groups {
			rows, err := q.CaptureCandidates(ctx, s.candidateParams(g, maxCandidates*4))
			if err != nil {
				return err
			}
			for _, r := range rows {
				if !seen[r.ID] {
					seen[r.ID] = true
					out = append(out, linkOf(r))
				}
			}
		}
		return nil
	})
	return out, err
}

func (s *CaptureStore) insertParams(projectID string, link capture.NewLink, order int64) (store.CaptureInsertLinkParams, error) {
	lists := link.Lists
	if lists == nil {
		lists = []string{}
	}
	p := store.CaptureInsertLinkParams{
		UserID: s.userID, ProjectID: projectID, Url: link.URL, Title: link.Title,
		Description: link.Description, FaviconUrl: link.FaviconURL, PreviewImageUrl: link.PreviewImageURL,
		Source: emptyNil(strp(link.Source)), SourceID: link.SourceID, Lists: lists,
		CapturedBy: emptyNil(strp(link.CapturedBy)), CapturedClient: link.CapturedClient, UrlKey: link.URLKey,
		OrderIndex: int32(order), CreatedAt: timePtr(link.CreatedAt),
		PostedAt: timePtr(link.PostedAt), PlatformSavedAt: timePtr(link.PlatformSavedAt),
	}
	if link.HasContent {
		p.Excerpt = link.Excerpt
		p.ContentStatus = link.ContentStatus
		if link.ContentMeta != nil {
			meta, err := json.Marshal(link.ContentMeta)
			if err != nil {
				return p, err
			}
			p.ContentMeta = meta
		}
	}
	return p, nil
}

// InsertLink puts a capture at the top of the Library's order, as the app does.
func (s *CaptureStore) InsertLink(ctx context.Context, link capture.NewLink) (capture.Link, error) {
	var out capture.Link
	var project string
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		var err error
		if project, err = s.library(ctx, q); err != nil {
			return err
		}
		top, err := q.CaptureTopOrder(ctx, store.CaptureTopOrderParams{UserID: s.userID, ProjectID: project})
		if err != nil {
			return err
		}
		p, err := s.insertParams(project, link, top-1)
		if err != nil {
			return err
		}
		row, err := q.CaptureInsertLink(ctx, p)
		if err != nil {
			return err
		}
		out = linkOf(store.CaptureCandidatesRow(row))
		return nil
	})
	if isUniqueViolation(err) {
		return capture.Link{}, capture.ErrConflict
	}
	if err == nil {
		s.remember(project)
	}
	return out, err
}

// InsertLinks inserts a batch in one transaction, in order: all or none,
// like memex-api's single bulk INSERT. Each row brings its own order_index.
func (s *CaptureStore) InsertLinks(ctx context.Context, links []capture.NewLink) ([]capture.Link, error) {
	out := []capture.Link{}
	if len(links) == 0 {
		return out, nil
	}
	var project string
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		var err error
		if project, err = s.library(ctx, q); err != nil {
			return err
		}
		for _, link := range links {
			var order int64
			if link.OrderIndex != nil {
				order = *link.OrderIndex
			} else {
				top, err := q.CaptureTopOrder(ctx, store.CaptureTopOrderParams{UserID: s.userID, ProjectID: project})
				if err != nil {
					return err
				}
				order = top - 1
			}
			p, err := s.insertParams(project, link, order)
			if err != nil {
				return err
			}
			row, err := q.CaptureInsertLink(ctx, p)
			if err != nil {
				return err
			}
			out = append(out, linkOf(store.CaptureCandidatesRow(row)))
		}
		return nil
	})
	if isUniqueViolation(err) {
		return nil, capture.ErrConflict
	}
	if err != nil {
		return nil, err
	}
	s.remember(project)
	return out, nil
}

func (s *CaptureStore) TopOrderIndex(ctx context.Context) (int64, error) {
	var top int64
	var project string
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		var err error
		if project, err = s.library(ctx, q); err != nil {
			return err
		}
		top, err = q.CaptureTopOrder(ctx, store.CaptureTopOrderParams{UserID: s.userID, ProjectID: project})
		return err
	})
	if err == nil {
		s.remember(project)
	}
	return top, err
}

func (s *CaptureStore) SetLists(ctx context.Context, linkID string, lists []string) error {
	if lists == nil {
		lists = []string{}
	}
	return s.db.write(ctx, s.userID, func(q *store.Queries) error {
		return q.CaptureSetLists(ctx, store.CaptureSetListsParams{Lists: lists, ID: linkID, UserID: s.userID})
	})
}

// owned keeps the ids (in the order given) that the user has. A value that
// isn't a UUID is nobody's, as memex-api's inList refused it.
func (s *CaptureStore) owned(ctx context.Context, ids []string, read func(*store.Queries, []string) ([]string, error)) ([]string, error) {
	out := []string{}
	valid := make([]string, 0, len(ids))
	for _, id := range ids {
		if auth.IsUUID(id) {
			valid = append(valid, id)
		}
	}
	if len(valid) == 0 {
		return out, nil
	}
	found := map[string]bool{}
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		rows, err := read(q, valid)
		for _, id := range rows {
			found[id] = true
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	for _, id := range ids {
		if found[id] {
			out = append(out, id)
		}
	}
	return out, nil
}

func (s *CaptureStore) OwnedLinkIDs(ctx context.Context, ids []string) ([]string, error) {
	return s.owned(ctx, ids, func(q *store.Queries, v []string) ([]string, error) {
		return q.OwnedLinkIDs(ctx, store.OwnedLinkIDsParams{UserID: s.userID, Ids: v})
	})
}

func (s *CaptureStore) OwnedSpaceIDs(ctx context.Context, ids []string) ([]string, error) {
	return s.owned(ctx, ids, func(q *store.Queries, v []string) ([]string, error) {
		return q.OwnedSpaceIDs(ctx, store.OwnedSpaceIDsParams{UserID: s.userID, Ids: v})
	})
}

func (s *CaptureStore) OwnedTagIDs(ctx context.Context, ids []string) ([]string, error) {
	return s.owned(ctx, ids, func(q *store.Queries, v []string) ([]string, error) {
		return q.OwnedTagIDs(ctx, store.OwnedTagIDsParams{UserID: s.userID, Ids: v})
	})
}

func (s *CaptureStore) AddToSpace(ctx context.Context, linkID, spaceID string) error {
	return s.db.write(ctx, s.userID, func(q *store.Queries) error {
		return q.CaptureAddToSpace(ctx, store.CaptureAddToSpaceParams{LinkID: linkID, UserID: s.userID, SpaceID: spaceID})
	})
}

func (s *CaptureStore) AddTags(ctx context.Context, linkID string, tagIDs []string) error {
	if len(tagIDs) == 0 {
		return nil
	}
	return s.db.write(ctx, s.userID, func(q *store.Queries) error {
		return q.CaptureAddTags(ctx, store.CaptureAddTagsParams{UserID: s.userID, TagIds: tagIDs, LinkID: linkID})
	})
}

// DeleteLink deletes one link; the database's trigger records the tombstone.
func (s *CaptureStore) DeleteLink(ctx context.Context, linkID string) (bool, error) {
	if !auth.IsUUID(linkID) {
		return false, nil
	}
	var deleted bool
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		ids, err := q.CaptureDeleteLink(ctx, store.CaptureDeleteLinkParams{ID: linkID, UserID: s.userID})
		deleted = len(ids) > 0
		return err
	})
	return deleted, err
}

func (s *CaptureStore) GetLink(ctx context.Context, linkID string) (*capture.Link, error) {
	if !auth.IsUUID(linkID) {
		return nil, nil
	}
	var out *capture.Link
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		row, err := q.CaptureGetLink(ctx, store.CaptureGetLinkParams{ID: linkID, UserID: s.userID})
		if noRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		l := linkOf(store.CaptureCandidatesRow(row))
		out = &l
		return nil
	})
	return out, err
}

// UpdateContent writes only the columns the read behind a capture may write.
func (s *CaptureStore) UpdateContent(ctx context.Context, linkID string, u capture.ContentUpdate) error {
	p := store.CaptureUpdateContentParams{
		Title: u.Title, Description: u.Description, FaviconUrl: u.FaviconURL, PreviewImageUrl: u.PreviewImageURL,
		ID: linkID, UserID: s.userID,
	}
	if u.Patch != nil {
		meta, err := json.Marshal(u.Patch.ContentMeta)
		if err != nil {
			return err
		}
		p.SetContent = true
		p.Excerpt = u.Patch.Excerpt
		p.ContentMeta = meta
		p.ContentStatus = emptyNil(strp(u.Patch.ContentStatus))
		p.ContentFetchedAt, _ = parseStamp(u.Patch.ContentFetchedAt)
	}
	if !p.SetContent && p.Title == nil && p.Description == nil && p.FaviconUrl == nil && p.PreviewImageUrl == nil {
		return nil
	}
	return s.db.write(ctx, s.userID, func(q *store.Queries) error { return q.CaptureUpdateContent(ctx, p) })
}
