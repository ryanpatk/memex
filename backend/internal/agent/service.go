package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Args are a tool call's arguments as parsed JSON (jscompat.Parse), so key
// presence and order are what the agent sent.
type Args = jscompat.Object

// O is a shorthand for an ordered result object.
type O = jscompat.Object

func arg(a Args, k string) (any, bool) { return a.Get(k) }

// absent is `value === undefined || value === null` (and, where TS also
// checks it, the empty string).
func absent(v any, ok bool) bool { return !ok || v == nil }

func absentOrEmpty(v any, ok bool) bool {
	if absent(v, ok) {
		return true
	}
	s, isStr := v.(string)
	return isStr && s == ""
}

// asNumber reads a JSON number argument.
func asNumber(v any) (float64, bool) {
	switch n := v.(type) {
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	}
	return 0, false
}

// ── argument checks ────────────────────────────────────────────────────────

func limitArg(a Args, fallback, max int) (int, error) {
	v, ok := arg(a, "limit")
	if absent(v, ok) {
		return fallback, nil
	}
	f, isNum := asNumber(v)
	if !isNum || f != math.Trunc(f) || f < 1 || math.IsInf(f, 0) {
		return 0, inputErr(fmt.Sprintf("limit must be a whole number from 1 to %d", max))
	}
	if f > float64(max) {
		return max, nil
	}
	return int(f), nil
}

func typesArg(a Args) ([]string, error) {
	v, ok := arg(a, "types")
	if absent(v, ok) {
		return slices.Clone(ItemTypes), nil
	}
	list, isList := v.([]any)
	if isList {
		for _, t := range list {
			if !IsItemType(t) {
				isList = false
				break
			}
		}
	}
	if !isList {
		return nil, inputErr("types must be a list of " + strings.Join(ItemTypes, ", "))
	}
	if len(list) == 0 {
		return slices.Clone(ItemTypes), nil
	}
	out := []string{}
	for _, t := range ItemTypes {
		for _, w := range list {
			if w == t {
				out = append(out, t)
				break
			}
		}
	}
	return out, nil
}

func timeZoneArg(a Args) (string, error) {
	v, ok := arg(a, "timezone")
	if absentOrEmpty(v, ok) {
		return "UTC", nil
	}
	if !IsTimeZone(v) {
		return "", inputErr(`timezone must be an IANA name like "UTC" or "America/New_York"`)
	}
	return v.(string), nil
}

func dayArg(a Args, name string) (*string, error) {
	v, ok := arg(a, name)
	if absentOrEmpty(v, ok) {
		return nil, nil
	}
	if !IsDay(v) {
		return nil, inputErr(name + " must be a date like 2026-11-01")
	}
	s := v.(string)
	return &s, nil
}

func cursorArg(a Args) (*PageKey, error) {
	v, ok := arg(a, "cursor")
	if absentOrEmpty(v, ok) {
		return nil, nil
	}
	var key *PageKey
	if s, isStr := v.(string); isStr {
		key = DecodeCursor(s)
	}
	if key == nil {
		return nil, inputErr("cursor is not one this server issued; drop it to start from the beginning")
	}
	return key, nil
}

func spaceIDArg(a Args) (*string, error) {
	v, ok := arg(a, "space_id")
	if absentOrEmpty(v, ok) {
		return nil, nil
	}
	s, isUUID := isUUIDValue(v)
	if !isUUID {
		return nil, inputErr("space_id must be a space id from list_spaces")
	}
	s = strings.ToLower(s)
	return &s, nil
}

func instant(ms int64) string {
	c, _ := CanonicalTimestamp(jscompat.ISOms(ms))
	return c
}

// ── shaping ────────────────────────────────────────────────────────────────

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func nullable(p *string) any {
	if p == nil {
		return nil
	}
	return *p
}

func titleOf(r Record) string {
	T := Limits.TitleChars
	switch r.Type {
	case TypeLink:
		decoded := ""
		if r.Title != nil && *r.Title != "" {
			decoded = jscompat.Trim(decodeHTMLEntities(*r.Title))
		}
		if decoded == "" && r.URL != nil && *r.URL != "" {
			decoded = hostOf(*r.URL)
		}
		if decoded == "" {
			decoded = "Untitled link"
		}
		return Clip(decoded, T)
	case TypeNote:
		return Clip(noteDisplayTitle(r.Title, deref(r.Text)), T)
	case TypeTask:
		t := ""
		if r.Title != nil {
			t = jscompat.Trim(*r.Title)
		}
		if t == "" {
			t = "Untitled task"
		}
		return Clip(t, T)
	}
	line := FirstLine(deref(r.Text))
	if line == "" {
		line = "Empty jot"
	}
	return Clip(line, 80)
}

