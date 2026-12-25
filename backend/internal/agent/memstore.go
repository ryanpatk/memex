package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// MemoryStore is an in-memory ReadStore for one user, for tests (memoryStore.ts).
// It applies terms, space, range and keyset exactly and ignores the source hint.
type MemoryStore struct {
	Items  []Record
	Spaces []SpaceRecord // Counts are worked out on read
}

func textFields(r Record) []*string {
	var url, excerpt *string
	if r.Type == TypeLink {
		url, excerpt = r.URL, r.Excerpt
	}
	return []*string{r.Title, r.Text, url, excerpt}
}

func inRange(at string, from, to *string) bool {
	return (from == nil || at >= *from) && (to == nil || at < *to)
}

func inSpace(ids []string, spaceID *string) bool {
	return spaceID == nil || slices.Contains(ids, *spaceID)
}

func (m *MemoryStore) ListItems(_ context.Context, q ItemQuery) ([]Record, error) {
	var out []Record
	for _, r := range m.Items {
		if r.Type == q.Type && MatchesTerms(textFields(r), q.Terms) && inSpace(r.SpaceIDs, q.SpaceID) &&
			inRange(r.CreatedAt, q.From, q.To) && (q.After == nil || IsAfterCursor(KeyOf(r), *q.After, q.Direction)) {
			out = append(out, r)
		}
	}
	sign := -1
	if q.Direction == Asc {
		sign = 1
	}
	sort.SliceStable(out, func(i, j int) bool { return sign*CompareKeys(KeyOf(out[i]), KeyOf(out[j])) < 0 })
	if len(out) > q.Limit {
		out = out[:q.Limit]
	}
	return out, nil
}

func (m *MemoryStore) GetItem(_ context.Context, itemType, id string) (*Record, error) {
	for _, r := range m.Items {
		if r.Type == itemType && r.ID == id {
			r := r
			return &r, nil
		}
	}
	return nil, nil
}

// localeLess approximates String#localeCompare for plain names: case-
// insensitive first, then lower case before upper case.
func localeLess(a, b string) bool {
	la, lb := strings.ToLower(a), strings.ToLower(b)
	if la != lb {
		return la < lb
	}
	return a > b
}

func (m *MemoryStore) ListSpaces(context.Context) ([]SpaceRecord, error) {
	out := make([]SpaceRecord, 0, len(m.Spaces))
	for _, s := range m.Spaces {
		s.Counts = Counts{}
		for _, r := range m.Items {
			if slices.Contains(r.SpaceIDs, s.ID) {
				s.Counts.add(r.Type, 1)
			}
		}
		out = append(out, s)
	}
	sort.SliceStable(out, func(i, j int) bool { return localeLess(out[i].Name, out[j].Name) })
	return out, nil
}

func (m *MemoryStore) Activity(_ context.Context, q ActivityQuery) ([]ActivityRecord, error) {
	out := []ActivityRecord{}
	for _, r := range m.Items {
		if r.Type == q.Type && inSpace(r.SpaceIDs, q.SpaceID) && inRange(r.CreatedAt, &q.From, &q.To) {
			out = append(out, ActivityRecord{CreatedAt: r.CreatedAt, URL: r.URL, Source: r.Source, SpaceIDs: r.SpaceIDs})
		}
		if len(out) == q.Limit {
			break
		}
	}
	return out, nil
}

// MemoryProposal is a stored proposal in MemoryWriteStore.
type MemoryProposal struct {
	NewProposal
	CreatedRow
	Status string
}

// MemoryWriteStore is an in-memory WriteStore for one user, for tests
// (memoryWriteStore.ts): the same ids (00000000-0000-4000-8000-<n>), clock
// ticks and conditional note writes.
type MemoryWriteStore struct {
	mu        sync.Mutex
	Spaces    []SpaceRef
	Items     []*EditableItem
	Proposals []*MemoryProposal
	keys      map[string]*WriteKeyRow
	counter   int
	now       func() time.Time
	// BeforeNextNoteWrite runs before the next SetNoteBody (e.g. the user editing meanwhile).
	BeforeNextNoteWrite func()
	// FailFileItem makes FileItem fail, to exercise the "saved but unfiled" warning.
	FailFileItem bool
}

