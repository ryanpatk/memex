// Package agent is the Go port of @memex/core/agent (packages/core/src/agent):
// what memex's MCP tools read and write, independent of where the data
// lives. The read service (search, get_item, get_journal, list_spaces,
// space_overview, get_images, timeline_stats) runs over a ReadStore and the
// write service (add_jot, save_link, create_note, create_task,
// append_to_note, propose_change) over a WriteStore and a Capturer, all
// already scoped to one user. Results are jscompat.Object values so they
// serialise to exactly the bytes the TypeScript services produce.
package agent

import (
	"context"
	"encoding/json"
)

// Item types an agent can read. A jot is a `self_messages` row.
const (
	TypeLink = "link"
	TypeNote = "note"
	TypeTask = "task"
	TypeJot  = "jot"
)

// ItemTypes is AGENT_ITEM_TYPES, in scan-rank order.
var ItemTypes = []string{TypeLink, TypeNote, TypeTask, TypeJot}

// IsItemType is isAgentItemType.
func IsItemType(v any) bool {
	s, ok := v.(string)
	return ok && (s == TypeLink || s == TypeNote || s == TypeTask || s == TypeJot)
}

// Sources is AGENT_SOURCES.
var Sources = []string{"x", "pinterest", "youtube", "web"}

// Scan directions.
const (
	Asc  = "asc"
	Desc = "desc"
)

// PageKey is a position in the merged scan order: (created_at, type, id).
type PageKey struct {
	// At is a canonical timestamp (CanonicalTimestamp): microseconds, UTC, Z.
	At   string `json:"at"`
	Type string `json:"type"`
	ID   string `json:"id"`
}

// Record is one stored item, full text, as a store hands it to the service
// (AgentRecord). Timestamps must be canonical (CanonicalTimestamp). Pointer
// fields are nullable; Lists nil means null.
type Record struct {
	Type      string `json:"type"`
	ID        string `json:"id"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
	// Link title, note title, task title; nil for jots and untitled items.
	Title *string `json:"title"`
	// Link description, note body (markdown), task detail, jot body.
	Text *string `json:"text"`
	URL  *string `json:"url,omitempty"`
	// Raw links.source: a platform, a pre-2026-11-01 tag, or nil (saved in the app).
	Source          *string         `json:"source,omitempty"`
	SourceID        *string         `json:"source_id,omitempty"`
	Lists           []string        `json:"lists,omitempty"`
	CapturedBy      *string         `json:"captured_by,omitempty"`
	CapturedClient  *string         `json:"captured_client,omitempty"`
	PreviewImageURL *string         `json:"preview_image_url,omitempty"`
	FaviconURL      *string         `json:"favicon_url,omitempty"`
	Excerpt         *string         `json:"excerpt,omitempty"`
	ContentMeta     json.RawMessage `json:"content_meta,omitempty"`
	IsDone          *bool           `json:"is_done,omitempty"`
	DueDate         *string         `json:"due_date,omitempty"`
	SpaceIDs        []string        `json:"space_ids"`
	TagNames        []string        `json:"tag_names"`
}

// Counts is items by type.
type Counts struct {
	Link int `json:"link"`
	Note int `json:"note"`
	Task int `json:"task"`
	Jot  int `json:"jot"`
}

func (c *Counts) add(t string, n int) {
	switch t {
	case TypeLink:
		c.Link += n
	case TypeNote:
		c.Note += n
	case TypeTask:
		c.Task += n
	case TypeJot:
		c.Jot += n
	}
}

func (c Counts) total() int { return c.Link + c.Note + c.Task + c.Jot }

// SpaceRecord is a space with the items filed in it, by type (AgentSpaceRecord).
type SpaceRecord struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	CreatedAt string `json:"created_at"`
	Counts    Counts `json:"counts"`
}

// ItemQuery is one page request to a store for one type. A store must apply
// Terms (every term in some text field, case-insensitive: title, text, and
// for links url and excerpt), SpaceID, the [From, To) created_at range and
// the keyset exactly, ordered by (created_at, id) in Direction. Source is a
// hint it may use to narrow links; the service re-checks it.
type ItemQuery struct {
	Type      string   `json:"type"`
	Terms     []string `json:"terms"`
	SpaceID   *string  `json:"spaceId"`
	Source    *string  `json:"source"`
	From      *string  `json:"from"`
	To        *string  `json:"to"`
	After     *PageKey `json:"after"`
	Direction string   `json:"direction"`
	Limit     int      `json:"limit"`
}

// ActivityRecord is just enough of an item to count it (timeline_stats).
type ActivityRecord struct {
	CreatedAt string   `json:"created_at"`
	URL       *string  `json:"url,omitempty"`
	Source    *string  `json:"source,omitempty"`
	SpaceIDs  []string `json:"space_ids"`
}

// ActivityQuery asks a store for up to Limit items of Type created in
// [From, To), optionally in a space.
type ActivityQuery struct {
	Type    string  `json:"type"`
	From    string  `json:"from"`
	To      string  `json:"to"`
	SpaceID *string `json:"spaceId"`
	Limit   int     `json:"limit"`
}

// ReadStore is the storage port for agent reads, already scoped to one user
// (AgentReadStore).
type ReadStore interface {
	ListItems(ctx context.Context, q ItemQuery) ([]Record, error)
	// GetItem returns nil, nil when the user has no such item.
	GetItem(ctx context.Context, itemType, id string) (*Record, error)
	ListSpaces(ctx context.Context) ([]SpaceRecord, error)
	Activity(ctx context.Context, q ActivityQuery) ([]ActivityRecord, error)
}

// InputError is bad arguments from the agent; the message is safe to show it
// (AgentInputError).
type InputError struct{ Message string }

func (e *InputError) Error() string { return e.Message }

// NotFoundError means the id doesn't exist for this user, or isn't theirs:
// the same answer on purpose (AgentNotFoundError).
type NotFoundError struct{ Message string }

func (e *NotFoundError) Error() string { return e.Message }

func inputErr(msg string) error    { return &InputError{msg} }
func notFoundErr(msg string) error { return &NotFoundError{msg} }
