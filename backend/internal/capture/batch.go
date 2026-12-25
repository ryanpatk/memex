package capture

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
)

// Port of capture/batch.ts: a resync's batch, deduped in a few reads and
// inserted in one write, with nothing fetched behind it.

const (
	// MaxBatchItems is MAX_BATCH_ITEMS.
	MaxBatchItems = 25
	// MaxRunItems is MAX_RUN_ITEMS.
	MaxRunItems = 100_000
	runMaxAgeMs = 24 * 60 * 60_000
	int4Min     = -2_147_483_648
	int4Max     = 2_147_483_647
)

// BatchItem is one item of a batch: valid (Input, Position) or an Error.
type BatchItem struct {
	Index    int
	OK       bool
	Position int
	Input    Input
	Error    string
}

// BatchRun is the walk a batch belongs to.
type BatchRun struct {
	StartedAt string `json:"startedAt"`
	OrderBase *int64 `json:"orderBase"`
}

// ParsedBatch is a validated batch body.
type ParsedBatch struct {
	Items []BatchItem
	Run   BatchRun
}

// BatchItemResult is one item's outcome.
type BatchItemResult struct {
	Index      int      `json:"index"`
	Status     string   `json:"status"`
	ID         string   `json:"id,omitempty"`
	URL        string   `json:"url,omitempty"`
	ListsAdded []string `json:"listsAdded,omitempty"`
	Error      string   `json:"error,omitempty"`
}

// BatchResult is captureBatch's answer.
type BatchResult struct {
	Inserted int               `json:"inserted"`
	Skipped  int               `json:"skipped"`
	Errors   int               `json:"errors"`
	Results  []BatchItemResult `json:"results"`
	Run      BatchRun          `json:"run"`
}

// ParseCaptureBatch is parseCaptureBatch; err non-empty when the envelope fails.
func ParseCaptureBatch(body any, opts ParseOptions) (ParsedBatch, string) {
	b, ok := body.(map[string]any)
	if !ok {
		return ParsedBatch{}, "Body must be a JSON object"
	}
	items, ok := b["items"].([]any)
	if !ok {
		return ParsedBatch{}, "items must be an array"
	}
	if len(items) == 0 {
		return ParsedBatch{}, "items is empty"
	}
	if len(items) > MaxBatchItems {
		return ParsedBatch{}, "At most " + strconv.Itoa(MaxBatchItems) + " items per batch"
	}
	now := opts.Now
	if now == 0 {
		now = time.Now().UnixMilli()
	}
	rawRun, ok := b["run"].(map[string]any)
	if !ok {
		rawRun = map[string]any{}
	}
	started := ParseSavedAt(rawRun["startedAt"], now, "")
	startedMs := now
	if started.Err == "" && started.Value != nil {
		if ms, ok := parseISOms(*started.Value); ok && now-ms <= runMaxAgeMs {
			startedMs = ms
		}
	}
	run := BatchRun{StartedAt: jscompat.ISOms(startedMs)}
	if rawRun["orderBase"] != nil {
		n, ok := isInt(rawRun["orderBase"])
		if !ok || n < int4Min || n > int4Max-MaxRunItems {
			return ParsedBatch{}, "run.orderBase must be an integer"
		}
		base := int64(n)
		run.OrderBase = &base
	}

	opts.Now = now
	out := make([]BatchItem, len(items))
	for index, raw := range items {
		if r, ok := raw.(map[string]any); ok {
			tagIDs, isArr := r["tagIds"].([]any)
			if r["spaceId"] != nil || (isArr && len(tagIDs) > 0) {
				out[index] = BatchItem{Index: index, Error: "spaceId and tagIds are not accepted in a batch"}
				continue
			}
			if r["position"] != nil {
				n, ok := isInt(r["position"])
				if !ok || n < 0 || n >= MaxRunItems {
					out[index] = BatchItem{Index: index, Error: "position must be an integer from 0 to " + strconv.Itoa(MaxRunItems-1)}
					continue
				}
			}
		}
		in, perr := ParseCaptureInput(raw, opts)
		if perr != "" {
			out[index] = BatchItem{Index: index, Error: perr}
			continue
		}
		position := index
		if r, ok := raw.(map[string]any); ok && r["position"] != nil {
			n, _ := isInt(r["position"])
			position = int(n)
		}
		out[index] = BatchItem{Index: index, OK: true, Position: position, Input: in}
	}
	return ParsedBatch{Items: out, Run: run}, ""
}

