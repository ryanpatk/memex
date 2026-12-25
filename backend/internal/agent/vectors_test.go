package agent

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// The transcripts in testdata/vectors.json come from the TypeScript services
// (packages/core/src/agent/goVectors.test.ts); every answer here must be
// byte-identical as JSON.

func loadVectors(t *testing.T) (jscompat.Object, map[string]json.RawMessage) {
	t.Helper()
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	v, err := jscompat.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatal(err)
	}
	return v.(jscompat.Object), raw
}

func get(o jscompat.Object, k string) any { v, _ := o.Get(k); return v }

func mustTime(t *testing.T, s string) time.Time {
	t.Helper()
	ms, ok := dateParse(s)
	if !ok {
		t.Fatalf("bad time %q", s)
	}
	return time.UnixMilli(ms).UTC()
}

func errKind(err error) string {
	var in *InputError
	var nf *NotFoundError
	switch {
	case errors.As(err, &in):
		return "input"
	case errors.As(err, &nf):
		return "not_found"
	}
	return "internal"
}

// check compares one step's answer with the recorded one.
func check(t *testing.T, i int, step jscompat.Object, result O, err error) {
	t.Helper()
	tool := get(step, "tool")
	if want, isErr := step.Get("error"); isErr {
		if err == nil {
			t.Errorf("step %d %v %s: got %s, want error %v: %v", i, tool, jscompat.MustStringify(get(step, "args")), jscompat.MustStringify(result), want, get(step, "message"))
			return
		}
		if errKind(err) != want || err.Error() != get(step, "message") {
			t.Errorf("step %d %v %s: error %s %q, want %v %q", i, tool, jscompat.MustStringify(get(step, "args")), errKind(err), err.Error(), want, get(step, "message"))
		}
		return
	}
	if err != nil {
		t.Errorf("step %d %v %s: error %v", i, tool, jscompat.MustStringify(get(step, "args")), err)
		return
	}
	got, want := jscompat.MustStringify(result), jscompat.MustStringify(get(step, "result"))
	if got != want {
		t.Errorf("step %d %v %s:\n got %s\nwant %s", i, tool, jscompat.MustStringify(get(step, "args")), got, want)
	}
}

func TestReadVectors(t *testing.T) {
	v, raw := loadVectors(t)
	var read struct {
		Now    string        `json:"now"`
		Spaces []SpaceRecord `json:"spaces"`
		Items  []Record      `json:"items"`
	}
	if err := json.Unmarshal(raw["read"], &read); err != nil {
		t.Fatal(err)
	}
	now := mustTime(t, read.Now)
	store := &MemoryStore{Items: read.Items, Spaces: read.Spaces}
	ctx := context.Background()
	steps := get(get(v, "read").(jscompat.Object), "steps").([]any)
	if len(steps) < 80 {
		t.Fatalf("only %d read steps", len(steps))
	}
	for i, s := range steps {
		step := s.(jscompat.Object)
		svc := NewReadService(store, func() time.Time { return now })
		args := get(step, "args").(jscompat.Object)
		var result O
		var err error
		switch get(step, "tool") {
		case "search":
			result, err = svc.Search(ctx, args)
		case "get_item":
			result, err = svc.GetItem(ctx, args)
		case "get_journal":
			result, err = svc.GetJournal(ctx, args)
		case "list_spaces":
			result, err = svc.ListSpaces(ctx, args)
		case "space_overview":
			result, err = svc.SpaceOverview(ctx, args)
		case "get_images":
			result, err = svc.GetImages(ctx, args)
		case "timeline_stats":
			result, err = svc.TimelineStats(ctx, args)
		default:
			t.Fatalf("unknown tool %v", get(step, "tool"))
		}
		check(t, i, step, result, err)
	}
}

// failingFiles wraps a MemoryWriteStore whose FileItem can be made to fail.
type writeVectors struct {
	Now       string         `json:"now"`
	Client    string         `json:"client"`
	TokenID   string         `json:"token_id"`
	Spaces    []SpaceRef     `json:"spaces"`
	Items     []EditableItem `json:"items"`
	SeedLinks []struct {
		ID        string  `json:"id"`
		URL       string  `json:"url"`
		Title     *string `json:"title"`
		CreatedAt string  `json:"created_at"`
	} `json:"seed_links"`
	State json.RawMessage `json:"state"`
}

