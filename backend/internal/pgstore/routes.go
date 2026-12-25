package pgstore

import (
	"context"
	"encoding/json"
	"time"

	"github.com/ryanpatk/memex/backend/internal/pgjson"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// The small memex-api routes (api/src/index.ts, share.ts, agentTokens.ts,
// deckShares.ts), all through auth.UserTx except the audit row that notes
// an agent token's creation.

// IDName is one row of GET /api/spaces or /api/tags.
type IDName struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// ListSpaces is GET /api/spaces: the user's spaces by name.
func (d *DB) ListSpaces(ctx context.Context, userID string) ([]IDName, error) {
	out := []IDName{}
	err := d.read(ctx, userID, func(q *store.Queries) error {
		rows, err := q.APIListSpaces(ctx, userID)
		for _, r := range rows {
			out = append(out, IDName{ID: r.ID, Name: r.Name})
		}
		return err
	})
	return out, err
}

// ListTags is GET /api/tags: the user's tags by name.
func (d *DB) ListTags(ctx context.Context, userID string) ([]IDName, error) {
	out := []IDName{}
	err := d.read(ctx, userID, func(q *store.Queries) error {
		rows, err := q.APIListTags(ctx, userID)
		for _, r := range rows {
			out = append(out, IDName{ID: r.ID, Name: r.Name})
		}
		return err
	})
	return out, err
}

// InsertSharedJot writes text shared from the iOS Shortcut as a Home jot.
func (d *DB) InsertSharedJot(ctx context.Context, userID, body, client string) (string, error) {
	var id string
	err := d.write(ctx, userID, func(q *store.Queries) error {
		r, err := q.InsertCapturedJot(ctx, store.InsertCapturedJotParams{
			UserID: userID, Body: body, CapturedBy: strp("share"), CapturedClient: strp(client),
		})
		id = r.ID
		return err
	})
	return id, err
}

// CountLiveAgentTokens counts the user's live agent tokens, up to limit.
func (d *DB) CountLiveAgentTokens(ctx context.Context, userID string, now time.Time, limit int) (int, error) {
	var n int32
	err := d.read(ctx, userID, func(q *store.Queries) error {
		var err error
		n, err = q.CountLiveAgentTokens(ctx, store.CountLiveAgentTokensParams{UserID: userID, Now: pgjson.At(now), RowLimit: int32(limit)})
		return err
	})
	return int(n), err
}

// AgentToken is a new agent_tokens row as POST /agent-tokens returns it.
type AgentToken struct {
	ID         string      `json:"id"`
	ClientName string      `json:"client_name"`
	Scope      string      `json:"scope"`
	CreatedAt  pgjson.Time `json:"created_at"`
	ExpiresAt  pgjson.Time `json:"expires_at"`
	RevokedAt  *string     `json:"revoked_at"`
	LastUsedAt *string     `json:"last_used_at"`
}

// InsertAgentToken stores a new agent token's hash (the INSERT policy
// allows a user their own live token: auth.UserTx).
func (d *DB) InsertAgentToken(ctx context.Context, userID, name, scope, hash string, expiresAt *time.Time) (AgentToken, error) {
	var out AgentToken
	err := d.write(ctx, userID, func(q *store.Queries) error {
		r, err := q.InsertAgentToken(ctx, store.InsertAgentTokenParams{
			UserID: userID, ClientName: name, Scope: scope, TokenHash: hash, ExpiresAt: timePtr(expiresAt),
		})
		out = AgentToken{ID: r.ID, ClientName: r.ClientName, Scope: r.Scope, CreatedAt: r.CreatedAt, ExpiresAt: r.ExpiresAt}
		return err
	})
	return out, err
}

// AuditAgentTokenCreate notes a token's creation in mcp_audit_log (no
// secrets: ids, scope and expiry only). auth.ServiceTx.
func (d *DB) AuditAgentTokenCreate(ctx context.Context, userID string, t AgentToken, args json.RawMessage) error {
	return d.service(ctx, userID, func(q *store.Queries) error {
		return q.InsertAuditRow(ctx, store.InsertAuditRowParams{
			UserID: userID, TokenID: strp(t.ID), ClientName: strp(t.ClientName), Method: "agent_tokens/create",
			ArgsSummary: args, Status: "ok",
		})
	})
}

// DeckExists reports whether the deck is the user's.
func (d *DB) DeckExists(ctx context.Context, userID, deckID string) (bool, error) {
	var n int32
	err := d.read(ctx, userID, func(q *store.Queries) error {
		var err error
		n, err = q.APIDeckExists(ctx, store.APIDeckExistsParams{ID: deckID, UserID: userID})
		return err
	})
	return n > 0, err
}

// LiveDeckShareDecks lists the deck of every live share the user has, up to limit.
func (d *DB) LiveDeckShareDecks(ctx context.Context, userID string, now time.Time, limit int) ([]string, error) {
	var out []string
	err := d.read(ctx, userID, func(q *store.Queries) error {
		var err error
		out, err = q.LiveDeckShareDecks(ctx, store.LiveDeckShareDecksParams{UserID: userID, Now: pgjson.At(now), RowLimit: int32(limit)})
		return err
	})
	return out, err
}

// DeckShare is a new deck_shares row as POST /deck-shares returns it.
type DeckShare struct {
	ID           string      `json:"id"`
	DeckID       string      `json:"deck_id"`
	Label        *string     `json:"label"`
	CreatedAt    pgjson.Time `json:"created_at"`
	ExpiresAt    pgjson.Time `json:"expires_at"`
	RevokedAt    *string     `json:"revoked_at"`
	LastViewedAt *string     `json:"last_viewed_at"`
}

// InsertDeckShare stores a share link's hash (the INSERT policy and a
// trigger check the deck is the user's: auth.UserTx).
func (d *DB) InsertDeckShare(ctx context.Context, userID, deckID, hash string, label *string, expiresAt *time.Time) (DeckShare, error) {
	var out DeckShare
	err := d.write(ctx, userID, func(q *store.Queries) error {
		r, err := q.InsertDeckShare(ctx, store.InsertDeckShareParams{
			UserID: userID, DeckID: deckID, TokenHash: hash, Label: label, ExpiresAt: timePtr(expiresAt),
		})
		out = DeckShare{ID: r.ID, DeckID: r.DeckID, Label: r.Label, CreatedAt: r.CreatedAt, ExpiresAt: r.ExpiresAt}
		return err
	})
	return out, err
}