// NewMemoryWriteStore seeds a store; now defaults to 2026-11-01T12:00:00Z.
func NewMemoryWriteStore(spaces []SpaceRef, items []EditableItem, now func() time.Time) *MemoryWriteStore {
	if now == nil {
		at := time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC)
		now = func() time.Time { return at }
	}
	m := &MemoryWriteStore{Spaces: slices.Clone(spaces), keys: map[string]*WriteKeyRow{}, now: now}
	for _, it := range items {
		it := it
		it.SpaceIDs = slices.Clone(it.SpaceIDs)
		m.Items = append(m.Items, &it)
	}
	return m
}

func (m *MemoryWriteStore) newID() string {
	m.counter++
	return fmt.Sprintf("00000000-0000-4000-8000-%012d", m.counter)
}

func (m *MemoryWriteStore) tick() string {
	return jscompat.ISOms(m.now().UnixMilli() + int64(m.counter))
}

func (m *MemoryWriteStore) find(itemType, id string) *EditableItem {
	for _, it := range m.Items {
		if it.Type == itemType && it.ID == id {
			return it
		}
	}
	return nil
}

func (m *MemoryWriteStore) created(it EditableItem) CreatedRow {
	it.ID = m.newID()
	it.UpdatedAt = m.tick()
	if it.SpaceIDs == nil {
		it.SpaceIDs = []string{}
	}
	m.Items = append(m.Items, &it)
	return CreatedRow{ID: it.ID, CreatedAt: it.UpdatedAt}
}

func ptr[T any](v T) *T { return &v }

func (m *MemoryWriteStore) GetSpace(_ context.Context, id string) (*SpaceRef, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, s := range m.Spaces {
		if s.ID == id {
			s := s
			return &s, nil
		}
	}
	return nil, nil
}

func (m *MemoryWriteStore) GetEditable(_ context.Context, itemType, id string) (*EditableItem, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	it := m.find(itemType, id)
	if it == nil {
		return nil, nil
	}
	c := *it
	c.SpaceIDs = slices.Clone(it.SpaceIDs)
	return &c, nil
}

func (m *MemoryWriteStore) InsertJot(_ context.Context, row NewJot) (CreatedRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	spaces := []string{}
	if row.ProfileID != nil {
		spaces = []string{*row.ProfileID}
	}
	return m.created(EditableItem{Type: TypeJot, Text: ptr(row.Body), SpaceIDs: spaces,
		CapturedBy: ptr(row.CapturedBy), CapturedClient: ptr(row.CapturedClient)}), nil
}

func (m *MemoryWriteStore) InsertNote(_ context.Context, row NewNote) (CreatedRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.created(EditableItem{Type: TypeNote, Title: ptr(row.Title), Text: ptr(row.Body),
		CapturedBy: ptr(row.CapturedBy), CapturedClient: ptr(row.CapturedClient)}), nil
}

func (m *MemoryWriteStore) InsertTask(_ context.Context, row NewTask) (CreatedRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.created(EditableItem{Type: TypeTask, Title: ptr(row.Title), Text: row.Detail, DueDate: row.DueDate,
		IsDone: ptr(false), CapturedBy: ptr(row.CapturedBy), CapturedClient: ptr(row.CapturedClient)}), nil
}

// AddLink records a link the Capturer saved, so GetEditable finds it.
func (m *MemoryWriteStore) AddLink(it EditableItem) {
	m.mu.Lock()
	defer m.mu.Unlock()
	it.Type = TypeLink
	if it.SpaceIDs == nil {
		it.SpaceIDs = []string{}
	}
	m.Items = append(m.Items, &it)
}

func (m *MemoryWriteStore) FileItem(_ context.Context, itemType, itemID, spaceID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.FailFileItem {
		return errors.New("fileItem: failed")
	}
	it := m.find(itemType, itemID)
	if it == nil {
		return errors.New("fileItem: unknown item")
	}
	if !slices.ContainsFunc(m.Spaces, func(s SpaceRef) bool { return s.ID == spaceID }) {
		return errors.New("fileItem: unknown space")
	}
	if !slices.Contains(it.SpaceIDs, spaceID) {
		it.SpaceIDs = append(it.SpaceIDs, spaceID)
	}
	return nil
}

