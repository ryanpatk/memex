package pgstore

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// maxRows is MAX_ROWS: Supabase's response cap, which memex-api's reads
// were written against; kept so a page holds what it held.
const maxRows = 1000

// AgentStore is agent.ReadStore and agent.WriteStore for one user (ports of
// api/src/mcp/store.ts and writeStore.ts). Reads and the user's own writes
// run in auth.UserTx; proposals, write keys run in auth.ServiceTx (no policy
// lets a user insert them), still naming the user in every query.
type AgentStore struct {
	db     *DB
	userID string
}

var (
	_ agent.ReadStore  = (*AgentStore)(nil)
	_ agent.WriteStore = (*AgentStore)(nil)
)

// Agent returns the MCP tools' store for one user.
func (d *DB) Agent(userID string) *AgentStore { return &AgentStore{db: d, userID: userID} }

// ── reads ─────────────────────────────────────────────────────────────────

func canonical(t pgjson.Time) string {
	if !t.Valid {
		return ""
	}
	return agent.CanonicalTime(t.Time)
}

func updatedOr(updated, created pgjson.Time) string {
	if updated.Valid {
		return canonical(updated)
	}
	return canonical(created)
}

func dateString(d pgtype.Date) *string {
	if !d.Valid {
		return nil
	}
	return strp(d.Time.Format("2006-01-02"))
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func jotSpaces(profileID *string) []string {
	if profileID == nil {
		return []string{}
	}
	return []string{*profileID}
}

func rawOrNil(r json.RawMessage) json.RawMessage {
	if len(r) == 0 || string(r) == "null" {
		return nil
	}
	return r
}

// listParams is what every type's list query shares.
type listParams struct {
	itemID, spaceID       *string
	from, to              pgjson.Time
	afterOp, tieID, tieOp *string
	afterAt               pgjson.Time
	terms                 []string
	dir                   string
	limit                 int32
}

func stampArg(name string, v *string) (pgjson.Time, error) {
	if v == nil || *v == "" {
		return pgjson.Time{}, nil
	}
	t, ok := parseStamp(*v)
	if !ok {
		return t, fmt.Errorf("pgstore: %s is not a timestamp", name)
	}
	return t, nil
}

func (s *AgentStore) params(q agent.ItemQuery) (listParams, error) {
	p := listParams{spaceID: q.SpaceID, terms: nonNil(q.Terms), dir: agent.Desc, limit: int32(min(q.Limit, maxRows))}
	if q.Direction == agent.Asc {
		p.dir = agent.Asc
	}
	var err error
	if p.from, err = stampArg("from", q.From); err != nil {
		return p, err
	}
	if p.to, err = stampArg("to", q.To); err != nil {
		return p, err
	}
	if q.After != nil {
		b := agent.KeysetBound(q.Type, *q.After, q.Direction)
		at, ok := parseStamp(b.At)
		if !ok {
			return p, fmt.Errorf("pgstore: cursor time is not a timestamp")
		}
		p.afterOp, p.afterAt, p.tieOp = strp(b.Op), at, strp(b.TieOp)
		if b.TieID != "" {
			p.tieID = strp(b.TieID)
		}
	}
	return p, nil
}

// sourceHosts is sourceHint's narrowing for links from one platform
// (over-matches; the service re-checks). 'web' has no cheap positive filter.
var sourceHosts = map[string][]string{
	"x":         {"x.com", "twitter.com"},
	"pinterest": {"pinterest.", "pin.it"},
	"youtube":   {"youtube.com", "youtu.be"},
}

func (s *AgentStore) list(ctx context.Context, q *store.Queries, itemType string, p listParams, source *string) ([]agent.Record, error) {
	var out []agent.Record
	switch itemType {
	case agent.TypeLink:
		arg := store.AgentListLinksParams{
			UserID: s.userID, ItemID: p.itemID, SpaceID: p.spaceID, FromAt: p.from, ToAt: p.to,
			AfterOp: p.afterOp, AfterAt: p.afterAt, TieID: p.tieID, TieOp: p.tieOp, Terms: p.terms,
			HostPatterns: []string{}, Dir: p.dir, RowLimit: p.limit,
		}
		if source != nil {
			if hosts, ok := sourceHosts[*source]; ok {
				arg.SourceHint = source
				for _, h := range hosts {
					arg.HostPatterns = append(arg.HostPatterns, "%"+h+"%")
				}
			}
		}
		rows, err := q.AgentListLinks(ctx, arg)
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			url := r.Url
			out = append(out, agent.Record{
				Type: agent.TypeLink, ID: r.ID, CreatedAt: canonical(r.CreatedAt), UpdatedAt: updatedOr(r.UpdatedAt, r.CreatedAt),
				Title: r.Title, Text: r.Description, URL: &url, Source: r.Source, SourceID: r.SourceID,
				Lists: nonNil(r.Lists), CapturedBy: r.CapturedBy, CapturedClient: r.CapturedClient,
				PreviewImageURL: r.PreviewImageUrl, FaviconURL: r.FaviconUrl, Excerpt: r.Excerpt,
				ContentMeta: rawOrNil(r.ContentMeta), SpaceIDs: nonNil(r.SpaceIds), TagNames: nonNil(r.TagNames),
			})
		}
	case agent.TypeNote:
		rows, err := q.AgentListNotes(ctx, store.AgentListNotesParams{
			UserID: s.userID, ItemID: p.itemID, SpaceID: p.spaceID, FromAt: p.from, ToAt: p.to,
			AfterOp: p.afterOp, AfterAt: p.afterAt, TieID: p.tieID, TieOp: p.tieOp, Terms: p.terms,
			Dir: p.dir, RowLimit: p.limit,
		})
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			body := r.Body
			out = append(out, agent.Record{
				Type: agent.TypeNote, ID: r.ID, CreatedAt: canonical(r.CreatedAt), UpdatedAt: updatedOr(r.UpdatedAt, r.CreatedAt),
				Title: r.Title, Text: &body, CapturedBy: r.CapturedBy, CapturedClient: r.CapturedClient,
				SpaceIDs: nonNil(r.SpaceIds), TagNames: nonNil(r.TagNames),
			})
		}
	case agent.TypeTask:
		rows, err := q.AgentListTasks(ctx, store.AgentListTasksParams{
			UserID: s.userID, ItemID: p.itemID, SpaceID: p.spaceID, FromAt: p.from, ToAt: p.to,
			AfterOp: p.afterOp, AfterAt: p.afterAt, TieID: p.tieID, TieOp: p.tieOp, Terms: p.terms,
			Dir: p.dir, RowLimit: p.limit,
		})
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			title, done := r.Title, r.IsDone
			out = append(out, agent.Record{
				Type: agent.TypeTask, ID: r.ID, CreatedAt: canonical(r.CreatedAt), UpdatedAt: updatedOr(r.UpdatedAt, r.CreatedAt),
				Title: &title, Text: r.Detail, IsDone: &done, DueDate: dateString(r.DueDate),
				CapturedBy: r.CapturedBy, CapturedClient: r.CapturedClient,
				SpaceIDs: nonNil(r.SpaceIds), TagNames: nonNil(r.TagNames),
			})
		}
	case agent.TypeJot:
		rows, err := q.AgentListJots(ctx, store.AgentListJotsParams{
			UserID: s.userID, ItemID: p.itemID, SpaceID: p.spaceID, FromAt: p.from, ToAt: p.to,
			AfterOp: p.afterOp, AfterAt: p.afterAt, TieID: p.tieID, TieOp: p.tieOp, Terms: p.terms,
			Dir: p.dir, RowLimit: p.limit,
		})
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			body := r.Body
			out = append(out, agent.Record{
				Type: agent.TypeJot, ID: r.ID, CreatedAt: canonical(r.CreatedAt), UpdatedAt: updatedOr(r.UpdatedAt, r.CreatedAt),
				Text: &body, CapturedBy: r.CapturedBy, CapturedClient: r.CapturedClient,
				SpaceIDs: jotSpaces(r.ProfileID), TagNames: []string{},
			})
		}
	default:
		return nil, fmt.Errorf("pgstore: unknown item type %q", itemType)
	}
	if out == nil {
		out = []agent.Record{}
	}
	return out, nil
}

