package httpapi

// The /v1 writes for decks, space membership, tokens and proposals.

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/ryanpatk/memex/backend/internal/store"
)

// ── decks ──────────────────────────────────────────────────────────────────

// POST /v1/decks: decks.create. kind follows the rule (deckKindFor); a
// given created_at is also its updated_at; a retried id returns the deck
// already made.
func (s *Server) createDeck(r *http.Request, userID string) (txWork, error) {
	var body struct {
		ID        *string         `json:"id"`
		Name      *string         `json:"name"`
		SpaceID   *string         `json:"space_id"`
		Position  *int32          `json:"position"`
		Layout    json.RawMessage `json:"layout"`
		Query     json.RawMessage `json:"query"`
		Color     *string         `json:"color"`
		CreatedAt *string         `json:"created_at"`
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
	space, err := optUUID(body.SpaceID, "space_id")
	if err != nil {
		return nil, err
	}
	layout := nilIfNull(body.Layout)
	if layout == nil {
		layout = json.RawMessage(`{}`)
	}
	query := nilIfNull(body.Query)
	p := store.InsertDeckParams{
		ID: id, UserID: userID, Name: *body.Name, SpaceID: space, Position: body.Position,
		Layout: layout, Query: query, Kind: deckKindFor(query), Color: body.Color, CreatedAt: body.CreatedAt,
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertDeck(ctx, p)
		out, isNew, err := replay(store.GetDeckRowRow(row), err, func() (store.GetDeckRowRow, error) {
			return q.GetDeckRow(ctx, store.GetDeckRowParams{UserID: userID, ID: *id})
		})
		if err != nil {
			return 0, nil, err
		}
		return created(out, isNew)
	}, nil
}

// PATCH /v1/decks/{id}: decks.update; sending query also sets kind from it.
func (s *Server) updateDeck(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "deck")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "name", "space_id", "layout", "query", "kind", "color", "position", "last_opened_at")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	p := store.UpdateDeckParams{UserID: userID, ID: id}
	p.SetName, p.Name = f.str(b, "name")
	p.SetSpaceID, p.SpaceID = f.uuid(b, "space_id")
	p.SetLayout, p.Layout = jsonField(b, "layout")
	p.SetQuery, p.Query = jsonField(b, "query")
	p.SetKind, p.Kind = f.str(b, "kind")
	p.SetColor, p.Color = f.str(b, "color")
	p.SetPosition, p.Position = f.int(b, "position")
	p.SetLastOpenedAt, p.LastOpenedAt = f.str(b, "last_opened_at")
	if f.err != nil {
		return nil, f.err
	}
	if p.SetName && p.Name == nil {
		return nil, badRequest("name can't be null")
	}
	if p.SetLayout && p.Layout == nil {
		return nil, badRequest("layout can't be null")
	}
	if p.SetQuery {
		kind := deckKindFor(p.Query)
		p.SetKind, p.Kind = true, &kind
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(b) == 0 {
			row, err := q.GetDeckRow(ctx, store.GetDeckRowParams{UserID: userID, ID: id})
			return http.StatusOK, row, err
		}
		row, err := q.UpdateDeck(ctx, p)
		return http.StatusOK, row, err
	}, nil
}

