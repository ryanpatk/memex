package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// ── the write model (writeTypes.ts) ────────────────────────────────────────

// ProposalItemTypes are the item types a proposal can target (not jots).
var ProposalItemTypes = []string{TypeLink, TypeNote, TypeTask}

// Proposal kinds and statuses (inbox_proposals.kind / status).
const (
	ProposalFile   = "file"
	ProposalEdit   = "edit"
	ProposalAppend = "append"

	ProposalPending  = "pending"
	ProposalApplied  = "applied"
	ProposalRejected = "rejected"
)

// WriteLimits is AGENT_WRITE_LIMITS.
var WriteLimits = struct {
	JotChars, TitleChars, LinkTitleChars, LinkNoteChars, NoteBodyChars, AppendChars, NoteMaxChars,
	TaskDetailChars, ReasonChars, KeyMinChars, KeyMaxChars, PendingPerClient int
	KeyStale time.Duration
}{4000, 300, 500, 5000, 50000, 20000, 200000, 5000, 500, 8, 128, 50, 120 * time.Second}

// Writer is who is writing: the agent token's client name and id.
type Writer struct {
	ClientName string
	TokenID    string
}

// Provenance stamps every row an agent creates: captured_by 'agent' and the client name.
type Provenance struct {
	CapturedBy     string `json:"captured_by"`
	CapturedClient string `json:"captured_client"`
}

// CreatedRow is a row the store just created.
type CreatedRow struct {
	ID        string `json:"id"`
	CreatedAt string `json:"created_at"`
}

// SpaceRef names a space in a result.
type SpaceRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// EditableItem is an existing item as the write rules need it.
type EditableItem struct {
	Type  string  `json:"type"`
	ID    string  `json:"id"`
	Title *string `json:"title"`
	// Text is a note's body, a task's detail, a link's description, a jot's body.
	Text           *string `json:"text"`
	DueDate        *string `json:"due_date,omitempty"`
	IsDone         *bool   `json:"is_done,omitempty"`
	CapturedBy     *string `json:"captured_by"`
	CapturedClient *string `json:"captured_client"`
	// UpdatedAt exactly as stored, so a conditional update can compare it.
	UpdatedAt string   `json:"updated_at"`
	SpaceIDs  []string `json:"space_ids"`
}

// NewJot, NewNote and NewTask are the rows the write tools insert.
type NewJot struct {
	Body      string
	ProfileID *string
	Provenance
}

type NewNote struct {
	Title, Body string
	Provenance
}

type NewTask struct {
	Title   string
	Detail  *string
	DueDate *string
	Provenance
}

// NewProposal is an inbox_proposals row. Changes is the jsonb `changes`
// ({} to file, {text} to append, title/text/due_date/done to edit), in order.
type NewProposal struct {
	TokenID       string          `json:"token_id"`
	ClientName    string          `json:"client_name"`
	Kind          string          `json:"kind"`
	ItemType      string          `json:"item_type"`
	ItemID        string          `json:"item_id"`
	SpaceID       *string         `json:"space_id"`
	Changes       jscompat.Object `json:"changes"`
	Reason        *string         `json:"reason"`
	BaseUpdatedAt *string         `json:"base_updated_at"`
}

// PendingProposalMatch finds an identical pending proposal.
type PendingProposalMatch struct {
	ClientName string
	Kind       string
	ItemType   string
	ItemID     string
	SpaceID    *string
}

// WriteKeyClaim claims (client, key) for one call (agent_write_keys).
type WriteKeyClaim struct {
	ClientName     string
	IdempotencyKey string
	Tool           string
	Fingerprint    string
}

// WriteKeyRow is a stored idempotency key. Result is nil while the first call runs.
type WriteKeyRow struct {
	Tool        string
	Fingerprint string
	Result      json.RawMessage
	CreatedAt   string
}

// KeyClaim is claimKey's answer: Claimed, or the row already there.
type KeyClaim struct {
	Claimed  bool
	Existing *WriteKeyRow
}