func (s *AgentStore) ListItems(ctx context.Context, iq agent.ItemQuery) ([]agent.Record, error) {
	if iq.SpaceID != nil && !auth.IsUUID(*iq.SpaceID) {
		return []agent.Record{}, nil
	}
	p, err := s.params(iq)
	if err != nil {
		return nil, err
	}
	var source *string
	if iq.Type == agent.TypeLink {
		source = iq.Source
	}
	var out []agent.Record
	err = s.db.read(ctx, s.userID, func(q *store.Queries) error {
		out, err = s.list(ctx, q, iq.Type, p, source)
		return err
	})
	return out, err
}

func (s *AgentStore) GetItem(ctx context.Context, itemType, id string) (*agent.Record, error) {
	if !auth.IsUUID(id) {
		return nil, nil
	}
	p := listParams{itemID: &id, terms: []string{}, dir: agent.Desc, limit: 1}
	var out []agent.Record
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		var err error
		out, err = s.list(ctx, q, itemType, p, nil)
		return err
	})
	if err != nil || len(out) == 0 {
		return nil, err
	}
	return &out[0], nil
}

func (s *AgentStore) ListSpaces(ctx context.Context) ([]agent.SpaceRecord, error) {
	out := []agent.SpaceRecord{}
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		rows, err := q.AgentListSpaces(ctx, s.userID)
		for _, r := range rows {
			out = append(out, agent.SpaceRecord{
				ID: r.ID, Name: r.Name, CreatedAt: canonical(r.CreatedAt),
				Counts: agent.Counts{Link: int(r.Links), Note: int(r.Notes), Task: int(r.Tasks), Jot: int(r.Jots)},
			})
		}
		return err
	})
	return out, err
}