func excerptOf(r Record, title string) any {
	if r.Text == nil {
		return nil
	}
	raw := *r.Text
	if r.Type == TypeLink && raw != "" {
		raw = decodeHTMLEntities(raw)
	}
	text := jscompat.Trim(raw)
	if text == "" {
		return nil
	}
	E := Limits.ExcerptChars
	if r.Type == TypeNote {
		if ex := markdownExcerpt(text, E); ex != "" {
			return ex
		}
		return nil
	}
	if r.Type == TypeJot && text == title {
		return nil
	}
	return Clip(jscompat.CollapseSpace(text), E)
}

// contentOf: a link's fetched text and who wrote it; max < 0 keeps it whole.
func contentOf(r Record, max int) jscompat.Object {
	if r.Type != TypeLink || r.Excerpt == nil || *r.Excerpt == "" {
		return nil
	}
	text := jscompat.Trim(decodeHTMLEntities(*r.Excerpt))
	if text == "" {
		return nil
	}
	meta := parseContentMeta(r.ContentMeta)
	cut := max >= 0 && jscompat.Len(text) > max
	if cut {
		text = Clip(text, max)
	}
	c := O{{K: "text", V: text}, {K: "text_truncated", V: cut}}
	if meta != nil {
		if meta.Kind != "" {
			c = c.Set("kind", meta.Kind)
		}
		if meta.Source != "" {
			c = c.Set("source", meta.Source)
		}
		if meta.Author != nil && meta.Author.Name != "" {
			c = c.Set("author_name", meta.Author.Name)
		}
		if meta.Author != nil {
			if h, ok := normalizeHandle(meta.Author.Handle); ok {
				c = c.Set("author_handle", h)
			}
		}
		if meta.Quoted != nil && meta.Quoted.Text != "" {
			c = c.Set("quoted_text", meta.Quoted.Text)
		}
		if meta.Quoted != nil {
			if h, ok := normalizeHandle(meta.Quoted.AuthorHandle); ok {
				c = c.Set("quoted_author_handle", h)
			}
		}
	}
	return c
}

func imagesOf(r Record) []Image {
	out := []Image{}
	preview := ""
	if r.Type == TypeLink && r.PreviewImageURL != nil {
		if u, ok := captureHTTPURL(*r.PreviewImageURL); ok {
			preview = u
			out = append(out, Image{URL: u, Kind: "preview"})
		}
	}
	for _, img := range MarkdownImages(r.Text, ImageLimits.PerItem) {
		if img.URL != preview {
			out = append(out, img)
		}
	}
	if len(out) > ImageLimits.PerItem+1 {
		out = out[:ImageLimits.PerItem+1]
	}
	return out
}

// ── the service ────────────────────────────────────────────────────────────

// ReadService is createAgentReadService: the read tools over one user's store.
type ReadService struct {
	store  ReadStore
	now    func() time.Time
	spaces []SpaceRecord
	loaded bool
}

// NewReadService builds a read service; now defaults to time.Now.
func NewReadService(store ReadStore, now func() time.Time) *ReadService {
	if now == nil {
		now = time.Now
	}
	return &ReadService{store: store, now: now}
}

func (s *ReadService) listSpaces(ctx context.Context) ([]SpaceRecord, error) {
	if !s.loaded {
		sp, err := s.store.ListSpaces(ctx)
		if err != nil {
			return nil, err
		}
		s.spaces, s.loaded = sp, true
	}
	return s.spaces, nil
}

type spaceNames struct {
	names map[string]string
}

func (s *ReadService) spaceNames(ctx context.Context) (spaceNames, error) {
	sp, err := s.listSpaces(ctx)
	if err != nil {
		return spaceNames{}, err
	}
	m := make(map[string]string, len(sp))
	for _, x := range sp {
		m[x.ID] = x.Name
	}
	return spaceNames{m}, nil
}