// UndatedCreatedAt is undatedCreatedAt.
func UndatedCreatedAt(startedAt string, position int) string {
	ms, _ := parseISOms(startedAt)
	return jscompat.ISOms(ms - int64(position))
}

func newBatchRow(item BatchItem, match LinkMatch, run BatchRun) NewLink {
	in := item.Input
	known := KnownContentOf(in)
	at := ResyncCreatedAt(CaptureDates{PostedAt: in.PostedAt, PlatformSavedAt: in.PlatformSavedAt}, UndatedCreatedAt(run.StartedAt, item.Position))
	var title *string
	if in.Title != nil {
		title = optStr(jscompat.Trim(DecodeHTMLEntities(*in.Title)))
	}
	identified := IdentifySource(in.URL)
	preview := in.Image
	if preview == nil {
		preview = identified.FallbackImage
	}
	row := NewLink{
		URL:             in.URL,
		Title:           title,
		Description:     in.Description,
		FaviconURL:      in.Favicon,
		PreviewImageURL: preview,
		Source:          in.Source,
		SourceID:        in.SourceID,
		Lists:           in.Lists,
		CapturedBy:      in.CapturedBy,
		CapturedClient:  in.Client,
		URLKey:          match.URLKey,
		CreatedAt:       parseISOTime(at),
	}
	if known.Text != "" {
		text := known.Text
		row.HasContent = true
		row.Excerpt = &text
		row.ContentMeta = KnownContentMeta(in.URL, known)
		row.ContentStatus = strPtr(ContentDone)
	}
	if in.PostedAt != nil {
		row.PostedAt = parseISOTime(*in.PostedAt)
	}
	if in.PlatformSavedAt != nil {
		row.PlatformSavedAt = parseISOTime(*in.PlatformSavedAt)
	}
	return row
}

// pendingLink is a row about to be inserted, as a Link, so a repeat inside the batch is caught.
func pendingLink(row NewLink, index int) Link {
	l := Link{ID: "pending-" + strconv.Itoa(index), URL: row.URL, Source: &row.Source, SourceID: row.SourceID, URLKey: row.URLKey, Lists: row.Lists}
	if row.CreatedAt != nil {
		l.CreatedAt = pgjson.At(*row.CreatedAt)
	}
	return l
}