// WriteStore is AgentWriteStore: the storage port for agent writes, already
// scoped to one user. Inserts stamp the user; every id passed in has been
// ownership-checked through GetSpace / GetEditable first.
type WriteStore interface {
	GetSpace(ctx context.Context, id string) (*SpaceRef, error)
	// GetEditable returns the item if it is the user's, else nil.
	GetEditable(ctx context.Context, itemType, id string) (*EditableItem, error)
	InsertJot(ctx context.Context, row NewJot) (CreatedRow, error)
	InsertNote(ctx context.Context, row NewNote) (CreatedRow, error)
	InsertTask(ctx context.Context, row NewTask) (CreatedRow, error)
	// FileItem files an item into a space; an existing membership counts as success.
	FileItem(ctx context.Context, itemType, itemID, spaceID string) error
	// SetNoteBody replaces a note's body only if updated_at is still expectedUpdatedAt.
	SetNoteBody(ctx context.Context, id, body, expectedUpdatedAt string) (bool, error)
	InsertProposal(ctx context.Context, row NewProposal) (CreatedRow, error)
	CountPendingProposals(ctx context.Context, clientName string) (int, error)
	FindPendingProposal(ctx context.Context, m PendingProposalMatch) (*CreatedRow, error)
	ClaimKey(ctx context.Context, c WriteKeyClaim) (KeyClaim, error)
	CompleteKey(ctx context.Context, clientName, key string, result json.RawMessage) error
	ReleaseKey(ctx context.Context, clientName, key string) error
}

// LinkCapture is what save_link hands the capture service, already checked:
// URL is a trimmed http(s) URL (httpUrl in capture/input.ts), Title one line
// (≤500), Note cleaned (≤5000). The adapter over capture.Service runs
// parseCaptureInput on {url, title, note} with defaultCapturedBy 'agent',
// no allowed capturedBy and defaultClient = Client, then captures with
// spaceId null, no tags and no lists (writes.ts saveLink).
type LinkCapture struct {
	URL    string
	Title  *string
	Note   *string
	Client string
}

// CapturedLink is the saved (or already saved) link.
type CapturedLink struct {
	ID        string
	URL       string
	Title     *string
	CreatedAt string
}

// Capturer saves a link with the same dedupe as every other capture. A
// validation error from parseCaptureInput comes back as *CaptureInputError.
type Capturer interface {
	CaptureLink(ctx context.Context, in LinkCapture) (link CapturedLink, duplicate bool, err error)
}

// CaptureInputError is parseCaptureInput's `{ ok: false, error }`.
type CaptureInputError struct{ Message string }

func (e *CaptureInputError) Error() string { return e.Message }

// ── text checks ────────────────────────────────────────────────────────────

var (
	crlfRE    = regexp.MustCompile(`\r\n?`)
	controlRE = regexp.MustCompile("[\x00-\x08\x0b-\x1f\x7f]")
	keyRE     = regexp.MustCompile(`^[A-Za-z0-9_.:-]+$`)
)

func clean(v string) string { return controlRE.ReplaceAllString(crlfRE.ReplaceAllString(v, "\n"), "") }

func tooLong(name string, max, got int) error {
	return inputErr(fmt.Sprintf("%s can be at most %d characters (got %d)", name, max, got))
}

func requiredText(v any, name string, max int) (string, error) {
	s, ok := v.(string)
	if !ok {
		return "", inputErr(name + " is required")
	}
	text := jscompat.Trim(clean(s))
	if text == "" {
		return "", inputErr(name + " must not be empty")
	}
	if n := jscompat.Len(text); n > max {
		return "", tooLong(name, max, n)
	}
	return text, nil
}

func optionalText(v any, present bool, name string, max int) (*string, error) {
	if absent(v, present) {
		return nil, nil
	}
	s, ok := v.(string)
	if !ok {
		return nil, inputErr(name + " must be text")
	}
	text := jscompat.Trim(clean(s))
	if n := jscompat.Len(text); n > max {
		return nil, tooLong(name, max, n)
	}
	if text == "" {
		return nil, nil
	}
	return &text, nil
}

func oneLine(v string) string { return jscompat.Trim(jscompat.CollapseSpace(v)) }

func idArg(v any, name string) (string, error) {
	s, ok := isUUIDValue(v)
	if !ok {
		return "", inputErr(name + " must be an id from another memex tool")
	}
	return strings.ToLower(s), nil
}