func (s *ReadService) requireSpace(ctx context.Context, id string) (SpaceRecord, error) {
	sp, err := s.listSpaces(ctx)
	if err != nil {
		return SpaceRecord{}, err
	}
	for _, x := range sp {
		if x.ID == id {
			return x, nil
		}
	}
	return SpaceRecord{}, notFoundErr("No space with that id (list_spaces shows them)")
}

func summarize(r Record, names spaceNames, contentMax int) O {
	title := titleOf(r)
	spaces := []any{}
	for _, id := range r.SpaceIDs {
		if name, ok := names.names[id]; ok {
			spaces = append(spaces, O{{K: "id", V: id}, {K: "name", V: name}})
		}
	}
	tags := r.TagNames
	if tags == nil {
		tags = []string{}
	}
	if len(tags) > 20 {
		tags = tags[:20]
	}
	item := O{
		{K: "type", V: r.Type},
		{K: "id", V: r.ID},
		{K: "title", V: title},
		{K: "excerpt", V: excerptOf(r, title)},
		{K: "spaces", V: spaces},
		{K: "tags", V: tags},
		{K: "created_at", V: r.CreatedAt},
		{K: "updated_at", V: r.UpdatedAt},
	}
	if r.Type == TypeLink {
		item = item.Set("url", nullable(r.URL))
		item = item.Set("source", sourceKeyOf(deref(r.URL), r.Source))
		if c := contentOf(r, contentMax); c != nil {
			item = item.Set("content", c)
		}
	}
	if r.Type == TypeTask {
		item = item.Set("done", r.IsDone != nil && *r.IsDone)
		item = item.Set("due_date", nullable(r.DueDate))
	}
	return item
}

type scanOpts struct {
	types     []string
	base      ItemQuery
	direction string
	after     *PageKey
	limit     int
	keep      func(Record) bool
}

type typeScan struct {
	matched  []Record
	frontier *PageKey
}

// scanPage is one page of the merged scan over types (see service.ts).
func (s *ReadService) scanPage(ctx context.Context, o scanOpts) ([]Record, *PageKey, error) {
	per := make([]typeScan, 0, len(o.types))
	for _, t := range o.types {
		var ts typeScan
		after := o.after
		batch := o.limit + 1
		scans := 1
		if o.keep != nil {
			batch, scans = Limits.ScanBatch, Limits.MaxScans
		}
		finished := false
		for scan := 0; scan < scans; scan++ {
			q := o.base
			q.Type, q.After, q.Limit, q.Direction = t, after, batch, o.direction
			q.Terms = slices.Clone(o.base.Terms)
			rows, err := s.store.ListItems(ctx, q)
			if err != nil {
				return nil, nil, err
			}
			for _, row := range rows {
				if o.keep == nil || o.keep(row) {
					ts.matched = append(ts.matched, row)
				}
			}
			if len(rows) < batch {
				finished = true
				break
			}
			k := KeyOf(rows[len(rows)-1])
			after = &k
			if len(ts.matched) > o.limit {
				break
			}
		}
		if !finished {
			ts.frontier = after
		}
		per = append(per, ts)
	}
	var frontier *PageKey
	for _, t := range per {
		if t.frontier != nil && (frontier == nil || CompareInScan(*t.frontier, *frontier, o.direction) < 0) {
			frontier = t.frontier
		}
	}
	var eligible []Record
	for _, t := range per {
		for _, r := range t.matched {
			if frontier == nil || CompareInScan(KeyOf(r), *frontier, o.direction) <= 0 {
				eligible = append(eligible, r)
			}
		}
	}
	sort.SliceStable(eligible, func(i, j int) bool {
		return CompareInScan(KeyOf(eligible[i]), KeyOf(eligible[j]), o.direction) < 0
	})
	records := eligible
	if len(records) > o.limit {
		records = records[:o.limit]
	}
	next := frontier
	if len(eligible) > o.limit {
		k := KeyOf(records[len(records)-1])
		next = &k
	}
	return records, next, nil
}

func dayRange(from, to *string, tz string) (*string, *string) {
	var f, t *string
	if from != nil {
		v := instant(DayStartMS(*from, tz))
		f = &v
	}
	if to != nil {
		v := instant(DayStartMS(AddDays(*to, 1), tz))
		t = &v
	}
	return f, t
}

func cursorOut(k *PageKey) any {
	if k == nil {
		return nil
	}
	return EncodeCursor(*k)
}