// DELETE /v1/decks/{id}
func (s *Server) deleteDeck(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "deck")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if _, err := q.DeleteDeck(ctx, store.DeleteDeckParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ownedDeck is a 404 unless the deck is the caller's.
func ownedDeck(ctx context.Context, q *store.Queries, userID, id string) error {
	_, err := q.GetDeckRow(ctx, store.GetDeckRowParams{UserID: userID, ID: id})
	return err
}

// POST /v1/decks/{id}/links {"rows": [{"id"?, "link_id", "position", "hidden"?}]}:
// deckLinks.add. A link already in the deck is left as it is. A link that
// isn't the caller's is refused by the same-owner trigger (403).
func (s *Server) addDeckLinks(r *http.Request, userID string) (txWork, error) {
	deck, err := pathID(r, "deck")
	if err != nil {
		return nil, err
	}
	var body struct {
		Rows []struct {
			ID       *string `json:"id"`
			LinkID   string  `json:"link_id"`
			Position *int32  `json:"position"`
			Hidden   *bool   `json:"hidden"`
		} `json:"rows"`
	}
	if err := decodeStrict(r, maxBatchBody, &body); err != nil {
		return nil, err
	}
	p := store.AddDeckLinksParams{UserID: userID, DeckID: deck}
	for _, row := range body.Rows {
		link, err := optUUID(&row.LinkID, "link_id")
		if err != nil {
			return nil, err
		}
		if row.Position == nil {
			return nil, badRequest("each row needs a position")
		}
		id := ""
		if row.ID != nil {
			v, err := optUUID(row.ID, "id")
			if err != nil {
				return nil, err
			}
			id = *v
		}
		p.Ids = append(p.Ids, id)
		p.LinkIds = append(p.LinkIds, *link)
		p.Positions = append(p.Positions, *row.Position)
		p.Hiddens = append(p.Hiddens, row.Hidden != nil && *row.Hidden)
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if len(p.LinkIds) == 0 {
			return noContent()
		}
		if err := ownedDeck(ctx, q, userID, deck); err != nil {
			return 0, nil, err
		}
		if err := q.AddDeckLinks(ctx, p); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// DELETE /v1/decks/{id}/links/{linkId}: deckLinks.remove.
func (s *Server) removeDeckLink(r *http.Request, userID string) (txWork, error) {
	deck, err := pathID(r, "deck")
	if err != nil {
		return nil, err
	}
	link, err := pathUUID(r, "linkId", "link")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if err := q.RemoveDeckLink(ctx, store.RemoveDeckLinkParams{UserID: userID, DeckID: deck, LinkID: link}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// PATCH /v1/decks/{id}/links {"moves": [{"link_id", "position", "hidden"?}]}:
// deckLinks.reorder, in one transaction.
func (s *Server) reorderDeckLinks(r *http.Request, userID string) (txWork, error) {
	deck, err := pathID(r, "deck")
	if err != nil {
		return nil, err
	}
	var body struct {
		Moves []struct {
			LinkID   string `json:"link_id"`
			Position *int32 `json:"position"`
			Hidden   *bool  `json:"hidden"`
		} `json:"moves"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	moves := make([]store.MoveDeckLinkParams, 0, len(body.Moves))
	for _, m := range body.Moves {
		link, err := optUUID(&m.LinkID, "link_id")
		if err != nil {
			return nil, err
		}
		if m.Position == nil {
			return nil, badRequest("each move needs a position")
		}
		mv := store.MoveDeckLinkParams{UserID: userID, DeckID: deck, LinkID: *link, Position: *m.Position}
		if m.Hidden != nil {
			mv.SetHidden, mv.Hidden = true, *m.Hidden
		}
		moves = append(moves, mv)
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		for _, mv := range moves {
			if err := q.MoveDeckLink(ctx, mv); err != nil {
				return 0, nil, err
			}
		}
		return noContent()
	}, nil
}

// POST /v1/deck-shares/{id}/revoke: deckShares.revoke (once; a revoked
// share keeps its first revoked_at).
func (s *Server) revokeDeckShare(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "share")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if err := q.RevokeDeckShare(ctx, store.RevokeDeckShareParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ── space membership (spaces are retired from the interface; data kept) ────

func dedupe(ids []string) []string {
	seen := map[string]bool{}
	out := ids[:0:0]
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

// membership reads {"<key>": [ids]} for POST /v1/spaces/{id}/<kind>.
func membership(r *http.Request, key string) (string, []string, error) {
	space, err := pathID(r, "space")
	if err != nil {
		return "", nil, err
	}
	var body map[string][]string
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return "", nil, err
	}
	for k := range body {
		if k != key {
			return "", nil, badRequest("invalid body: unknown field " + k)
		}
	}
	ids, ok := body[key]
	if !ok {
		return "", nil, badRequest(key + " is required")
	}
	ids, err = uuids(ids, key)
	if err != nil {
		return "", nil, err
	}
	return space, dedupe(ids), nil
}

// addToSpace checks the space and every item are the caller's, then adds
// the items not in the space yet, after its last.
func addToSpace(key, what string,
	count func(ctx context.Context, q *store.Queries, userID string, ids []string) (int32, error),
	add func(ctx context.Context, q *store.Queries, userID, space string, ids []string) error,
) writeFunc {
	return func(r *http.Request, userID string) (txWork, error) {
		space, ids, err := membership(r, key)
		if err != nil {
			return nil, err
		}
		return func(ctx context.Context, q *store.Queries) (int, any, error) {
			if len(ids) == 0 {
				return noContent()
			}
			found, err := q.SpaceExists(ctx, store.SpaceExistsParams{UserID: userID, ID: space})
			if err != nil {
				return 0, nil, err
			}
			if !found {
				return 0, nil, notFound("no such space")
			}
			n, err := count(ctx, q, userID, ids)
			if err != nil {
				return 0, nil, err
			}
			if int(n) != len(ids) {
				return 0, nil, notFound("no such " + what)
			}
			if err := add(ctx, q, userID, space, ids); err != nil {
				return 0, nil, err
			}
			return noContent()
		}, nil
	}
}

// POST /v1/spaces/{id}/links {"link_ids": [...]}
var addSpaceLinks = addToSpace("link_ids", "link",
	func(ctx context.Context, q *store.Queries, userID string, ids []string) (int32, error) {
		return q.CountOwnedLinks(ctx, store.CountOwnedLinksParams{UserID: userID, Ids: ids})
	},
	func(ctx context.Context, q *store.Queries, userID, space string, ids []string) error {
		return q.AddSpaceLinks(ctx, store.AddSpaceLinksParams{UserID: userID, SpaceID: space, LinkIds: ids})
	})

// POST /v1/spaces/{id}/notes {"note_ids": [...]}
var addSpaceNotes = addToSpace("note_ids", "note",
	func(ctx context.Context, q *store.Queries, userID string, ids []string) (int32, error) {
		return q.CountOwnedNotes(ctx, store.CountOwnedNotesParams{UserID: userID, Ids: ids})
	},
	func(ctx context.Context, q *store.Queries, userID, space string, ids []string) error {
		return q.AddSpaceNotes(ctx, store.AddSpaceNotesParams{UserID: userID, SpaceID: space, NoteIds: ids})
	})

// POST /v1/spaces/{id}/tasks {"task_ids": [...]}
var addSpaceTasks = addToSpace("task_ids", "task",
	func(ctx context.Context, q *store.Queries, userID string, ids []string) (int32, error) {
		return q.CountOwnedTasks(ctx, store.CountOwnedTasksParams{UserID: userID, Ids: ids})
	},
	func(ctx context.Context, q *store.Queries, userID, space string, ids []string) error {
		return q.AddSpaceTasks(ctx, store.AddSpaceTasksParams{UserID: userID, SpaceID: space, TaskIds: ids})
	})

// removeFromSpace is DELETE /v1/spaces/{id}/<kind>/{itemId}.
func removeFromSpace(what string, remove func(ctx context.Context, q *store.Queries, userID, space, item string) error) writeFunc {
	return func(r *http.Request, userID string) (txWork, error) {
		space, err := pathID(r, "space")
		if err != nil {
			return nil, err
		}
		item, err := pathUUID(r, "itemId", what)
		if err != nil {
			return nil, err
		}
		return func(ctx context.Context, q *store.Queries) (int, any, error) {
			if err := remove(ctx, q, userID, space, item); err != nil {
				return 0, nil, err
			}
			return noContent()
		}, nil
	}
}

var (
	removeSpaceLink = removeFromSpace("link", func(ctx context.Context, q *store.Queries, userID, space, item string) error {
		return q.RemoveSpaceLink(ctx, store.RemoveSpaceLinkParams{UserID: userID, SpaceID: space, LinkID: item})
	})
	removeSpaceNote = removeFromSpace("note", func(ctx context.Context, q *store.Queries, userID, space, item string) error {
		return q.RemoveSpaceNote(ctx, store.RemoveSpaceNoteParams{UserID: userID, SpaceID: space, NoteID: item})
	})
	removeSpaceTask = removeFromSpace("task", func(ctx context.Context, q *store.Queries, userID, space, item string) error {
		return q.RemoveSpaceTask(ctx, store.RemoveSpaceTaskParams{UserID: userID, SpaceID: space, TaskID: item})
	})
)

// PATCH /v1/spaces/{id}/links/{itemId}/pin {"is_super_favorite", "pin_position"?}:
// spaceLinks.setSuperFavorite; pin_position left out keeps its value.
func (s *Server) setSpaceLinkPin(r *http.Request, userID string) (txWork, error) {
	space, err := pathID(r, "space")
	if err != nil {
		return nil, err
	}
	link, err := pathUUID(r, "itemId", "link")
	if err != nil {
		return nil, err
	}
	b, err := decodePatch(r, "is_super_favorite", "pin_position")
	if err != nil {
		return nil, err
	}
	var f fieldErr
	_, fav := f.bool(b, "is_super_favorite")
	setPos, pos := f.int(b, "pin_position")
	if f.err != nil {
		return nil, f.err
	}
	if fav == nil {
		return nil, badRequest("is_super_favorite is required")
	}
	p := store.SetSpaceLinkPinParams{UserID: userID, SpaceID: space, LinkID: link, IsSuperFavorite: *fav, SetPinPosition: setPos, PinPosition: pos}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if err := q.SetSpaceLinkPin(ctx, p); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// ── tokens and proposals ───────────────────────────────────────────────────

// POST /v1/api-tokens {"name", "token_hash"}: apiTokens.create. The hash is
// stored and never sent back.
func (s *Server) createApiToken(r *http.Request, userID string) (txWork, error) {
	var body struct {
		Name      *string `json:"name"`
		TokenHash *string `json:"token_hash"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Name == nil || body.TokenHash == nil || *body.TokenHash == "" {
		return nil, badRequest("name and token_hash are required")
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		row, err := q.InsertApiToken(ctx, store.InsertApiTokenParams{UserID: userID, Name: *body.Name, TokenHash: *body.TokenHash})
		if err != nil {
			return 0, nil, err
		}
		return http.StatusCreated, row, nil
	}, nil
}

// DELETE /v1/api-tokens/{id}
func (s *Server) deleteApiToken(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "token")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if err := q.DeleteApiToken(ctx, store.DeleteApiTokenParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// POST /v1/agent-tokens/{id}/revoke: agentTokens.revoke.
func (s *Server) revokeAgentToken(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "token")
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		if err := q.RevokeAgentToken(ctx, store.RevokeAgentTokenParams{UserID: userID, ID: id}); err != nil {
			return 0, nil, err
		}
		return noContent()
	}, nil
}

// POST /v1/agent-tokens/revoke-all → {"count": n}: agentTokens.revokeAll.
func (s *Server) revokeAllAgentTokens(r *http.Request, userID string) (txWork, error) {
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		n, err := q.RevokeAllAgentTokens(ctx, userID)
		if err != nil {
			return 0, nil, err
		}
		return http.StatusOK, map[string]int64{"count": n}, nil
	}, nil
}

var errAlreadyDecided = &apiError{http.StatusConflict, "already_decided", "This proposal was already decided"}

// POST /v1/inbox-proposals/{id}/decide {"status": "applied" | "rejected"}:
// agentTokens.decide. Only a pending proposal; otherwise 409.
func (s *Server) decideProposal(r *http.Request, userID string) (txWork, error) {
	id, err := pathID(r, "proposal")
	if err != nil {
		return nil, err
	}
	var body struct {
		Status string `json:"status"`
	}
	if err := decodeStrict(r, maxBody, &body); err != nil {
		return nil, err
	}
	if body.Status != "applied" && body.Status != "rejected" {
		return nil, badRequest("status must be applied or rejected")
	}
	return func(ctx context.Context, q *store.Queries) (int, any, error) {
		n, err := q.DecideProposal(ctx, store.DecideProposalParams{UserID: userID, ID: id, Status: body.Status})
		if err != nil {
			return 0, nil, err
		}
		if n == 0 {
			return 0, nil, errAlreadyDecided
		}
		return noContent()
	}, nil
}