func dueDateArg(v any, present bool) (*string, error) {
	if absentOrEmpty(v, present) {
		return nil, nil
	}
	if !IsDay(v) {
		return nil, inputErr("due_date must be a date like 2026-11-20")
	}
	s := v.(string)
	return &s, nil
}

// ── idempotency ────────────────────────────────────────────────────────────

func less16(a, b string) bool {
	ua, ub := utf16.Encode([]rune(a)), utf16.Encode([]rune(b))
	for i := 0; i < len(ua) && i < len(ub); i++ {
		if ua[i] != ub[i] {
			return ua[i] < ub[i]
		}
	}
	return len(ua) < len(ub)
}

// canonical is JSON with sorted keys, so the same arguments hash the same.
func canonical(v any) string {
	switch x := v.(type) {
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			parts[i] = canonical(e)
		}
		return "[" + strings.Join(parts, ",") + "]"
	case jscompat.Object:
		entries := slices.Clone(x)
		sort.SliceStable(entries, func(i, j int) bool { return less16(entries[i].K, entries[j].K) })
		parts := make([]string, len(entries))
		for i, kv := range entries {
			parts[i] = jscompat.MustStringify(kv.K) + ":" + canonical(kv.V)
		}
		return "{" + strings.Join(parts, ",") + "}"
	}
	return jscompat.MustStringify(v)
}

// Fingerprint is FNV-1a 64 over `tool\0canonical(args minus idempotency_key)`,
// taken over UTF-16 code units as the TS does, in 16 hex digits.
func Fingerprint(tool string, args Args) string {
	rest := jscompat.Object{}
	for _, kv := range args {
		if kv.K != "idempotency_key" {
			rest = append(rest, kv)
		}
	}
	input := tool + "\x00" + canonical(rest)
	hash := uint64(0xcbf29ce484222325)
	for _, u := range utf16.Encode([]rune(input)) {
		hash ^= uint64(u)
		hash *= 0x100000001b3
	}
	return fmt.Sprintf("%016x", hash)
}

func keyArg(v any, present bool) (string, error) {
	if absentOrEmpty(v, present) {
		return "", nil
	}
	s, ok := v.(string)
	if !ok || jscompat.Len(s) < WriteLimits.KeyMinChars || jscompat.Len(s) > WriteLimits.KeyMaxChars || !keyRE.MatchString(s) {
		return "", inputErr(fmt.Sprintf("idempotency_key must be %d–%d characters of letters, digits, _ . : -", WriteLimits.KeyMinChars, WriteLimits.KeyMaxChars))
	}
	return s, nil
}

// WriteRef is what the audit log records about a write's result: ids only.
func WriteRef(result any) *string {
	r, ok := result.(jscompat.Object)
	if !ok {
		return nil
	}
	str := func(k string) (string, bool) {
		v, _ := r.Get(k)
		s, ok := v.(string)
		return s, ok
	}
	ref := func(s string) *string { return &s }
	if pid, ok := str("proposal_id"); ok {
		mode, _ := str("mode")
		status, _ := str("status")
		filed, _ := str("filed")
		if mode == "proposed" || status == "pending" || status == "already_pending" || filed == "proposed" {
			return ref("proposal:" + pid)
		}
	}
	if nid, ok := str("note_id"); ok {
		return ref("note:" + nid)
	}
	t, okT := str("type")
	id, okID := str("id")
	if okT && okID {
		return ref(t + ":" + id)
	}
	return nil
}

var trailingSpaceRE = regexp.MustCompile(`[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]+$`)

// AppendBlock joins an appended block onto a note body: one blank line
// between, no trailing blank lines kept.
func AppendBlock(body, text string) string {
	head := trailingSpaceRE.ReplaceAllString(body, "")
	if head == "" {
		return text
	}
	return head + "\n\n" + text
}

// ── the service ────────────────────────────────────────────────────────────

// WriteService is createAgentWriteService: the write tools over one user's store.
type WriteService struct {
	store   WriteStore
	writer  Writer
	capture Capturer
	now     func() time.Time
}