func summaries(records []Record, names spaceNames) []any {
	out := []any{}
	for _, r := range records {
		out = append(out, summarize(r, names, Limits.ContentChars))
	}
	return out
}

// Search is search: text search over every type, newest first.
func (s *ReadService) Search(ctx context.Context, a Args) (O, error) {
	qv, _ := arg(a, "query")
	query, isStr := qv.(string)
	if !isStr {
		return nil, inputErr("query is required")
	}
	terms := SearchTerms(query)
	if len(terms) == 0 {
		return nil, inputErr("query needs at least one word")
	}
	var source *string
	if sv, ok := arg(a, "source"); !absent(sv, ok) {
		str, _ := sv.(string)
		if !slices.Contains(Sources, str) || !isString(sv) {
			return nil, inputErr("source must be one of " + strings.Join(Sources, ", "))
		}
		source = &str
	}
	types, err := typesArg(a)
	if err != nil {
		return nil, err
	}
	if source != nil {
		types = slices.DeleteFunc(types, func(t string) bool { return t != TypeLink })
	}
	spaceID, err := spaceIDArg(a)
	if err != nil {
		return nil, err
	}
	if spaceID != nil {
		if _, err := s.requireSpace(ctx, *spaceID); err != nil {
			return nil, err
		}
	}
	tz, err := timeZoneArg(a)
	if err != nil {
		return nil, err
	}
	from, err := dayArg(a, "from")
	if err != nil {
		return nil, err
	}
	to, err := dayArg(a, "to")
	if err != nil {
		return nil, err
	}
	if from != nil && to != nil && *from > *to {
		return nil, inputErr("from must not be after to")
	}
	limit, err := limitArg(a, Limits.PageDefault, Limits.PageMax)
	if err != nil {
		return nil, err
	}
	after, err := cursorArg(a)
	if err != nil {
		return nil, err
	}
	names, err := s.spaceNames(ctx)
	if err != nil {
		return nil, err
	}
	var records []Record
	var next *PageKey
	if len(types) > 0 {
		f, t := dayRange(from, to, tz)
		var keep func(Record) bool
		if source != nil {
			want := *source
			keep = func(r Record) bool { return sourceKeyOf(deref(r.URL), r.Source) == want }
		}
		records, next, err = s.scanPage(ctx, scanOpts{
			types:     types,
			base:      ItemQuery{Terms: terms, SpaceID: spaceID, Source: source, From: f, To: t},
			direction: Desc, after: after, limit: limit, keep: keep,
		})
		if err != nil {
			return nil, err
		}
	}
	return O{{K: "terms", V: terms}, {K: "items", V: summaries(records, names)}, {K: "next_cursor", V: cursorOut(next)}}, nil
}

func isString(v any) bool { _, ok := v.(string); return ok }

func itemTypeAndID(a Args) (string, string, error) {
	tv, _ := arg(a, "type")
	if !IsItemType(tv) {
		return "", "", inputErr("type must be one of " + strings.Join(ItemTypes, ", "))
	}
	idv, _ := arg(a, "id")
	id, ok := isUUIDValue(idv)
	if !ok {
		return "", "", inputErr("id must be an item id from another tool")
	}
	return tv.(string), strings.ToLower(id), nil
}

// GetItem is getItem: one item in full (note bodies capped at FullTextChars).
func (s *ReadService) GetItem(ctx context.Context, a Args) (O, error) {
	t, id, err := itemTypeAndID(a)
	if err != nil {
		return nil, err
	}
	record, err := s.store.GetItem(ctx, t, id)
	if err != nil {
		return nil, err
	}
	names, err := s.spaceNames(ctx)
	if err != nil {
		return nil, err
	}
	if record == nil {
		return nil, notFoundErr("No " + t + " with that id")
	}
	var text any
	length, truncated := 0, false
	if record.Text != nil {
		txt := *record.Text
		if record.Type == TypeLink && txt != "" {
			txt = decodeHTMLEntities(txt)
		}
		length = jscompat.Len(txt)
		max := Limits.FullTextChars
		truncated = txt != "" && length > max
		if truncated {
			txt = jscompat.Slice(txt, max)
		}
		text = txt
	}
	d := summarize(*record, names, -1)
	d = d.Set("text", text).Set("text_length", length).Set("text_truncated", truncated)
	d = d.Set("captured_by", nullable(record.CapturedBy)).Set("captured_client", nullable(record.CapturedClient))
	if record.Type == TypeLink {
		lists := record.Lists
		if lists == nil {
			lists = []string{}
		}
		d = d.Set("source_id", nullable(record.SourceID)).Set("lists", lists).Set("preview_image_url", nullable(record.PreviewImageURL))
	}
	return d, nil
}