// CaptureBatch is captureBatch.
func CaptureBatch(ctx context.Context, store Store, batch ParsedBatch) (BatchResult, error) {
	var valid []BatchItem
	for _, it := range batch.Items {
		if it.OK {
			valid = append(valid, it)
		}
	}
	matches := make([]LinkMatch, len(valid))
	for i, it := range valid {
		matches[i] = LinkMatchFor(it.Input.URL)
	}
	var candidates []Link
	if len(valid) > 0 {
		var err error
		if candidates, err = store.FindCandidatesMany(ctx, matches); err != nil {
			return BatchResult{}, err
		}
	}

	type insert struct {
		item BatchItem
		row  NewLink
	}
	type listUpdate struct {
		link  Link
		lists []string
	}
	var toInsert []insert
	var pending []Link
	updates := map[string]*listUpdate{}
	var updateOrder []string
	byIndex := map[int]BatchItemResult{}

	for i, item := range valid {
		match := matches[i]
		if found := PickMatch(candidates, match); found != nil {
			entry, ok := updates[found.ID]
			if !ok {
				entry = &listUpdate{link: *found, lists: append([]string{}, found.Lists...)}
				updates[found.ID] = entry
				updateOrder = append(updateOrder, found.ID)
			}
			var added []string
			for _, l := range item.Input.Lists {
				if !contains(entry.lists, l) {
					added = append(added, l)
				}
			}
			entry.lists = append(entry.lists, added...)
			byIndex[item.Index] = BatchItemResult{Index: item.Index, Status: "skipped", ID: found.ID, URL: found.URL, ListsAdded: added}
			continue
		}
		if twin := PickMatch(pending, match); twin != nil {
			byIndex[item.Index] = BatchItemResult{Index: item.Index, Status: "skipped", URL: twin.URL, Error: "Repeated in this batch"}
			continue
		}
		row := newBatchRow(item, match, batch.Run)
		pending = append(pending, pendingLink(row, item.Index))
		toInsert = append(toInsert, insert{item: item, row: row})
	}

	orderBase := batch.Run.OrderBase
	if len(toInsert) > 0 {
		if orderBase == nil {
			top, err := store.TopOrderIndex(ctx)
			if err != nil {
				return BatchResult{}, err
			}
			base := top - 1 - MaxRunItems
			if base < int4Min {
				base = int4Min
			}
			orderBase = &base
		}
		rows := make([]NewLink, len(toInsert))
		for i, ins := range toInsert {
			r := ins.row
			idx := *orderBase + int64(ins.item.Position)
			r.OrderIndex = &idx
			rows[i] = r
		}
		inserted, err := insertAll(ctx, store, rows)
		if err != nil {
			return BatchResult{}, err
		}
		for i, ins := range toInsert {
			got := inserted[i]
			switch {
			case got.link != nil:
				byIndex[ins.item.Index] = BatchItemResult{Index: ins.item.Index, Status: "inserted", ID: got.link.ID, URL: got.link.URL}
			case got.existing != nil:
				byIndex[ins.item.Index] = BatchItemResult{Index: ins.item.Index, Status: "skipped", ID: got.existing.ID, URL: got.existing.URL}
			default:
				byIndex[ins.item.Index] = BatchItemResult{Index: ins.item.Index, Status: "error", Error: "Couldn’t save this item"}
			}
		}
	}

	for _, id := range updateOrder {
		u := updates[id]
		if len(u.lists) != len(u.link.Lists) {
			if err := store.SetLists(ctx, id, u.lists); err != nil {
				return BatchResult{}, err
			}
		}
	}

	res := BatchResult{Results: []BatchItemResult{}, Run: BatchRun{StartedAt: batch.Run.StartedAt, OrderBase: orderBase}}
	for _, item := range batch.Items {
		r := BatchItemResult{Index: item.Index, Status: "error", Error: item.Error}
		if item.OK {
			r = byIndex[item.Index]
		}
		res.Results = append(res.Results, r)
		switch r.Status {
		case "inserted":
			res.Inserted++
		case "skipped":
			res.Skipped++
		case "error":
			res.Errors++
		}
	}
	return res, nil
}

type inserted struct {
	link     *Link
	existing *Link
}

func insertAll(ctx context.Context, store Store, rows []NewLink) ([]inserted, error) {
	one := func(row NewLink) (inserted, error) {
		links, err := store.InsertLinks(ctx, []NewLink{row})
		if err == nil {
			if len(links) == 0 {
				return inserted{}, nil
			}
			return inserted{link: &links[0]}, nil
		}
		if !errors.Is(err, ErrConflict) {
			return inserted{}, err
		}
		match := LinkMatchFor(row.URL)
		candidates, ferr := store.FindCandidates(ctx, match)
		if ferr != nil {
			return inserted{}, ferr
		}
		if winner := PickMatch(candidates, match); winner != nil {
			return inserted{existing: winner}, nil
		}
		return inserted{}, nil
	}
	links, err := store.InsertLinks(ctx, rows)
	if err != nil {
		if !errors.Is(err, ErrConflict) {
			return nil, err
		}
		out := make([]inserted, len(rows))
		for i, row := range rows {
			if out[i], err = one(row); err != nil {
				return nil, err
			}
		}
		return out, nil
	}
	out := make([]inserted, len(rows))
	for i, row := range rows {
		for j := range links {
			if links[j].URL == row.URL && eqPtr(links[j].SourceID, row.SourceID) {
				l := links[j]
				out[i] = inserted{link: &l}
				break
			}
		}
	}
	return out, nil
}