// NewWriteService builds a write service; now defaults to time.Now.
func NewWriteService(store WriteStore, writer Writer, capture Capturer, now func() time.Time) *WriteService {
	if now == nil {
		now = time.Now
	}
	return &WriteService{store: store, writer: writer, capture: capture, now: now}
}

func (w *WriteService) provenance() Provenance {
	return Provenance{CapturedBy: "agent", CapturedClient: w.writer.ClientName}
}

func (w *WriteService) isOwn(item *EditableItem) bool {
	return item.CapturedBy != nil && *item.CapturedBy == "agent" &&
		item.CapturedClient != nil && *item.CapturedClient == w.writer.ClientName
}

func (w *WriteService) spaceArg(ctx context.Context, a Args) (*SpaceRef, error) {
	v, ok := a.Get("space_id")
	if absentOrEmpty(v, ok) {
		return nil, nil
	}
	id, err := idArg(v, "space_id")
	if err != nil {
		return nil, err
	}
	space, err := w.store.GetSpace(ctx, id)
	if err != nil {
		return nil, err
	}
	if space == nil {
		return nil, notFoundErr("No space with that id (list_spaces shows them)")
	}
	return &SpaceRef{ID: space.ID, Name: space.Name}, nil
}

func spaceOut(s *SpaceRef) any {
	if s == nil {
		return nil
	}
	return O{{K: "id", V: s.ID}, {K: "name", V: s.Name}}
}

// once runs write once per (client, idempotency_key); a repeat with the same
// arguments returns the stored result with replayed: true.
func (w *WriteService) once(ctx context.Context, tool string, a Args, write func() (O, error)) (O, error) {
	kv, present := a.Get("idempotency_key")
	key, err := keyArg(kv, present)
	if err != nil {
		return nil, err
	}
	if key == "" {
		return write()
	}
	fp := Fingerprint(tool, a)
	claim, err := w.store.ClaimKey(ctx, WriteKeyClaim{ClientName: w.writer.ClientName, IdempotencyKey: key, Tool: tool, Fingerprint: fp})
	if err != nil {
		return nil, err
	}
	if !claim.Claimed {
		prior := claim.Existing
		if prior.Tool != tool || prior.Fingerprint != fp {
			return nil, inputErr("idempotency_key was already used for a different call; use a new key for new content")
		}
		if len(prior.Result) == 0 || string(prior.Result) == "null" {
			created, ok := dateParse(prior.CreatedAt)
			age := w.now().UnixMilli() - created
			if ok && age > WriteLimits.KeyStale.Milliseconds() {
				return nil, inputErr("An earlier call with this idempotency_key never finished; search memex to see whether it was saved before retrying with a new key")
			}
			return nil, inputErr("A call with this idempotency_key is still running; retry in a few seconds")
		}
		v, err := jscompat.Parse(prior.Result)
		if err != nil {
			return nil, err
		}
		obj, _ := v.(jscompat.Object)
		return obj.Set("replayed", true), nil
	}
	result, err := write()
	if err != nil {
		// Every write validates and ownership-checks before inserting, so a
		// failure wrote nothing: free the key so the agent can retry.
		_ = w.store.ReleaseKey(ctx, w.writer.ClientName, key)
		return nil, err
	}
	if raw, err := jscompat.Stringify(result); err == nil {
		_ = w.store.CompleteKey(ctx, w.writer.ClientName, key, json.RawMessage(raw))
	}
	return result, nil
}

// fileNew files a freshly created item; a failure leaves it saved but unfiled, with a warning.
func (w *WriteService) fileNew(ctx context.Context, itemType, id string, space *SpaceRef) string {
	if space == nil {
		return ""
	}
	if err := w.store.FileItem(ctx, itemType, id, space.ID); err != nil {
		return "Saved, but filing it into “" + space.Name + "” failed; it is unfiled"
	}
	return ""
}

func (w *WriteService) proposalRoom(ctx context.Context) error {
	pending, err := w.store.CountPendingProposals(ctx, w.writer.ClientName)
	if err != nil {
		return err
	}
	if pending >= WriteLimits.PendingPerClient {
		return inputErr(fmt.Sprintf("This client already has %d proposals waiting for the user; wait until they review some before proposing more", pending))
	}
	return nil
}