// GetJournal is getJournal: a range of days, oldest first, grouped by day.
func (s *ReadService) GetJournal(ctx context.Context, a Args) (O, error) {
	tz, err := timeZoneArg(a)
	if err != nil {
		return nil, err
	}
	from, err := dayArg(a, "from")
	if err != nil {
		return nil, err
	}
	if from == nil {
		return nil, inputErr("from is required (a date like 2026-11-01)")
	}
	to, err := dayArg(a, "to")
	if err != nil {
		return nil, err
	}
	if to == nil {
		to = from
	}
	if *from > *to {
		return nil, inputErr("from must not be after to")
	}
	if DaySpan(*from, *to) > Limits.JournalRangeDays {
		return nil, inputErr(fmt.Sprintf("A journal range can cover at most %d days", Limits.JournalRangeDays))
	}
	types, err := typesArg(a)
	if err != nil {
		return nil, err
	}
	spaceID, err := spaceIDArg(a)
	if err != nil {
		return nil, err
	}
	if spaceID != nil {
		if _, err := s.requireSpace(ctx, *spaceID); err != nil {
			return nil, err
		}
	}
	limit, err := limitArg(a, Limits.JournalPageDefault, Limits.JournalPageMax)
	if err != nil {
		return nil, err
	}
	after, err := cursorArg(a)
	if err != nil {
		return nil, err
	}
	names, err := s.spaceNames(ctx)
	if err != nil {
		return nil, err
	}
	f, t := dayRange(from, to, tz)
	records, next, err := s.scanPage(ctx, scanOpts{
		types: types, base: ItemQuery{Terms: []string{}, SpaceID: spaceID, From: f, To: t},
		direction: Asc, after: after, limit: limit,
	})
	if err != nil {
		return nil, err
	}
	days := []any{}
	var cur O
	var curItems []any
	flush := func() {
		if cur != nil {
			days = append(days, cur.Set("items", curItems))
		}
	}
	lastDate := ""
	for _, r := range records {
		date := DayOfString(r.CreatedAt, tz)
		if cur == nil || lastDate != date {
			flush()
			cur, curItems, lastDate = O{{K: "date", V: date}, {K: "items", V: nil}}, []any{}, date
		}
		curItems = append(curItems, summarize(r, names, Limits.ContentChars))
	}
	flush()
	return O{{K: "from", V: *from}, {K: "to", V: *to}, {K: "timezone", V: tz}, {K: "days", V: days}, {K: "next_cursor", V: cursorOut(next)}}, nil
}

// ListSpaces is listSpaces: every space with how much is filed in it.
func (s *ReadService) ListSpaces(ctx context.Context, _ Args) (O, error) {
	list, err := s.listSpaces(ctx)
	if err != nil {
		return nil, err
	}
	out := []any{}
	for _, sp := range list {
		out = append(out, O{{K: "id", V: sp.ID}, {K: "name", V: sp.Name}, {K: "created_at", V: sp.CreatedAt}, {K: "counts", V: sp.Counts}, {K: "total", V: sp.Counts.total()}})
	}
	return O{{K: "spaces", V: out}}, nil
}

// SpaceOverview is spaceOverview: counts and the most recent items, newest first.
func (s *ReadService) SpaceOverview(ctx context.Context, a Args) (O, error) {
	spaceID, err := spaceIDArg(a)
	if err != nil {
		return nil, err
	}
	if spaceID == nil {
		return nil, inputErr("space_id is required")
	}
	space, err := s.requireSpace(ctx, *spaceID)
	if err != nil {
		return nil, err
	}
	limit, err := limitArg(a, 10, Limits.RecentMax)
	if err != nil {
		return nil, err
	}
	after, err := cursorArg(a)
	if err != nil {
		return nil, err
	}
	names, err := s.spaceNames(ctx)
	if err != nil {
		return nil, err
	}
	records, next, err := s.scanPage(ctx, scanOpts{
		types: slices.Clone(ItemTypes), base: ItemQuery{Terms: []string{}, SpaceID: spaceID},
		direction: Desc, after: after, limit: limit,
	})
	if err != nil {
		return nil, err
	}
	return O{
		{K: "space", V: O{{K: "id", V: space.ID}, {K: "name", V: space.Name}, {K: "created_at", V: space.CreatedAt}}},
		{K: "counts", V: space.Counts},
		{K: "total", V: space.Counts.total()},
		{K: "recent", V: summaries(records, names)},
		{K: "next_cursor", V: cursorOut(next)},
	}, nil
}