// Activity reads every item of one type in a range, oldest first, in pages
// of maxRows (keyset, where memex-api used offsets), up to q.Limit.
func (s *AgentStore) Activity(ctx context.Context, aq agent.ActivityQuery) ([]agent.ActivityRecord, error) {
	out := []agent.ActivityRecord{}
	if aq.SpaceID != nil && !auth.IsUUID(*aq.SpaceID) {
		return out, nil
	}
	from, to := aq.From, aq.To
	p, err := s.params(agent.ItemQuery{Type: aq.Type, SpaceID: aq.SpaceID, From: &from, To: &to, Direction: agent.Asc})
	if err != nil {
		return nil, err
	}
	err = s.db.read(ctx, s.userID, func(q *store.Queries) error {
		for len(out) < aq.Limit {
			p.limit = int32(min(maxRows, aq.Limit-len(out)))
			page, err := s.list(ctx, q, aq.Type, p, nil)
			if err != nil {
				return err
			}
			for _, r := range page {
				out = append(out, agent.ActivityRecord{CreatedAt: r.CreatedAt, URL: r.URL, Source: r.Source, SpaceIDs: r.SpaceIDs})
			}
			if len(page) < int(p.limit) || len(page) == 0 {
				break
			}
			last := page[len(page)-1]
			at, _ := parseStamp(last.CreatedAt)
			p.afterOp, p.afterAt, p.tieID, p.tieOp = strp("gt"), at, strp(last.ID), strp("gt")
		}
		return nil
	})
	return out, err
}

// ── writes ────────────────────────────────────────────────────────────────

func (s *AgentStore) GetSpace(ctx context.Context, id string) (*agent.SpaceRef, error) {
	if !auth.IsUUID(id) {
		return nil, nil
	}
	var out *agent.SpaceRef
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		r, err := q.AgentGetSpace(ctx, store.AgentGetSpaceParams{ID: id, UserID: s.userID})
		if noRows(err) {
			return nil
		}
		if err == nil {
			out = &agent.SpaceRef{ID: r.ID, Name: r.Name}
		}
		return err
	})
	return out, err
}

func (s *AgentStore) GetEditable(ctx context.Context, itemType, id string) (*agent.EditableItem, error) {
	if !auth.IsUUID(id) {
		return nil, nil
	}
	var out *agent.EditableItem
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		var err error
		switch itemType {
		case agent.TypeLink:
			var r store.AgentEditableLinkRow
			if r, err = q.AgentEditableLink(ctx, store.AgentEditableLinkParams{UserID: s.userID, ID: id}); err == nil {
				out = &agent.EditableItem{Type: itemType, ID: r.ID, Title: r.Title, Text: r.Text, CapturedBy: r.CapturedBy,
					CapturedClient: r.CapturedClient, UpdatedAt: r.UpdatedAt.String(), SpaceIDs: nonNil(r.SpaceIds)}
			}
		case agent.TypeNote:
			var r store.AgentEditableNoteRow
			if r, err = q.AgentEditableNote(ctx, store.AgentEditableNoteParams{UserID: s.userID, ID: id}); err == nil {
				text := r.Text
				out = &agent.EditableItem{Type: itemType, ID: r.ID, Title: r.Title, Text: &text, CapturedBy: r.CapturedBy,
					CapturedClient: r.CapturedClient, UpdatedAt: r.UpdatedAt.String(), SpaceIDs: nonNil(r.SpaceIds)}
			}
		case agent.TypeTask:
			var r store.AgentEditableTaskRow
			if r, err = q.AgentEditableTask(ctx, store.AgentEditableTaskParams{UserID: s.userID, ID: id}); err == nil {
				title, done := r.Title, r.IsDone
				out = &agent.EditableItem{Type: itemType, ID: r.ID, Title: &title, Text: r.Text, DueDate: dateString(r.DueDate),
					IsDone: &done, CapturedBy: r.CapturedBy, CapturedClient: r.CapturedClient,
					UpdatedAt: r.UpdatedAt.String(), SpaceIDs: nonNil(r.SpaceIds)}
			}
		case agent.TypeJot:
			var r store.AgentEditableJotRow
			if r, err = q.AgentEditableJot(ctx, store.AgentEditableJotParams{UserID: s.userID, ID: id}); err == nil {
				text := r.Text
				out = &agent.EditableItem{Type: itemType, ID: r.ID, Text: &text, CapturedBy: r.CapturedBy,
					CapturedClient: r.CapturedClient, UpdatedAt: r.UpdatedAt.String(), SpaceIDs: jotSpaces(r.ProfileID)}
			}
		default:
			return fmt.Errorf("pgstore: unknown item type %q", itemType)
		}
		if noRows(err) {
			return nil
		}
		return err
	})
	return out, err
}