func (w *WriteService) fileProposal(ctx context.Context, itemType string, item *EditableItem, space *SpaceRef, reason *string) (string, bool, error) {
	spaceID := space.ID
	match := PendingProposalMatch{ClientName: w.writer.ClientName, Kind: ProposalFile, ItemType: itemType, ItemID: item.ID, SpaceID: &spaceID}
	existing, err := w.store.FindPendingProposal(ctx, match)
	if err != nil {
		return "", false, err
	}
	if existing != nil {
		return existing.ID, true, nil
	}
	if err := w.proposalRoom(ctx); err != nil {
		return "", false, err
	}
	updated := item.UpdatedAt
	row, err := w.store.InsertProposal(ctx, NewProposal{
		TokenID: w.writer.TokenID, ClientName: w.writer.ClientName, Kind: ProposalFile, ItemType: itemType,
		ItemID: item.ID, SpaceID: &spaceID, Changes: jscompat.Object{}, Reason: reason, BaseUpdatedAt: &updated,
	})
	if err != nil {
		return "", false, err
	}
	return row.ID, false, nil
}

func createdResult(itemType string, row CreatedRow, space *SpaceRef, warning string) O {
	out := O{{K: "type", V: itemType}, {K: "id", V: row.ID}, {K: "created_at", V: row.CreatedAt}}
	if warning != "" {
		return out.Set("space", nil).Set("warning", warning)
	}
	return out.Set("space", spaceOut(space))
}

// AddJot is add_jot: a jot in the Journal (optionally in a space).
func (w *WriteService) AddJot(ctx context.Context, a Args) (O, error) {
	return w.once(ctx, "add_jot", a, func() (O, error) {
		tv, _ := a.Get("text")
		body, err := requiredText(tv, "text", WriteLimits.JotChars)
		if err != nil {
			return nil, err
		}
		space, err := w.spaceArg(ctx, a)
		if err != nil {
			return nil, err
		}
		var profile *string
		if space != nil {
			profile = &space.ID
		}
		row, err := w.store.InsertJot(ctx, NewJot{Body: body, ProfileID: profile, Provenance: w.provenance()})
		if err != nil {
			return nil, err
		}
		return createdResult(TypeJot, row, space, ""), nil
	})
}

// CreateNote is create_note: a new markdown note (optionally filed in a space).
func (w *WriteService) CreateNote(ctx context.Context, a Args) (O, error) {
	return w.once(ctx, "create_note", a, func() (O, error) {
		tv, _ := a.Get("title")
		title, err := requiredText(tv, "title", WriteLimits.TitleChars)
		if err != nil {
			return nil, err
		}
		title = oneLine(title)
		bv, bok := a.Get("body")
		body, err := optionalText(bv, bok, "body", WriteLimits.NoteBodyChars)
		if err != nil {
			return nil, err
		}
		space, err := w.spaceArg(ctx, a)
		if err != nil {
			return nil, err
		}
		row, err := w.store.InsertNote(ctx, NewNote{Title: title, Body: deref(body), Provenance: w.provenance()})
		if err != nil {
			return nil, err
		}
		return createdResult(TypeNote, row, space, w.fileNew(ctx, TypeNote, row.ID, space)), nil
	})
}

// CreateTask is create_task: a new task (optionally with detail, a due date, a space).
func (w *WriteService) CreateTask(ctx context.Context, a Args) (O, error) {
	return w.once(ctx, "create_task", a, func() (O, error) {
		tv, _ := a.Get("text")
		title, err := requiredText(tv, "text", WriteLimits.TitleChars)
		if err != nil {
			return nil, err
		}
		title = oneLine(title)
		dv, dok := a.Get("detail")
		detail, err := optionalText(dv, dok, "detail", WriteLimits.TaskDetailChars)
		if err != nil {
			return nil, err
		}
		duev, dueok := a.Get("due_date")
		due, err := dueDateArg(duev, dueok)
		if err != nil {
			return nil, err
		}
		space, err := w.spaceArg(ctx, a)
		if err != nil {
			return nil, err
		}
		row, err := w.store.InsertTask(ctx, NewTask{Title: title, Detail: detail, DueDate: due, Provenance: w.provenance()})
		if err != nil {
			return nil, err
		}
		return createdResult(TypeTask, row, space, w.fileNew(ctx, TypeTask, row.ID, space)), nil
	})
}

