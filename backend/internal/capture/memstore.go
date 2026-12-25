package capture

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/ryanpatk/memex/backend/internal/pgjson"
)

// MemoryStore is an in-memory Store for one user (port of
// capture/memoryStore.ts), for tests of anything built on the service. It
// enforces the same unique (source, source_id) rule as the database.
type MemoryStore struct {
	mu          sync.Mutex
	Links       []MemoryLink
	Spaces      map[string]bool
	Tags        map[string]bool
	Memberships [][2]string // link id, space id
	LinkTags    [][2]string // link id, tag id
	Now         func() time.Time
	seq         int
}

// MemoryLink is a stored row: the API shape plus what capture writes besides.
type MemoryLink struct {
	Link
	OrderIndex *int64
}

// NewMemoryStore makes a store with these spaces and tags.
func NewMemoryStore(links []Link, spaces, tags []string, now func() time.Time) *MemoryStore {
	s := &MemoryStore{Spaces: map[string]bool{}, Tags: map[string]bool{}, Now: now}
	for _, l := range links {
		s.Links = append(s.Links, MemoryLink{Link: l})
	}
	for _, id := range spaces {
		s.Spaces[id] = true
	}
	for _, id := range tags {
		s.Tags[id] = true
	}
	if s.Now == nil {
		s.Now = time.Now
	}
	return s
}

// MightMatch is repositoryStore.mightMatch: a candidate worth re-checking.
func MightMatch(l Link, m LinkMatch) bool {
	if m.SourceID != nil && *m.SourceID != "" && l.Source != nil && *l.Source == m.Source && eqPtr(l.SourceID, m.SourceID) {
		return true
	}
	if m.URLKey != nil && *m.URLKey != "" && l.URLKey != nil && *l.URLKey == *m.URLKey {
		return true
	}
	if contains(m.URLs, l.URL) {
		return true
	}
	for _, f := range m.IDFragments {
		if URLHasFragment(l.URL, f) {
			return true
		}
	}
	return false
}

func (s *MemoryStore) sorted(keep func(Link) bool) []Link {
	var out []Link
	for _, l := range s.Links {
		if keep(l.Link) {
			out = append(out, l.Link)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].CreatedAt.Time.Before(out[j].CreatedAt.Time) })
	return out
}

func (s *MemoryStore) FindCandidates(_ context.Context, m LinkMatch) ([]Link, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sorted(func(l Link) bool { return MightMatch(l, m) }), nil
}

func (s *MemoryStore) FindCandidatesMany(_ context.Context, ms []LinkMatch) ([]Link, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sorted(func(l Link) bool {
		for _, m := range ms {
			if MightMatch(l, m) {
				return true
			}
		}
		return false
	}), nil
}

func (s *MemoryStore) clash(link NewLink) bool {
	if link.SourceID == nil || *link.SourceID == "" {
		return false
	}
	for _, l := range s.Links {
		if l.Source != nil && *l.Source == link.Source && eqPtr(l.SourceID, link.SourceID) {
			return true
		}
	}
	return false
}

func (s *MemoryStore) insert(link NewLink) Link {
	s.seq++
	src := link.Source
	row := Link{
		ID:              fmt.Sprintf("00000000-0000-4000-8000-%012d", s.seq),
		URL:             link.URL,
		Title:           link.Title,
		Description:     link.Description,
		FaviconURL:      link.FaviconURL,
		PreviewImageURL: link.PreviewImageURL,
		Source:          &src,
		SourceID:        link.SourceID,
		Lists:           link.Lists,
		CapturedBy:      strPtr(link.CapturedBy),
		CapturedClient:  link.CapturedClient,
		URLKey:          link.URLKey,
		Excerpt:         link.Excerpt,
		ContentStatus:   link.ContentStatus,
	}
	if link.ContentMeta != nil {
		row.ContentMeta, _ = json.Marshal(link.ContentMeta)
	}
	if link.CreatedAt != nil {
		row.CreatedAt = pgjson.At(*link.CreatedAt)
	} else {
		row.CreatedAt = pgjson.At(s.Now())
	}
	s.Links = append(s.Links, MemoryLink{Link: row, OrderIndex: link.OrderIndex})
	return row
}