func created(id string, at pgjson.Time) agent.CreatedRow {
	return agent.CreatedRow{ID: id, CreatedAt: at.String()}
}

func (s *AgentStore) InsertJot(ctx context.Context, row agent.NewJot) (agent.CreatedRow, error) {
	var out agent.CreatedRow
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		r, err := q.InsertCapturedJot(ctx, store.InsertCapturedJotParams{
			UserID: s.userID, Body: row.Body, ProfileID: row.ProfileID,
			CapturedBy: strp(row.CapturedBy), CapturedClient: strp(row.CapturedClient),
		})
		out = created(r.ID, r.CreatedAt)
		return err
	})
	return out, err
}

func (s *AgentStore) InsertNote(ctx context.Context, row agent.NewNote) (agent.CreatedRow, error) {
	var out agent.CreatedRow
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		r, err := q.AgentInsertNote(ctx, store.AgentInsertNoteParams{
			UserID: s.userID, Title: strp(row.Title), Body: row.Body,
			CapturedBy: strp(row.CapturedBy), CapturedClient: strp(row.CapturedClient),
		})
		out = created(r.ID, r.CreatedAt)
		return err
	})
	return out, err
}

func (s *AgentStore) InsertTask(ctx context.Context, row agent.NewTask) (agent.CreatedRow, error) {
	var due pgtype.Date
	if row.DueDate != nil && *row.DueDate != "" {
		t, err := time.Parse("2006-01-02", *row.DueDate)
		if err != nil {
			return agent.CreatedRow{}, fmt.Errorf("pgstore: due date is not a day")
		}
		due = pgtype.Date{Time: t, Valid: true}
	}
	var out agent.CreatedRow
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		r, err := q.AgentInsertTask(ctx, store.AgentInsertTaskParams{
			UserID: s.userID, Title: row.Title, Detail: row.Detail, DueDate: due,
			CapturedBy: strp(row.CapturedBy), CapturedClient: strp(row.CapturedClient),
		})
		out = created(r.ID, r.CreatedAt)
		return err
	})
	return out, err
}

// FileItem files an item in a space (the service has checked both are the
// user's; the queries check again). Already filed counts as done.
func (s *AgentStore) FileItem(ctx context.Context, itemType, itemID, spaceID string) error {
	return s.db.write(ctx, s.userID, func(q *store.Queries) error {
		switch itemType {
		case agent.TypeLink:
			return q.AgentFileLink(ctx, store.AgentFileLinkParams{ItemID: itemID, UserID: s.userID, SpaceID: spaceID})
		case agent.TypeNote:
			return q.AgentFileNote(ctx, store.AgentFileNoteParams{ItemID: itemID, UserID: s.userID, SpaceID: spaceID})
		case agent.TypeTask:
			return q.AgentFileTask(ctx, store.AgentFileTaskParams{ItemID: itemID, UserID: s.userID, SpaceID: spaceID})
		}
		return fmt.Errorf("pgstore: can't file a %s", itemType)
	})
}

// SetNoteBody replaces a note's body only while updated_at is still what
// GetEditable read ("" matches a NULL updated_at, as memex-api's is.null).
func (s *AgentStore) SetNoteBody(ctx context.Context, id, body, expected string) (bool, error) {
	exp, ok := parseStamp(expected)
	if expected != "" && !ok {
		return false, nil
	}
	var done bool
	err := s.db.write(ctx, s.userID, func(q *store.Queries) error {
		ids, err := q.AgentSetNoteBody(ctx, store.AgentSetNoteBodyParams{Body: body, ID: id, UserID: s.userID, ExpectedUpdatedAt: exp})
		done = len(ids) > 0
		return err
	})
	return done, err
}