// SaveLink is save_link: a link through the capture service (same dedupe as
// the extension). A duplicate is left as it is; filing it into a space then
// becomes a proposal unless this client saved it first.
func (w *WriteService) SaveLink(ctx context.Context, a Args) (O, error) {
	return w.once(ctx, "save_link", a, func() (O, error) {
		tv, tok := a.Get("title")
		title, err := optionalText(tv, tok, "title", WriteLimits.LinkTitleChars)
		if err != nil {
			return nil, err
		}
		nv, nok := a.Get("note")
		note, err := optionalText(nv, nok, "note", WriteLimits.LinkNoteChars)
		if err != nil {
			return nil, err
		}
		uv, _ := a.Get("url")
		rawURL, isStr := uv.(string)
		if isStr {
			rawURL = jscompat.Trim(rawURL)
		}
		// parseCaptureInput's first check, here so the order of errors matches.
		if _, ok := captureHTTPURL(rawURL); !ok || !isStr {
			return nil, inputErr("url must be a full http(s) URL")
		}
		if title != nil {
			t := oneLine(*title)
			title = &t
		}
		space, err := w.spaceArg(ctx, a)
		if err != nil {
			return nil, err
		}
		link, duplicate, err := w.capture.CaptureLink(ctx, LinkCapture{URL: rawURL, Title: title, Note: note, Client: w.writer.ClientName})
		if err != nil {
			if ce, ok := err.(*CaptureInputError); ok {
				if ce.Message == "A valid http(s) url is required" {
					return nil, inputErr("url must be a full http(s) URL")
				}
				return nil, inputErr(ce.Message)
			}
			return nil, err
		}
		base := O{
			{K: "type", V: TypeLink}, {K: "id", V: link.ID}, {K: "url", V: link.URL}, {K: "title", V: nullable(link.Title)},
			{K: "created_at", V: link.CreatedAt}, {K: "duplicate", V: duplicate}, {K: "space", V: spaceOut(space)},
		}
		with := func(filed string, sp *SpaceRef) O {
			return slices.Clone(base).Set("filed", filed).Set("space", spaceOut(sp))
		}
		if space == nil {
			return with("not_requested", nil), nil
		}
		if !duplicate {
			if warning := w.fileNew(ctx, TypeLink, link.ID, space); warning != "" {
				return with("not_requested", nil).Set("warning", warning), nil
			}
			return with("filed", space), nil
		}
		item, err := w.store.GetEditable(ctx, TypeLink, link.ID)
		if err != nil {
			return nil, err
		}
		if item == nil {
			return nil, notFoundErr("That link disappeared while saving; try again")
		}
		if slices.Contains(item.SpaceIDs, space.ID) {
			return with("already", space), nil
		}
		if w.isOwn(item) {
			if err := w.store.FileItem(ctx, TypeLink, link.ID, space.ID); err != nil {
				return nil, err
			}
			return with("filed", space), nil
		}
		var reason *string
		if note != nil {
			r := jscompat.Slice(*note, WriteLimits.ReasonChars)
			reason = &r
		}
		pid, _, err := w.fileProposal(ctx, TypeLink, item, space, reason)
		if err != nil {
			return nil, err
		}
		return with("proposed", space).Set("proposal_id", pid).
			Set("message", "The user already saved this link. Filing it into “"+space.Name+"” needs their approval, so a proposal is waiting in their Inbox."), nil
	})
}