func (s *MemoryStore) InsertLink(_ context.Context, link NewLink) (Link, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.clash(link) {
		return Link{}, ErrConflict
	}
	return s.insert(link), nil
}

func (s *MemoryStore) InsertLinks(_ context.Context, links []NewLink) ([]Link, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, link := range links {
		if s.clash(link) {
			return nil, ErrConflict
		}
		for _, other := range links[:i] {
			if link.SourceID != nil && *link.SourceID != "" && other.Source == link.Source && eqPtr(other.SourceID, link.SourceID) {
				return nil, ErrConflict
			}
		}
	}
	out := make([]Link, 0, len(links))
	for _, link := range links {
		out = append(out, s.insert(link))
	}
	return out, nil
}

func (s *MemoryStore) TopOrderIndex(context.Context) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	min := int64(1)
	for _, l := range s.Links {
		if l.OrderIndex != nil && *l.OrderIndex < min {
			min = *l.OrderIndex
		}
	}
	return min, nil
}

func (s *MemoryStore) find(id string) *MemoryLink {
	for i := range s.Links {
		if s.Links[i].ID == id {
			return &s.Links[i]
		}
	}
	return nil
}

func (s *MemoryStore) SetLists(_ context.Context, id string, lists []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if l := s.find(id); l != nil {
		l.Lists = lists
	}
	return nil
}

func (s *MemoryStore) owned(ids []string, has func(string) bool) []string {
	out := []string{}
	for _, id := range ids {
		if has(id) {
			out = append(out, id)
		}
	}
	return out
}

func (s *MemoryStore) OwnedLinkIDs(_ context.Context, ids []string) ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.owned(ids, func(id string) bool { return s.find(id) != nil }), nil
}

func (s *MemoryStore) OwnedSpaceIDs(_ context.Context, ids []string) ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.owned(ids, func(id string) bool { return s.Spaces[id] }), nil
}

func (s *MemoryStore) OwnedTagIDs(_ context.Context, ids []string) ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.owned(ids, func(id string) bool { return s.Tags[id] }), nil
}

func (s *MemoryStore) AddToSpace(_ context.Context, linkID, spaceID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, m := range s.Memberships {
		if m == [2]string{linkID, spaceID} {
			return nil
		}
	}
	s.Memberships = append(s.Memberships, [2]string{linkID, spaceID})
	return nil
}

func (s *MemoryStore) AddTags(_ context.Context, linkID string, tagIDs []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
next:
	for _, t := range tagIDs {
		for _, m := range s.LinkTags {
			if m == [2]string{linkID, t} {
				continue next
			}
		}
		s.LinkTags = append(s.LinkTags, [2]string{linkID, t})
	}
	return nil
}

func (s *MemoryStore) DeleteLink(_ context.Context, id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.Links {
		if s.Links[i].ID == id {
			s.Links = append(s.Links[:i], s.Links[i+1:]...)
			return true, nil
		}
	}
	return false, nil
}

func (s *MemoryStore) GetLink(_ context.Context, id string) (*Link, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if l := s.find(id); l != nil {
		out := l.Link
		return &out, nil
	}
	return nil, nil
}

func (s *MemoryStore) UpdateContent(_ context.Context, id string, u ContentUpdate) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	l := s.find(id)
	if l == nil {
		return nil
	}
	if u.Patch != nil {
		l.Excerpt = u.Patch.Excerpt
		l.ContentMeta, _ = json.Marshal(u.Patch.ContentMeta)
		status := u.Patch.ContentStatus
		l.ContentStatus = &status
		if t := parseISOTime(u.Patch.ContentFetchedAt); t != nil {
			l.ContentFetchedAt = pgjson.At(*t)
		}
	}
	if u.Title != nil {
		l.Title = u.Title
	}
	if u.Description != nil {
		l.Description = u.Description
	}
	if u.FaviconURL != nil {
		l.FaviconURL = u.FaviconURL
	}
	if u.PreviewImageURL != nil {
		l.PreviewImageURL = u.PreviewImageURL
	}
	return nil
}

var _ Store = (*MemoryStore)(nil)