func TestWriteVectors(t *testing.T) {
	v, raw := loadVectors(t)
	var wv writeVectors
	if err := json.Unmarshal(raw["write"], &wv); err != nil {
		t.Fatal(err)
	}
	store := NewMemoryWriteStore(wv.Spaces, wv.Items, nil)
	capturer := &MemoryCapturer{Store: store}
	for _, l := range wv.SeedLinks {
		capturer.SeedLink(CapturedLink{ID: l.ID, URL: l.URL, Title: l.Title, CreatedAt: l.CreatedAt})
	}
	now := mustTime(t, wv.Now)
	svc := NewWriteService(store, Writer{ClientName: wv.Client, TokenID: wv.TokenID}, capturer, func() time.Time { return now })
	ctx := context.Background()
	steps := get(get(v, "write").(jscompat.Object), "steps").([]any)
	if len(steps) < 80 {
		t.Fatalf("only %d write steps", len(steps))
	}
	for i, s := range steps {
		step := s.(jscompat.Object)
		if op, ok := step.Get("op"); ok {
			switch op {
			case "setKey":
				if fp := Fingerprint("add_jot", stepArgsFor(steps, i)); fp != get(step, "fingerprint") {
					t.Errorf("step %d: fingerprint %s, TypeScript %v", i, fp, get(step, "fingerprint"))
				}
				store.SetKey(wv.Client, get(step, "key").(string), WriteKeyRow{
					Tool: get(step, "key_tool").(string), Fingerprint: get(step, "fingerprint").(string), CreatedAt: get(step, "created_at").(string),
				})
			case "failFileItem":
				store.FailFileItem = get(step, "value").(bool)
			case "touchNoteBeforeWrite":
				id, body, at := get(step, "id").(string), get(step, "body").(string), get(step, "updated_at").(string)
				store.BeforeNextNoteWrite = func() { store.TouchNote(id, body, at) }
			case "fillProposals":
				n, _ := asNumber(get(step, "count"))
				for j := 0; j < int(n); j++ {
					p := &MemoryProposal{Status: ProposalPending}
					p.ClientName, p.TokenID, p.Kind, p.ItemType = wv.Client, wv.TokenID, ProposalEdit, TypeNote
					p.ID = "00000000-0000-4000-a000-" + padNum(j)
					store.Proposals = append(store.Proposals, p)
				}
			default:
				t.Fatalf("unknown op %v", op)
			}
			continue
		}
		args := get(step, "args").(jscompat.Object)
		var result O
		var err error
		switch get(step, "tool") {
		case "add_jot":
			result, err = svc.AddJot(ctx, args)
		case "create_note":
			result, err = svc.CreateNote(ctx, args)
		case "create_task":
			result, err = svc.CreateTask(ctx, args)
		case "save_link":
			result, err = svc.SaveLink(ctx, args)
		case "append_to_note":
			result, err = svc.AppendToNote(ctx, args)
		case "propose_change":
			result, err = svc.ProposeChange(ctx, args)
		default:
			t.Fatalf("unknown tool %v", get(step, "tool"))
		}
		check(t, i, step, result, err)
		if err == nil {
			ref := WriteRef(result)
			want := get(step, "ref")
			if (ref == nil) != (want == nil) || (ref != nil && *ref != want) {
				t.Errorf("step %d: writeRef %v, want %v", i, ref, want)
			}
		}
	}

	// The store ends in the same state: every row, every proposal.
	var wantState, gotState any
	if err := json.Unmarshal(wv.State, &wantState); err != nil {
		t.Fatal(err)
	}
	var proposals []map[string]any
	for _, p := range store.Proposals {
		if len(p.ID) > 24 && p.ID[:24] == "00000000-0000-4000-a000-" {
			continue
		}
		b, _ := json.Marshal(p.NewProposal)
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		m["id"], m["created_at"], m["status"] = p.ID, p.CreatedAt, p.Status
		if raw, err := jscompat.Stringify(p.Changes); err == nil {
			var c any
			_ = json.Unmarshal([]byte(raw), &c)
			m["changes"] = c
		}
		proposals = append(proposals, m)
	}
	b, _ := json.Marshal(map[string]any{"items": store.Items, "proposals": proposals})
	_ = json.Unmarshal(b, &gotState)
	dropNulls(wantState)
	dropNulls(gotState)
	if !reflect.DeepEqual(gotState, wantState) {
		gb, _ := json.Marshal(gotState)
		wb, _ := json.Marshal(wantState)
		t.Errorf("final state differs:\n got %s\nwant %s", gb, wb)
	}
}

// stepArgsFor finds the args of the tool call a setKey step prepares (the next step).
func stepArgsFor(steps []any, i int) jscompat.Object {
	for _, s := range steps[i+1:] {
		if a, ok := s.(jscompat.Object).Get("args"); ok {
			return a.(jscompat.Object)
		}
	}
	return nil
}

func padNum(n int) string {
	s := jscompat.NumberString(float64(n))
	for len(s) < 12 {
		s = "0" + s
	}
	return s
}

// dropNulls removes null members, so an absent field and a null one compare equal.
func dropNulls(v any) {
	switch x := v.(type) {
	case map[string]any:
		for k, e := range x {
			if e == nil {
				delete(x, k)
			} else {
				dropNulls(e)
			}
		}
	case []any:
		for _, e := range x {
			dropNulls(e)
		}
	}
}
