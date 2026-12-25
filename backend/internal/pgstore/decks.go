package pgstore

import (
	"context"
	"time"

	"github.com/ryanpatk/memex/backend/internal/decks"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// ShareStore is decks.Store: the reads behind GET /share/decks/<token>.
// Only LookupShare runs before the owner is known (auth.ServiceTx, the hash
// lookup the guard allows); everything after it runs as the share's owner
// through auth.UserTx, so RLS backs up each query's own user predicate.
type ShareStore struct{ db *DB }

var _ decks.Store = ShareStore{}

// Shares is the public deck reader's store.
func (d *DB) Shares() ShareStore { return ShareStore{db: d} }

// LookupShare finds a live share by its token hash.
func (s ShareStore) LookupShare(ctx context.Context, tokenHashHex string, now time.Time) (*decks.ShareRow, error) {
	var out *decks.ShareRow
	err := s.db.service(ctx, "", func(q *store.Queries) error {
		r, err := q.LookupDeckShareByHash(ctx, tokenHashHex)
		if noRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if r.RevokedAt.Valid || (r.ExpiresAt.Valid && !r.ExpiresAt.Time.After(now)) {
			return nil
		}
		row := &decks.ShareRow{ID: r.ID, UserID: r.UserID, DeckID: r.DeckID}
		if r.LastViewedAt.Valid {
			at := r.LastViewedAt.Time
			row.LastViewedAt = &at
		}
		out = row
		return nil
	})
	return out, err
}

// GetDeck is the owner's deck, or nil.
func (s ShareStore) GetDeck(ctx context.Context, ownerID, deckID string) (*decks.DeckRow, error) {
	var out *decks.DeckRow
	err := s.db.read(ctx, ownerID, func(q *store.Queries) error {
		r, err := q.ShareDeck(ctx, store.ShareDeckParams{DeckID: deckID, UserID: ownerID})
		if noRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		out = &decks.DeckRow{ID: r.ID, Name: r.Name, Query: rawOrNil(r.Query), Layout: rawOrNil(r.Layout)}
		return nil
	})
	return out, err
}

// HandPickedLinks is a hand-picked deck's shown links, in order.
func (s ShareStore) HandPickedLinks(ctx context.Context, ownerID, deckID string, limit int) ([]decks.PublicLink, error) {
	var out []decks.PublicLink
	err := s.db.read(ctx, ownerID, func(q *store.Queries) error {
		rows, err := q.ShareHandPickedLinks(ctx, store.ShareHandPickedLinksParams{UserID: ownerID, DeckID: deckID, RowLimit: int32(limit)})
		for _, r := range rows {
			out = append(out, decks.PublicLink{URL: r.Url, Title: r.Title, FaviconURL: r.FaviconUrl})
		}
		return err
	})
	return out, err
}

// AllDecks is every deck of the owner's, by id.
func (s ShareStore) AllDecks(ctx context.Context, ownerID string) ([]decks.DeckRow, error) {
	var out []decks.DeckRow
	err := s.db.read(ctx, ownerID, func(q *store.Queries) error {
		rows, err := q.ShareAllDecks(ctx, ownerID)
		for _, r := range rows {
			out = append(out, decks.DeckRow{ID: r.ID, Name: r.Name, Query: rawOrNil(r.Query), Layout: rawOrNil(r.Layout)})
		}
		return err
	})
	return out, err
}

// DeckLinkRows is one deck's rows, or all of the owner's when deckID is nil.
func (s ShareStore) DeckLinkRows(ctx context.Context, ownerID string, deckID *string) ([]decks.DeckLinkRow, error) {
	var out []decks.DeckLinkRow
	err := s.db.read(ctx, ownerID, func(q *store.Queries) error {
		rows, err := q.ShareDeckLinkRows(ctx, store.ShareDeckLinkRowsParams{UserID: ownerID, DeckID: deckID})
		for _, r := range rows {
			out = append(out, decks.DeckLinkRow{
				DeckID: r.DeckID, LinkID: r.LinkID, Position: int(r.Position),
				CreatedAt: stampText(r.CreatedAt.Valid, r.CreatedAt.Time), Hidden: r.Hidden,
			})
		}
		return err
	})
	return out, err
}

// LibraryLinks is every link of the owner's, by id, with only the columns a
// rule asked for (the rest are left empty, as the Worker never read them).
func (s ShareStore) LibraryLinks(ctx context.Context, ownerID string, want decks.LibraryColumns) ([]decks.LibraryLink, error) {
	var out []decks.LibraryLink
	err := s.db.read(ctx, ownerID, func(q *store.Queries) error {
		rows, err := q.ShareLibraryLinks(ctx, ownerID)
		if err != nil {
			return err
		}
		index := make(map[string]int, len(rows))
		for _, r := range rows {
			link := decks.LibraryLink{
				ID: r.ID, URL: r.Url, Title: r.Title, Description: r.Description, FaviconURL: r.FaviconUrl,
				Source: r.Source, CreatedAt: stampText(r.CreatedAt.Valid, r.CreatedAt.Time),
			}
			if want.Content {
				link.Excerpt = r.Excerpt
			}
			if want.Content || want.Meta {
				link.ContentMeta = rawOrNil(r.ContentMeta)
			}
			if want.Tags {
				link.TagID = r.TagID
				link.LinkTags = []string{}
			}
			if want.Spaces {
				link.Spaces = []decks.ProfileLink{}
			}
			index[r.ID] = len(out)
			out = append(out, link)
		}
		if want.Spaces {
			spaces, err := q.ShareLibrarySpaces(ctx, ownerID)
			if err != nil {
				return err
			}
			for _, m := range spaces {
				if i, ok := index[m.LinkID]; ok {
					pl := decks.ProfileLink{ProfileID: m.ProfileID, IsSuperFavorite: m.IsSuperFavorite}
					if m.PinPosition != nil {
						p := int(*m.PinPosition)
						pl.PinPosition = &p
					}
					out[i].Spaces = append(out[i].Spaces, pl)
				}
			}
		}
		if want.Tags {
			tags, err := q.ShareLibraryTags(ctx, ownerID)
			if err != nil {
				return err
			}
			for _, t := range tags {
				if i, ok := index[t.LinkID]; ok {
					out[i].LinkTags = append(out[i].LinkTags, t.TagID)
				}
			}
		}
		return nil
	})
	return out, err
}

// TouchShare sets last_viewed_at on the owner's share.
func (s ShareStore) TouchShare(ctx context.Context, ownerID, shareID string, at time.Time) error {
	return s.db.write(ctx, ownerID, func(q *store.Queries) error {
		return q.TouchDeckShare(ctx, store.TouchDeckShareParams{At: timePtr(&at), ID: shareID, UserID: ownerID})
	})
}

// stampText is a timestamp in PostgREST's text form, which the rule code
// compares as text exactly as the Worker did.
func stampText(valid bool, t time.Time) string {
	if !valid {
		return ""
	}
	return decks.FormatTimestamp(t)
}
