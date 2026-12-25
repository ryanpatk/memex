package decks

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"sync"
	"time"
)

// MemStore is an in-memory Store over rows shaped like the tables (the
// golden vectors' state), answering as the PostgREST queries publicDeck.ts
// sends would. Timestamps are text in one form (FormatTimestamp's), so
// comparing them as text is comparing times.
type MemStore struct {
	Shares       []MemShare       `json:"deck_shares"`
	Decks        []MemDeck        `json:"decks"`
	Links        []MemLink        `json:"links"`
	DeckLinks    []MemDeckLink    `json:"deck_links"`
	ProfileLinks []MemProfileLink `json:"profile_links"`
	LinkTags     []MemLinkTag     `json:"link_tags"`
	// Fail names tables whose reads fail ("deck_shares", "decks",
	// "deck_links", "links"), and "touch" for the last_viewed_at write.
	Fail []string `json:"fail,omitempty"`

	mu      sync.Mutex
	Touches []MemTouch `json:"-"`
}

type MemShare struct {
	ID           string  `json:"id"`
	UserID       string  `json:"user_id"`
	DeckID       string  `json:"deck_id"`
	TokenHash    string  `json:"token_hash"`
	RevokedAt    *string `json:"revoked_at"`
	ExpiresAt    *string `json:"expires_at"`
	LastViewedAt *string `json:"last_viewed_at"`
}

type MemDeck struct {
	ID     string          `json:"id"`
	UserID string          `json:"user_id"`
	Name   string          `json:"name"`
	Query  json.RawMessage `json:"query"`
	Layout json.RawMessage `json:"layout"`
}

type MemLink struct {
	ID          string          `json:"id"`
	UserID      string          `json:"user_id"`
	URL         string          `json:"url"`
	Title       *string         `json:"title"`
	Description *string         `json:"description"`
	FaviconURL  *string         `json:"favicon_url"`
	Source      *string         `json:"source"`
	CreatedAt   string          `json:"created_at"`
	TagID       *string         `json:"tag_id"`
	Excerpt     *string         `json:"excerpt"`
	ContentMeta json.RawMessage `json:"content_meta"`
}

type MemDeckLink struct {
	UserID    string `json:"user_id"`
	DeckID    string `json:"deck_id"`
	LinkID    string `json:"link_id"`
	Position  int    `json:"position"`
	CreatedAt string `json:"created_at"`
	Hidden    bool   `json:"hidden"`
}

type MemProfileLink struct {
	ProfileID       string `json:"profile_id"`
	LinkID          string `json:"link_id"`
	IsSuperFavorite bool   `json:"is_super_favorite"`
	PinPosition     *int   `json:"pin_position"`
}

type MemLinkTag struct {
	LinkID string `json:"link_id"`
	TagID  string `json:"tag_id"`
}

// MemTouch is one last_viewed_at write.
type MemTouch struct {
	ShareID string `json:"share_id"`
	At      string `json:"at"`
}

var errMemFail = errors.New("memstore: read failed")

func (m *MemStore) fails(table string) bool {
	for _, f := range m.Fail {
		if f == table {
			return true
		}
	}
	return false
}

func parseTime(s string) (time.Time, bool) {
	ms, ok := dateParse(s)
	if !ok {
		return time.Time{}, false
	}
	return time.UnixMilli(ms).UTC(), true
}

func (m *MemStore) LookupShare(_ context.Context, tokenHashHex string, now time.Time) (*ShareRow, error) {
	if m.fails("deck_shares") {
		return nil, errMemFail
	}
	for _, s := range m.Shares {
		if s.TokenHash != tokenHashHex || s.RevokedAt != nil {
			continue
		}
		if s.ExpiresAt != nil {
			if t, ok := parseTime(*s.ExpiresAt); !ok || !t.After(now) {
				continue
			}
		}
		row := &ShareRow{ID: s.ID, UserID: s.UserID, DeckID: s.DeckID}
		if s.LastViewedAt != nil {
			if t, ok := parseTime(*s.LastViewedAt); ok {
				row.LastViewedAt = &t
			}
		}
		return row, nil
	}
	return nil, nil
}

func (m *MemStore) GetDeck(_ context.Context, ownerID, deckID string) (*DeckRow, error) {
	if m.fails("decks") {
		return nil, errMemFail
	}
	for _, d := range m.Decks {
		if d.ID == deckID && d.UserID == ownerID {
			return &DeckRow{ID: d.ID, Name: d.Name, Query: d.Query, Layout: d.Layout}, nil
		}
	}
	return nil, nil
}