// AppendToNote is append_to_note: directly if this client created the note,
// otherwise as an Inbox proposal.
func (w *WriteService) AppendToNote(ctx context.Context, a Args) (O, error) {
	return w.once(ctx, "append_to_note", a, func() (O, error) {
		iv, _ := a.Get("note_id")
		id, err := idArg(iv, "note_id")
		if err != nil {
			return nil, err
		}
		tv, _ := a.Get("text")
		text, err := requiredText(tv, "text", WriteLimits.AppendChars)
		if err != nil {
			return nil, err
		}
		rv, rok := a.Get("reason")
		reason, err := optionalText(rv, rok, "reason", WriteLimits.ReasonChars)
		if err != nil {
			return nil, err
		}
		note, err := w.store.GetEditable(ctx, TypeNote, id)
		if err != nil {
			return nil, err
		}
		if note == nil {
			return nil, notFoundErr("No note with that id")
		}
		if !w.isOwn(note) {
			if err := w.proposalRoom(ctx); err != nil {
				return nil, err
			}
			updated := note.UpdatedAt
			row, err := w.store.InsertProposal(ctx, NewProposal{
				TokenID: w.writer.TokenID, ClientName: w.writer.ClientName, Kind: ProposalAppend, ItemType: TypeNote,
				ItemID: id, Changes: O{{K: "text", V: text}}, Reason: reason, BaseUpdatedAt: &updated,
			})
			if err != nil {
				return nil, err
			}
			return O{
				{K: "note_id", V: id}, {K: "mode", V: "proposed"}, {K: "proposal_id", V: row.ID},
				{K: "message", V: "This note was not created by this client, so the text waits in the user’s Inbox as a proposal. Keep your own project notes (create_note) to append directly."},
			}, nil
		}
		// Conditional write: if the user edits the note meanwhile, read again
		// and append to what's there now.
		for attempt := 0; attempt < 3; attempt++ {
			body := AppendBlock(deref(note.Text), text)
			n := jscompat.Len(body)
			if n > WriteLimits.NoteMaxChars {
				return nil, inputErr(fmt.Sprintf("That would make the note longer than %d characters; start a new note (create_note) and link to it", WriteLimits.NoteMaxChars))
			}
			ok, err := w.store.SetNoteBody(ctx, id, body, note.UpdatedAt)
			if err != nil {
				return nil, err
			}
			if ok {
				return O{{K: "note_id", V: id}, {K: "mode", V: "appended"}, {K: "text_length", V: n}, {K: "message", V: "Appended."}}, nil
			}
			fresh, err := w.store.GetEditable(ctx, TypeNote, id)
			if err != nil {
				return nil, err
			}
			if fresh == nil {
				return nil, notFoundErr("No note with that id")
			}
			note = fresh
		}
		return nil, inputErr("The note kept changing while appending; try again in a moment")
	})
}

// ProposeChange is propose_change: file or edit an existing item, always as
// an Inbox proposal, never a direct edit.
func (w *WriteService) ProposeChange(ctx context.Context, a Args) (O, error) {
	return w.once(ctx, "propose_change", a, func() (O, error) {
		tv, _ := a.Get("type")
		itemType, isStr := tv.(string)
		if !isStr || !slices.Contains(ProposalItemTypes, itemType) {
			return nil, inputErr("type must be one of " + strings.Join(ProposalItemTypes, ", ") + " (jots can't be changed by agents)")
		}
		iv, _ := a.Get("id")
		id, err := idArg(iv, "id")
		if err != nil {
			return nil, err
		}
		rv, rok := a.Get("reason")
		reason, err := optionalText(rv, rok, "reason", WriteLimits.ReasonChars)
		if err != nil {
			return nil, err
		}
		av, _ := a.Get("action")
		action, _ := av.(string)
		if action != "file" && action != "edit" {
			return nil, inputErr(`action must be "file" or "edit"`)
		}
		if action == "file" {
			if _, has := a.Get("changes"); has {
				return nil, inputErr(`changes only go with action "edit"`)
			}
			space, err := w.spaceArg(ctx, a)
			if err != nil {
				return nil, err
			}
			if space == nil {
				return nil, inputErr("space_id is required to file an item")
			}
			item, err := w.store.GetEditable(ctx, itemType, id)
			if err != nil {
				return nil, err
			}
			if item == nil {
				return nil, notFoundErr("No " + itemType + " with that id")
			}
			if slices.Contains(item.SpaceIDs, space.ID) {
				return O{{K: "status", V: "already_filed"}, {K: "proposal_id", V: nil}, {K: "message", V: "It is already in “" + space.Name + "”."}}, nil
			}
			pid, dup, err := w.fileProposal(ctx, itemType, item, space, reason)
			if err != nil {
				return nil, err
			}
			if dup {
				return O{{K: "status", V: "already_pending"}, {K: "proposal_id", V: pid}, {K: "message", V: "The same proposal is already waiting in the user’s Inbox."}}, nil
			}
			return O{{K: "status", V: "pending"}, {K: "proposal_id", V: pid}, {K: "message", V: "Proposed filing into “" + space.Name + "”; it waits in the user’s Inbox."}}, nil
		}
		if _, has := a.Get("space_id"); has {
			return nil, inputErr(`space_id only goes with action "file"`)
		}
		item, err := w.store.GetEditable(ctx, itemType, id)
		if err != nil {
			return nil, err
		}
		if item == nil {
			return nil, notFoundErr("No " + itemType + " with that id")
		}
		cv, _ := a.Get("changes")
		changes, err := editChanges(itemType, cv, item)
		if err != nil {
			return nil, err
		}
		if err := w.proposalRoom(ctx); err != nil {
			return nil, err
		}
		updated := item.UpdatedAt
		row, err := w.store.InsertProposal(ctx, NewProposal{
			TokenID: w.writer.TokenID, ClientName: w.writer.ClientName, Kind: ProposalEdit, ItemType: itemType,
			ItemID: id, Changes: changes, Reason: reason, BaseUpdatedAt: &updated,
		})
		if err != nil {
			return nil, err
		}
		return O{{K: "status", V: "pending"}, {K: "proposal_id", V: row.ID}, {K: "message", V: "Proposed the edit; it waits in the user’s Inbox."}}, nil
	})
}