func itemImages(r Record, names spaceNames) O {
	return O{
		{K: "item", V: O{{K: "type", V: r.Type}, {K: "id", V: r.ID}, {K: "title", V: titleOf(r)}}},
		{K: "images", V: imagesOf(r)},
	}
}

// GetImages is getImages: pictures as URLs, for one item or a space.
func (s *ReadService) GetImages(ctx context.Context, a Args) (O, error) {
	_, hasType := arg(a, "type")
	_, hasID := arg(a, "id")
	hasItem := hasType || hasID
	spaceID, err := spaceIDArg(a)
	if err != nil {
		return nil, err
	}
	if hasItem == (spaceID != nil) {
		return nil, inputErr("Pass either type and id (one item) or space_id (a space), not both")
	}
	names, err := s.spaceNames(ctx)
	if err != nil {
		return nil, err
	}
	if hasItem {
		if cv, ok := arg(a, "cursor"); ok && truthy(cv) {
			return nil, inputErr("cursor only applies to space_id")
		}
		t, id, err := itemTypeAndID(a)
		if err != nil {
			return nil, err
		}
		record, err := s.store.GetItem(ctx, t, id)
		if err != nil {
			return nil, err
		}
		if record == nil {
			return nil, notFoundErr("No " + t + " with that id")
		}
		items := []any{}
		if len(imagesOf(*record)) > 0 {
			items = append(items, itemImages(*record, names))
		}
		return O{{K: "items", V: items}, {K: "next_cursor", V: nil}}, nil
	}
	if _, err := s.requireSpace(ctx, *spaceID); err != nil {
		return nil, err
	}
	limit, err := limitArg(a, ImageLimits.PageDefault, ImageLimits.PageMax)
	if err != nil {
		return nil, err
	}
	after, err := cursorArg(a)
	if err != nil {
		return nil, err
	}
	records, next, err := s.scanPage(ctx, scanOpts{
		types: slices.Clone(ItemTypes), base: ItemQuery{Terms: []string{}, SpaceID: spaceID},
		direction: Desc, after: after, limit: limit,
		keep: func(r Record) bool { return len(imagesOf(r)) > 0 },
	})
	if err != nil {
		return nil, err
	}
	items := []any{}
	for _, r := range records {
		items = append(items, itemImages(r, names))
	}
	return O{{K: "items", V: items}, {K: "next_cursor", V: cursorOut(next)}}, nil
}

// truthy is JavaScript truthiness for a JSON value.
func truthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case json.Number:
		f, _ := x.Float64()
		return f != 0
	case float64:
		return x != 0 && !math.IsNaN(x)
	case int:
		return x != 0
	}
	return true
}