func (m *MemStore) link(ownerID, id string) *MemLink {
	for i := range m.Links {
		if m.Links[i].ID == id && m.Links[i].UserID == ownerID {
			return &m.Links[i]
		}
	}
	return nil
}

func (m *MemStore) HandPickedLinks(_ context.Context, ownerID, deckID string, limit int) ([]PublicLink, error) {
	if m.fails("deck_links") {
		return nil, errMemFail
	}
	var rows []MemDeckLink
	for _, r := range m.DeckLinks {
		if r.UserID == ownerID && r.DeckID == deckID && !r.Hidden && m.link(ownerID, r.LinkID) != nil {
			rows = append(rows, r)
		}
	}
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.Position != b.Position {
			return a.Position < b.Position
		}
		if a.CreatedAt != b.CreatedAt {
			return a.CreatedAt < b.CreatedAt
		}
		return a.LinkID < b.LinkID
	})
	if len(rows) > limit {
		rows = rows[:limit]
	}
	out := make([]PublicLink, 0, len(rows))
	for _, r := range rows {
		l := m.link(ownerID, r.LinkID)
		out = append(out, PublicLink{URL: l.URL, Title: l.Title, FaviconURL: l.FaviconURL})
	}
	return out, nil
}

func (m *MemStore) AllDecks(_ context.Context, ownerID string) ([]DeckRow, error) {
	if m.fails("decks") {
		return nil, errMemFail
	}
	var out []DeckRow
	for _, d := range m.Decks {
		if d.UserID == ownerID {
			out = append(out, DeckRow{ID: d.ID, Name: d.Name, Query: d.Query, Layout: d.Layout})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func (m *MemStore) DeckLinkRows(_ context.Context, ownerID string, deckID *string) ([]DeckLinkRow, error) {
	if m.fails("deck_links") {
		return nil, errMemFail
	}
	var out []DeckLinkRow
	for _, r := range m.DeckLinks {
		if r.UserID == ownerID && (deckID == nil || r.DeckID == *deckID) {
			out = append(out, DeckLinkRow{DeckID: r.DeckID, LinkID: r.LinkID, Position: r.Position, CreatedAt: r.CreatedAt, Hidden: r.Hidden})
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].DeckID != out[j].DeckID {
			return out[i].DeckID < out[j].DeckID
		}
		return out[i].LinkID < out[j].LinkID
	})
	return out, nil
}

func (m *MemStore) LibraryLinks(_ context.Context, ownerID string, want LibraryColumns) ([]LibraryLink, error) {
	if m.fails("links") {
		return nil, errMemFail
	}
	var out []LibraryLink
	for _, l := range m.Links {
		if l.UserID != ownerID {
			continue
		}
		row := LibraryLink{ID: l.ID, URL: l.URL, Title: l.Title, Description: l.Description, FaviconURL: l.FaviconURL, Source: l.Source, CreatedAt: l.CreatedAt}
		if want.Content {
			row.Excerpt = l.Excerpt
		}
		if want.Content || want.Meta {
			row.ContentMeta = l.ContentMeta
		}
		if want.Spaces {
			for _, p := range m.ProfileLinks {
				if p.LinkID == l.ID {
					row.Spaces = append(row.Spaces, ProfileLink{ProfileID: p.ProfileID, IsSuperFavorite: p.IsSuperFavorite, PinPosition: p.PinPosition})
				}
			}
		}
		if want.Tags {
			row.TagID = l.TagID
			for _, t := range m.LinkTags {
				if t.LinkID == l.ID {
					row.LinkTags = append(row.LinkTags, t.TagID)
				}
			}
		}
		out = append(out, row)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func (m *MemStore) TouchShare(_ context.Context, ownerID, shareID string, at time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fails("touch") {
		return errMemFail
	}
	for i := range m.Shares {
		if m.Shares[i].ID == shareID && m.Shares[i].UserID == ownerID {
			v := at.UTC().Format("2006-01-02T15:04:05.000Z")
			m.Shares[i].LastViewedAt = &v
			m.Touches = append(m.Touches, MemTouch{ShareID: shareID, At: v})
		}
	}
	return nil
}