// InsertProposal files an agent's proposal in the Inbox (auth.ServiceTx:
// no policy lets a user insert one; the triggers check every id is theirs).
func (s *AgentStore) InsertProposal(ctx context.Context, row agent.NewProposal) (agent.CreatedRow, error) {
	changes := json.RawMessage("{}")
	if len(row.Changes) > 0 {
		b, err := json.Marshal(row.Changes)
		if err != nil {
			return agent.CreatedRow{}, err
		}
		changes = b
	}
	var base pgjson.Time
	if row.BaseUpdatedAt != nil {
		base, _ = parseStamp(*row.BaseUpdatedAt)
	}
	var out agent.CreatedRow
	err := s.db.service(ctx, s.userID, func(q *store.Queries) error {
		r, err := q.AgentInsertProposal(ctx, store.AgentInsertProposalParams{
			UserID: s.userID, TokenID: emptyNil(strp(row.TokenID)), ClientName: row.ClientName, Kind: row.Kind,
			ItemType: row.ItemType, ItemID: row.ItemID, SpaceID: row.SpaceID, Changes: changes,
			Reason: row.Reason, BaseUpdatedAt: base,
		})
		out = created(r.ID, r.CreatedAt)
		return err
	})
	return out, err
}

func (s *AgentStore) CountPendingProposals(ctx context.Context, clientName string) (int, error) {
	var n int32
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		var err error
		n, err = q.AgentCountPendingProposals(ctx, store.AgentCountPendingProposalsParams{UserID: s.userID, ClientName: clientName})
		return err
	})
	return int(n), err
}

func (s *AgentStore) FindPendingProposal(ctx context.Context, m agent.PendingProposalMatch) (*agent.CreatedRow, error) {
	if !auth.IsUUID(m.ItemID) || (m.SpaceID != nil && !auth.IsUUID(*m.SpaceID)) {
		return nil, nil
	}
	var out *agent.CreatedRow
	err := s.db.read(ctx, s.userID, func(q *store.Queries) error {
		rows, err := q.AgentFindPendingProposal(ctx, store.AgentFindPendingProposalParams{
			UserID: s.userID, ClientName: m.ClientName, Kind: m.Kind, ItemType: m.ItemType, ItemID: m.ItemID, SpaceID: m.SpaceID,
		})
		if err == nil && len(rows) > 0 {
			c := created(rows[0].ID, rows[0].CreatedAt)
			out = &c
		}
		return err
	})
	return out, err
}

// ClaimKey claims an idempotency key, or returns the claim already there
// (auth.ServiceTx: agent_write_keys has no INSERT policy).
func (s *AgentStore) ClaimKey(ctx context.Context, c agent.WriteKeyClaim) (agent.KeyClaim, error) {
	var out agent.KeyClaim
	err := s.db.service(ctx, s.userID, func(q *store.Queries) error {
		ids, err := q.AgentClaimKey(ctx, store.AgentClaimKeyParams{
			UserID: s.userID, ClientName: c.ClientName, IdempotencyKey: c.IdempotencyKey, Tool: c.Tool, Fingerprint: c.Fingerprint,
		})
		if err != nil {
			return err
		}
		if len(ids) > 0 {
			out.Claimed = true
			return nil
		}
		r, err := q.AgentGetKey(ctx, store.AgentGetKeyParams{UserID: s.userID, ClientName: c.ClientName, IdempotencyKey: c.IdempotencyKey})
		if err != nil {
			return err
		}
		out.Existing = &agent.WriteKeyRow{Tool: r.Tool, Fingerprint: r.Fingerprint, Result: rawOrNil(r.Result), CreatedAt: r.CreatedAt.String()}
		return nil
	})
	return out, err
}

func (s *AgentStore) CompleteKey(ctx context.Context, clientName, key string, result json.RawMessage) error {
	return s.db.service(ctx, s.userID, func(q *store.Queries) error {
		return q.AgentCompleteKey(ctx, store.AgentCompleteKeyParams{Result: result, UserID: s.userID, ClientName: clientName, IdempotencyKey: key})
	})
}

func (s *AgentStore) ReleaseKey(ctx context.Context, clientName, key string) error {
	return s.db.service(ctx, s.userID, func(q *store.Queries) error {
		return q.AgentReleaseKey(ctx, store.AgentReleaseKeyParams{UserID: s.userID, ClientName: clientName, IdempotencyKey: key})
	})
}