// TimelineStats is timelineStats: counts over time by day/week/month, type, source and space.
func (s *ReadService) TimelineStats(ctx context.Context, a Args) (O, error) {
	tz, err := timeZoneArg(a)
	if err != nil {
		return nil, err
	}
	toP, err := dayArg(a, "to")
	if err != nil {
		return nil, err
	}
	to := DayOf(s.now().UnixMilli(), tz)
	if toP != nil {
		to = *toP
	}
	fromP, err := dayArg(a, "from")
	if err != nil {
		return nil, err
	}
	from := AddDays(to, -29)
	if fromP != nil {
		from = *fromP
	}
	if from > to {
		return nil, inputErr("from must not be after to")
	}
	span := DaySpan(from, to)
	if span > Limits.StatsRangeDays {
		return nil, inputErr(fmt.Sprintf("A stats range can cover at most %d days", Limits.StatsRangeDays))
	}
	var bucket any
	bv, ok := arg(a, "bucket")
	if absent(bv, ok) {
		switch {
		case span <= 92:
			bucket = "day"
		case span <= 366:
			bucket = "week"
		default:
			bucket = "month"
		}
	} else {
		bucket = bv
	}
	b, _ := bucket.(string)
	if b != "day" && b != "week" && b != "month" {
		return nil, inputErr("bucket must be day, week or month")
	}
	if b == "day" && span > Limits.StatsDayBuckets {
		return nil, inputErr(fmt.Sprintf(`Use bucket "week" or "month" for ranges over %d days`, Limits.StatsDayBuckets))
	}
	spaceID, err := spaceIDArg(a)
	if err != nil {
		return nil, err
	}
	if spaceID != nil {
		if _, err := s.requireSpace(ctx, *spaceID); err != nil {
			return nil, err
		}
	}
	rf, rt := dayRange(&from, &to, tz)
	cap := Limits.StatsRowsPerType
	names, err := s.spaceNames(ctx)
	if err != nil {
		return nil, err
	}
	perType := make([][]ActivityRecord, len(ItemTypes))
	for i, t := range ItemTypes {
		rows, err := s.store.Activity(ctx, ActivityQuery{Type: t, From: *rf, To: *rt, SpaceID: spaceID, Limit: cap})
		if err != nil {
			return nil, err
		}
		perType[i] = rows
	}
	type bucketRow struct {
		start  string
		counts Counts
	}
	var buckets []*bucketRow
	index := map[string]*bucketRow{}
	for day := BucketStart(from, b); day <= to; {
		if old, seen := index[day]; seen {
			old.counts = Counts{}
		} else {
			row := &bucketRow{start: day}
			buckets = append(buckets, row)
			index[day] = row
		}
		switch b {
		case "day":
			day = AddDays(day, 1)
		case "week":
			day = AddDays(day, 7)
		default:
			day = BucketStart(AddDays(day, 31), "month")
		}
	}
	var totals Counts
	bySource := map[string]int{"x": 0, "pinterest": 0, "youtube": 0, "web": 0}
	var spaceOrder []string
	bySpace := map[string]int{}
	truncated := []string{}
	for i, t := range ItemTypes {
		rows := perType[i]
		if len(rows) >= cap {
			truncated = append(truncated, t)
		}
		for _, row := range rows {
			totals.add(t, 1)
			if br := index[BucketStart(DayOfString(row.CreatedAt, tz), b)]; br != nil {
				br.counts.add(t, 1)
			}
			if t == TypeLink {
				bySource[sourceKeyOf(deref(row.URL), row.Source)]++
			}
			for _, id := range row.SpaceIDs {
				if _, seen := bySpace[id]; !seen {
					spaceOrder = append(spaceOrder, id)
				}
				bySpace[id]++
			}
		}
	}
	series := []any{}
	for _, br := range buckets {
		c := br.counts
		series = append(series, O{{K: "start", V: br.start}, {K: "link", V: c.Link}, {K: "note", V: c.Note}, {K: "task", V: c.Task}, {K: "jot", V: c.Jot}, {K: "total", V: c.total()}})
	}
	type spaceCount struct {
		id, name string
		count    int
	}
	var sc []spaceCount
	for _, id := range spaceOrder {
		if name, ok := names.names[id]; ok {
			sc = append(sc, spaceCount{id, name, bySpace[id]})
		}
	}
	sort.SliceStable(sc, func(i, j int) bool { return sc[i].count > sc[j].count })
	bySpaceOut := []any{}
	for _, x := range sc {
		bySpaceOut = append(bySpaceOut, O{{K: "id", V: x.id}, {K: "name", V: x.name}, {K: "count", V: x.count}})
	}
	return O{
		{K: "from", V: from},
		{K: "to", V: to},
		{K: "timezone", V: tz},
		{K: "bucket", V: b},
		{K: "totals", V: O{{K: "link", V: totals.Link}, {K: "note", V: totals.Note}, {K: "task", V: totals.Task}, {K: "jot", V: totals.Jot}, {K: "total", V: totals.total()}}},
		{K: "series", V: series},
		{K: "links_by_source", V: O{{K: "x", V: bySource["x"]}, {K: "pinterest", V: bySource["pinterest"]}, {K: "youtube", V: bySource["youtube"]}, {K: "web", V: bySource["web"]}}},
		{K: "by_space", V: bySpaceOut},
		{K: "truncated", V: truncated},
	}, nil
}