// editChanges validates an edit against the item's type and drops fields
// that wouldn't change anything.
func editChanges(itemType string, raw any, item *EditableItem) (O, error) {
	input, ok := raw.(jscompat.Object)
	if !ok {
		return nil, inputErr(`changes is required for action "edit": an object with title, text, due_date or done`)
	}
	allowed := []string{"title", "text"}
	if itemType == TypeTask {
		allowed = []string{"title", "text", "due_date", "done"}
	}
	var unknown []string
	for _, kv := range input {
		if !slices.Contains(allowed, kv.K) {
			unknown = append(unknown, kv.K)
		}
	}
	if len(unknown) > 0 {
		return nil, inputErr(fmt.Sprintf("A %s edit can change %s; not %s", itemType, strings.Join(allowed, ", "), strings.Join(unknown, ", ")))
	}
	out := O{}
	if v, has := input.Get("title"); has {
		max := WriteLimits.TitleChars
		if itemType == TypeLink {
			max = WriteLimits.LinkTitleChars
		}
		t, err := requiredText(v, "changes.title", max)
		if err != nil {
			return nil, err
		}
		if t = oneLine(t); t != deref(item.Title) {
			out = out.Set("title", t)
		}
	}
	if v, has := input.Get("text"); has {
		max := WriteLimits.LinkNoteChars
		switch itemType {
		case TypeNote:
			max = WriteLimits.NoteMaxChars
		case TypeTask:
			max = WriteLimits.TaskDetailChars
		}
		s, isStr := v.(string)
		if !isStr {
			return nil, inputErr("changes.text must be text")
		}
		text := clean(s)
		if n := jscompat.Len(text); n > max {
			return nil, tooLong("changes.text", max, n)
		}
		if text != deref(item.Text) {
			out = out.Set("text", text)
		}
	}
	if v, has := input.Get("due_date"); has {
		var due *string
		if v != nil {
			d, err := dueDateArg(v, true)
			if err != nil {
				return nil, err
			}
			if d == nil {
				return nil, inputErr("changes.due_date must be a date like 2026-11-20, or null to clear it")
			}
			due = d
		}
		if deref(due) != deref(item.DueDate) || (due == nil) != (item.DueDate == nil) {
			out = out.Set("due_date", nullable(due))
		}
	}
	if v, has := input.Get("done"); has {
		b, isBool := v.(bool)
		if !isBool {
			return nil, inputErr("changes.done must be true or false")
		}
		if b != (item.IsDone != nil && *item.IsDone) {
			out = out.Set("done", b)
		}
	}
	if len(out) == 0 {
		return nil, inputErr("Those changes match the item as it is; nothing to propose")
	}
	return out, nil
}