func (m *MemoryWriteStore) SetNoteBody(_ context.Context, id, body, expected string) (bool, error) {
	hook := m.BeforeNextNoteWrite
	m.BeforeNextNoteWrite = nil
	if hook != nil {
		hook()
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	note := m.find(TypeNote, id)
	if note == nil || note.UpdatedAt != expected {
		return false, nil
	}
	note.Text = ptr(body)
	note.UpdatedAt = m.tick()
	m.counter++
	return true, nil
}

// TouchNote simulates the user editing a note: a new body and updated_at.
func (m *MemoryWriteStore) TouchNote(id, body, updatedAt string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if note := m.find(TypeNote, id); note != nil {
		note.Text, note.UpdatedAt = ptr(body), updatedAt
	}
}

func (m *MemoryWriteStore) InsertProposal(_ context.Context, row NewProposal) (CreatedRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p := &MemoryProposal{NewProposal: row, Status: ProposalPending}
	p.ID = m.newID()
	p.CreatedAt = m.tick()
	m.Proposals = append(m.Proposals, p)
	return p.CreatedRow, nil
}

func (m *MemoryWriteStore) CountPendingProposals(_ context.Context, client string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	n := 0
	for _, p := range m.Proposals {
		if p.ClientName == client && p.Status == ProposalPending {
			n++
		}
	}
	return n, nil
}

func eqPtr(a, b *string) bool { return (a == nil) == (b == nil) && (a == nil || *a == *b) }

func (m *MemoryWriteStore) FindPendingProposal(_ context.Context, q PendingProposalMatch) (*CreatedRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, p := range m.Proposals {
		if p.Status == ProposalPending && p.ClientName == q.ClientName && p.Kind == q.Kind &&
			p.ItemType == q.ItemType && p.ItemID == q.ItemID && eqPtr(p.SpaceID, q.SpaceID) {
			c := p.CreatedRow
			return &c, nil
		}
	}
	return nil, nil
}

func memKey(client, key string) string { return client + "\x00" + key }

func (m *MemoryWriteStore) ClaimKey(_ context.Context, c WriteKeyClaim) (KeyClaim, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	k := memKey(c.ClientName, c.IdempotencyKey)
	if existing, ok := m.keys[k]; ok {
		cp := *existing
		return KeyClaim{Existing: &cp}, nil
	}
	m.keys[k] = &WriteKeyRow{Tool: c.Tool, Fingerprint: c.Fingerprint, CreatedAt: jscompat.ISO(m.now())}
	return KeyClaim{Claimed: true}, nil
}

func (m *MemoryWriteStore) CompleteKey(_ context.Context, client, key string, result json.RawMessage) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if row, ok := m.keys[memKey(client, key)]; ok {
		row.Result = slices.Clone(result)
	}
	return nil
}

func (m *MemoryWriteStore) ReleaseKey(_ context.Context, client, key string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.keys, memKey(client, key))
	return nil
}

// SetKey stores a key row directly (e.g. an unfinished claim from earlier).
func (m *MemoryWriteStore) SetKey(client, key string, row WriteKeyRow) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.keys[memKey(client, key)] = &row
}

// MemoryCapturer is a Capturer for tests: it dedupes on the URL exactly,
// gives new links ids 00000000-0000-4000-9000-<n> and created_at = now + n
// seconds, and adds each to a MemoryWriteStore as this client's.
type MemoryCapturer struct {
	Store *MemoryWriteStore
	mu    sync.Mutex
	links []CapturedLink
	n     int
}

func (c *MemoryCapturer) CaptureLink(_ context.Context, in LinkCapture) (CapturedLink, bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, l := range c.links {
		if l.URL == in.URL {
			return l, true, nil
		}
	}
	c.n++
	id := fmt.Sprintf("00000000-0000-4000-9000-%012d", c.n)
	at := jscompat.ISOms(c.Store.now().UnixMilli() + int64(c.n)*1000)
	link := CapturedLink{ID: id, URL: in.URL, Title: in.Title, CreatedAt: at}
	c.links = append(c.links, link)
	c.Store.AddLink(EditableItem{ID: id, Title: in.Title, Text: in.Note, CapturedBy: ptr("agent"),
		CapturedClient: ptr(in.Client), UpdatedAt: at})
	return link, false, nil
}

// SeedLink records an existing link (one the user saved) so a later capture is a duplicate.
func (c *MemoryCapturer) SeedLink(l CapturedLink) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.links = append(c.links, l)
}
