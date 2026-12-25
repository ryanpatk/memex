package pgstore

import (
	"context"
	"encoding/json"
	"time"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/mcp"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// ── capture for agents ────────────────────────────────────────────────────

// Capturer is agent.Capturer over a capture.Service: save_link goes through
// the same parse and dedupe as every other capture.
type Capturer struct {
	Service *capture.Service
	Now     func() time.Time
}

var _ agent.Capturer = (*Capturer)(nil)

// CaptureLink parses as the TypeScript saveLink did (captured_by 'agent',
// no other captured_by allowed, the client's name as captured_client) and
// captures with no space, tags or lists. A parse error is a
// *agent.CaptureInputError.
func (c *Capturer) CaptureLink(ctx context.Context, in agent.LinkCapture) (agent.CapturedLink, bool, error) {
	body := map[string]any{"url": in.URL, "title": nil, "note": nil}
	if in.Title != nil {
		body["title"] = *in.Title
	}
	if in.Note != nil {
		body["note"] = *in.Note
	}
	now := time.Now
	if c.Now != nil {
		now = c.Now
	}
	client := in.Client
	input, msg := capture.ParseCaptureInput(body, capture.ParseOptions{
		DefaultCapturedBy: "agent", AllowedCapturedBy: []string{}, DefaultClient: &client, Now: now().UnixMilli(),
	})
	if msg != "" {
		return agent.CapturedLink{}, false, &agent.CaptureInputError{Message: msg}
	}
	input.SpaceID, input.TagIDs, input.Lists = nil, []string{}, []string{}
	res, err := c.Service.Capture(ctx, input)
	if err != nil {
		return agent.CapturedLink{}, false, err
	}
	l := res.Link
	return agent.CapturedLink{ID: l.ID, URL: l.URL, Title: l.Title, CreatedAt: l.CreatedAt.String()}, res.Duplicate, nil
}

// ── tokens and the audit log (auth.ServiceTx) ─────────────────────────────

// APIToken is an api_tokens row found by its hash.
type APIToken struct{ ID, UserID string }

// LookupAPIToken finds an extension / Shortcut token by its SHA-256 (hex):
// nil, nil when there is none. Runs before the user is known (ServiceTx).
func (d *DB) LookupAPIToken(ctx context.Context, sha256Hex string) (*APIToken, error) {
	var out *APIToken
	err := d.service(ctx, "", func(q *store.Queries) error {
		r, err := q.LookupAPITokenByHash(ctx, sha256Hex)
		if noRows(err) {
			return nil
		}
		if err == nil {
			out = &APIToken{ID: r.ID, UserID: r.UserID}
		}
		return err
	})
	return out, err
}

// TouchAPIToken records a token's use (no UPDATE policy covers it: ServiceTx).
func (d *DB) TouchAPIToken(ctx context.Context, tokenID, userID string) error {
	return d.service(ctx, userID, func(q *store.Queries) error {
		return q.TouchAPIToken(ctx, store.TouchAPITokenParams{ID: tokenID, UserID: userID})
	})
}

// MCP is mcp.TokenLookup, mcp.TokenToucher and mcp.AuditWriter.
type MCP struct{ DB *DB }

var (
	_ mcp.TokenLookup  = MCP{}
	_ mcp.TokenToucher = MCP{}
	_ mcp.AuditWriter  = MCP{}
)

func stampPtr(t interface{ String() string }) *string {
	if s := t.String(); s != "" {
		return &s
	}
	return nil
}

// LookupAgentToken finds an agent token by its SHA-256 (hex).
func (m MCP) LookupAgentToken(ctx context.Context, sha256Hex string) (*agent.TokenRow, error) {
	var out *agent.TokenRow
	err := m.DB.service(ctx, "", func(q *store.Queries) error {
		r, err := q.LookupAgentTokenByHash(ctx, sha256Hex)
		if noRows(err) {
			return nil
		}
		if err == nil {
			out = &agent.TokenRow{
				ID: r.ID, UserID: r.UserID, ClientName: r.ClientName, Scope: r.Scope,
				ExpiresAt: stampPtr(r.ExpiresAt), RevokedAt: stampPtr(r.RevokedAt), LastUsedAt: stampPtr(r.LastUsedAt),
			}
		}
		return err
	})
	return out, err
}

func (m MCP) TouchAgentToken(ctx context.Context, tokenID, userID string, at time.Time) error {
	return m.DB.service(ctx, userID, func(q *store.Queries) error {
		return q.TouchAgentToken(ctx, store.TouchAgentTokenParams{At: pgjson.At(at), ID: tokenID, UserID: userID})
	})
}

func int32Ptr[T int | int64](v *T) *int32 {
	if v == nil {
		return nil
	}
	n := int32(*v)
	return &n
}

// WriteAudit writes the rows of one request in one transaction.
func (m MCP) WriteAudit(ctx context.Context, userID string, rows []mcp.AuditRow) error {
	if len(rows) == 0 {
		return nil
	}
	return m.DB.service(ctx, userID, func(q *store.Queries) error {
		for _, r := range rows {
			args := json.RawMessage("{}")
			if len(r.ArgsSummary) > 0 {
				b, err := json.Marshal(r.ArgsSummary)
				if err != nil {
					return err
				}
				args = b
			}
			if err := q.InsertAuditRow(ctx, store.InsertAuditRowParams{
				UserID: userID, TokenID: emptyNil(strp(r.TokenID)), ClientName: emptyNil(strp(r.ClientName)),
				Method: r.Method, Tool: r.Tool, ArgsSummary: args, Status: r.Status, Error: r.Error,
				ResultCount: int32Ptr(r.ResultCount), DurationMs: int32Ptr(r.DurationMS), ResultRef: r.ResultRef,
			}); err != nil {
				return err
			}
		}
		return nil
	})
}
