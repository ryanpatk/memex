package capture

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
)

// The golden vectors come from the TypeScript itself
// (packages/core/src/capture/goVectors.test.ts); every answer here must be
// the one the TypeScript gave.

type vectorFile map[string]json.RawMessage

func loadVectors(t *testing.T) vectorFile {
	t.Helper()
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v vectorFile
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func decodeNum(data []byte) any {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		panic(err)
	}
	return v
}

// norm turns a Go value into the generic JSON form the vectors hold.
func norm(v any) any {
	data, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return decodeNum(data)
}

func cases(t *testing.T, v vectorFile, key string) []map[string]any {
	t.Helper()
	raw, ok := v[key]
	if !ok {
		t.Fatalf("vectors.json has no %q", key)
	}
	list, _ := decodeNum(raw).([]any)
	out := make([]map[string]any, len(list))
	for i, c := range list {
		out[i] = c.(map[string]any)
	}
	if len(out) == 0 {
		t.Fatalf("no %s cases", key)
	}
	return out
}

func same(t *testing.T, label string, got, want any) {
	t.Helper()
	g := norm(got)
	w := norm(want)
	if !reflect.DeepEqual(g, w) {
		gj, _ := json.Marshal(g)
		wj, _ := json.Marshal(w)
		t.Errorf("%s:\n got  %s\n want %s", label, gj, wj)
	}
}

func sp(p *string) any {
	if p == nil {
		return nil
	}
	return *p
}

func orNil(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func identifiedJSON(id Identified) map[string]any {
	return map[string]any{"source": id.Source, "sourceId": sp(id.SourceID), "url": id.URL, "fallbackImage": sp(id.FallbackImage)}
}

func matchJSON(m LinkMatch) map[string]any {
	return map[string]any{"source": m.Source, "sourceId": sp(m.SourceID), "urlKey": sp(m.URLKey), "urls": m.URLs, "idFragments": m.IDFragments}
}

func inputJSON(in Input) map[string]any {
	return map[string]any{
		"url": in.URL, "source": in.Source, "sourceId": sp(in.SourceID), "lists": in.Lists, "capturedBy": in.CapturedBy,
		"client": sp(in.Client), "title": sp(in.Title), "description": sp(in.Description), "image": sp(in.Image),
		"favicon": sp(in.Favicon), "spaceId": sp(in.SpaceID), "tagIds": in.TagIDs, "excerpt": sp(in.Excerpt),
		"authorName": sp(in.AuthorName), "authorHandle": sp(in.AuthorHandle), "postedAt": sp(in.PostedAt), "platformSavedAt": sp(in.PlatformSavedAt),
	}
}

func parsedJSON(in Input, err string) map[string]any {
	if err != "" {
		return map[string]any{"ok": false, "error": err}
	}
	return map[string]any{"ok": true, "value": inputJSON(in)}
}

func strArg(v any) string {
	s, _ := v.(string)
	return s
}

func TestVectorURLs(t *testing.T) {
	v := loadVectors(t)
	for _, c := range cases(t, v, "urls") {
		url := c["url"].(string)
		label := fmt.Sprintf("%q", url)
		same(t, label+" identify", identifiedJSON(IdentifySource(url)), c["identify"])
		key, ok := NormalizeURLKey(url)
		var keyV any
		if ok {
			keyV = key
		}
		same(t, label+" urlKey", keyV, c["urlKey"])
		same(t, label+" variants", URLVariants(url), c["variants"])
		same(t, label+" httpUrl", orNil(HTTPURL(url)), c["httpUrl"])
		same(t, label+" match", matchJSON(LinkMatchFor(url)), c["match"])
		var ref any
		if r := XPostRef(url); r != nil {
			ref = map[string]any{"handle": orNil(r.Handle), "id": r.ID}
		}
		same(t, label+" xPostRef", ref, c["xPostRef"])
	}
}

func TestVectorSmallRules(t *testing.T) {
	v := loadVectors(t)
	for _, c := range cases(t, v, "fragments") {
		same(t, "fragment "+c["url"].(string), URLHasFragment(c["url"].(string), c["fragment"].(string)), c["out"])
	}
	for _, c := range cases(t, v, "legacyFragments") {
		var id *string
		if s, ok := c["id"].(string); ok {
			id = &s
		}
		same(t, "legacy fragments", LegacyIDFragments(c["source"].(string), id), c["out"])
	}
	for _, c := range cases(t, v, "entities") {
		same(t, "entities "+c["input"].(string), DecodeHTMLEntities(c["input"].(string)), c["out"])
	}
	now := mustNum(v["now"])
	for _, c := range cases(t, v, "times") {
		min, _ := jsNumber(c["min"])
		r := ParseCaptureTime(c["value"], c["field"].(string), int64(min), now)
		var got any = map[string]any{"ok": true, "value": sp(r.Value)}
		if r.Err != "" {
			got = map[string]any{"ok": false, "error": r.Err}
		}
		same(t, fmt.Sprintf("time %v %s", c["value"], c["field"]), got, c["out"])
	}
	for _, c := range cases(t, v, "snowflakes") {
		same(t, fmt.Sprintf("snowflake %v", c["id"]), sp(XPostedAt(c["id"], now)), c["out"])
	}
	for _, c := range cases(t, v, "sourceTags") {
		var tag *string
		if s, ok := c["tag"].(string); ok {
			tag = &s
		}
		r := ParseSourceTag(tag)
		same(t, fmt.Sprintf("source tag %v", c["tag"]), map[string]any{"source": orNil(r.Source), "lists": r.Lists, "capturedBy": orNil(r.CapturedBy)}, c["out"])
	}
	for _, c := range cases(t, v, "lists") {
		same(t, fmt.Sprintf("list %v", c["value"]), IsCaptureList(c["value"]), c["out"])
	}
	for _, c := range cases(t, v, "boards") {
		same(t, fmt.Sprintf("board %v", c["value"]), orNil(BoardList(c["value"])), c["out"])
	}
	for _, c := range cases(t, v, "handles") {
		same(t, fmt.Sprintf("handle %v", c["value"]), orNil(NormalizeHandle(c["value"])), c["out"])
	}
	for _, c := range cases(t, v, "tidy") {
		same(t, "tidy", TidyText(c["value"].(string)), c["out"])
	}
	for _, c := range cases(t, v, "excerpts") {
		max, _ := jsNumber(c["max"])
		same(t, fmt.Sprintf("excerpt %.20v", c["raw"]), CapExcerpt(c["raw"], int(max), c["atWord"] == true), c["out"])
	}
	for _, c := range cases(t, v, "avatars") {
		same(t, "avatar "+c["url"].(string), IsAvatarURL(c["url"].(string)), c["out"])
	}
	for _, c := range cases(t, v, "xrefs") {
		var got any
		if r := XPostRef(c["url"].(string)); r != nil {
			got = map[string]any{"handle": orNil(r.Handle), "id": r.ID}
		}
		same(t, "xref "+c["url"].(string), got, c["out"])
	}
}

func mustNum(raw json.RawMessage) int64 {
	f, _ := jsNumber(decodeNum(raw))
	return int64(f)
}

func strList(v any) []string {
	list, _ := v.([]any)
	out := []string{}
	for _, x := range list {
		out = append(out, x.(string))
	}
	return out
}

func TestVectorInputs(t *testing.T) {
	v := loadVectors(t)
	now := mustNum(v["now"])
	for i, c := range cases(t, v, "inputs") {
		o := c["options"].(map[string]any)
		opts := ParseOptions{DefaultCapturedBy: "api", AllowedCapturedBy: []string{"extension", "resync", "share", "api"}, Now: now}
		if s, ok := o["defaultCapturedBy"].(string); ok {
			opts.DefaultCapturedBy = s
		}
		if o["allowedCapturedBy"] != nil {
			opts.AllowedCapturedBy = strList(o["allowedCapturedBy"])
		}
		if s, ok := o["defaultClient"].(string); ok {
			opts.DefaultClient = &s
		}
		in, err := ParseCaptureInput(c["body"], opts)
		same(t, fmt.Sprintf("input #%d %.120v", i, c["body"]), parsedJSON(in, err), c["out"])
	}
}

func TestVectorShares(t *testing.T) {
	v := loadVectors(t)
	for i, c := range cases(t, v, "shares") {
		p := c["payload"].(map[string]any)
		same(t, fmt.Sprintf("share #%d", i), ParseSharedContent(SharePayload{Text: p["text"], URL: p["url"], Title: p["title"]}), c["out"])
	}
}

func batchJSON(b ParsedBatch, err string) map[string]any {
	if err != "" {
		return map[string]any{"ok": false, "error": err}
	}
	items := []any{}
	for _, it := range b.Items {
		if it.OK {
			items = append(items, map[string]any{"index": it.Index, "ok": true, "position": it.Position, "input": inputJSON(it.Input)})
		} else {
			items = append(items, map[string]any{"index": it.Index, "ok": false, "error": it.Error})
		}
	}
	return map[string]any{"ok": true, "value": map[string]any{"items": items, "run": b.Run}}
}

func batchOptions(now int64) ParseOptions {
	return ParseOptions{DefaultCapturedBy: "resync", AllowedCapturedBy: []string{"resync", "extension"}, Now: now}
}

func TestVectorBatches(t *testing.T) {
	v := loadVectors(t)
	now := mustNum(v["now"])
	for i, c := range cases(t, v, "batches") {
		b, err := ParseCaptureBatch(c["body"], batchOptions(now))
		same(t, fmt.Sprintf("batch #%d", i), batchJSON(b, err), c["out"])
	}
}

func TestVectorContent(t *testing.T) {
	v := loadVectors(t)
	for i, c := range cases(t, v, "scrapes") {
		var scraped ScrapedContent
		if m, ok := c["scraped"].(map[string]any); ok {
			scraped = m
		}
		var prev *PreviousContent
		if p, ok := c["previous"].(map[string]any); ok {
			prev = &PreviousContent{ContentMeta: p["content_meta"]}
			if s, ok := p["excerpt"].(string); ok {
				prev.Excerpt = &s
			}
		}
		same(t, fmt.Sprintf("scrape #%d", i), ContentFromScrape(scraped, "2026-12-20T12:00:00.000Z", strArg(c["fetchedBy"]), prev), c["out"])
	}
	for i, c := range cases(t, v, "fills") {
		var scraped ScrapedContent
		if m, ok := c["scraped"].(map[string]any); ok {
			scraped = m
		}
		l := c["link"].(map[string]any)
		ptr := func(k string) *string {
			if s, ok := l[k].(string); ok {
				return &s
			}
			return nil
		}
		got := FillFromScrape(LinkFields{Title: ptr("title"), Description: ptr("description"), FaviconURL: ptr("favicon_url"), PreviewImageURL: ptr("preview_image_url")}, scraped)
		same(t, fmt.Sprintf("fill #%d", i), got, c["out"])
	}
	for i, c := range cases(t, v, "metas") {
		raw := c["raw"]
		got := ParseContentMeta(raw)
		var g any
		if got != nil {
			g = got
		}
		same(t, fmt.Sprintf("meta #%d", i), g, c["out"])
	}
}

// ── scenarios ──

// canonicalTimes rewrites created_at and content_fetched_at the way the
// generator does (an instant, as toISOString writes it).
func canonicalTimes(v any) any {
	switch x := v.(type) {
	case map[string]any:
		for k, val := range x {
			if (k == "created_at" || k == "content_fetched_at") && val != nil {
				if s, ok := val.(string); ok {
					if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
						x[k] = jscompat.ISO(t)
					}
				}
				continue
			}
			x[k] = canonicalTimes(val)
		}
	case []any:
		for i := range x {
			x[i] = canonicalTimes(x[i])
		}
	}
	return v
}

func linkFromJSON(m map[string]any) Link {
	str := func(k string) *string {
		if s, ok := m[k].(string); ok {
			return &s
		}
		return nil
	}
	l := Link{ID: m["id"].(string), URL: m["url"].(string), Title: str("title"), Description: str("description"),
		FaviconURL: str("favicon_url"), PreviewImageURL: str("preview_image_url"), Source: str("source"), SourceID: str("source_id"),
		CapturedBy: str("captured_by"), CapturedClient: str("captured_client"), URLKey: str("url_key"), Excerpt: str("excerpt"),
		ContentStatus: str("content_status")}
	if m["lists"] != nil {
		l.Lists = strList(m["lists"])
	}
	if s := str("created_at"); s != nil {
		t, _ := time.Parse(time.RFC3339Nano, *s)
		l.CreatedAt = pgjson.At(t)
	}
	if m["content_meta"] != nil {
		l.ContentMeta, _ = json.Marshal(m["content_meta"])
	}
	return l
}

func TestVectorScenarios(t *testing.T) {
	v := loadVectors(t)
	now := mustNum(v["now"])
	seed := decodeNum(v["scenarioSeed"]).(map[string]any)
	start, _ := jsNumber(seed["clockStart"])
	step, _ := jsNumber(seed["clockStepMs"])

	for _, sc := range cases(t, v, "scenarios") {
		name := sc["name"].(string)
		t.Run(name, func(t *testing.T) {
			var links []Link
			for _, l := range seed["links"].([]any) {
				links = append(links, linkFromJSON(l.(map[string]any)))
			}
			clock := 0
			store := NewMemoryStore(links, strList(seed["spaces"]), strList(seed["tags"]), func() time.Time {
				t := time.UnixMilli(int64(start) + int64(step)*int64(clock)).UTC()
				clock++
				return t
			})
			var jobs []EnrichJob
			svc := NewService(store, Options{EnrichLater: func(j EnrichJob) { jobs = append(jobs, j) }})
			ctx := context.Background()
			wantSteps := sc["steps"].([]any)
			for i, raw := range wantSteps {
				want := raw.(map[string]any)
				st := want["step"].(map[string]any)
				got := map[string]any{"step": st}
				record := func(result any, err error) {
					if err != nil {
						var ce *CaptureError
						if !asCaptureError(err, &ce) {
							t.Fatalf("step %d: %v", i, err)
						}
						got["error"] = map[string]any{"message": ce.Message, "status": ce.Status}
					} else {
						got["result"] = canonicalTimes(norm(result))
					}
					got["jobs"] = jobs
					if jobs == nil {
						got["jobs"] = []any{}
					}
					jobs = nil
				}
				switch st["op"] {
				case "capture":
					allowed := []string{"extension", "api"}
					if st["allowed"] != nil {
						allowed = strList(st["allowed"])
					}
					in, perr := ParseCaptureInput(st["body"], ParseOptions{DefaultCapturedBy: "api", AllowedCapturedBy: allowed, Now: now})
					if perr != "" {
						got["parseError"] = perr
						break
					}
					record(svc.Capture(ctx, in))
				case "batch":
					b, perr := ParseCaptureBatch(st["body"], batchOptions(now))
					if perr != "" {
						got["parseError"] = perr
						break
					}
					record(CaptureBatch(ctx, store, b))
				case "lookup":
					record(svc.Lookup(ctx, st["url"].(string)))
				case "remove":
					record(svc.Remove(ctx, st["id"].(string)))
				case "addToSpace":
					record(svc.AddToSpace(ctx, st["linkId"].(string), st["spaceId"].(string)))
				case "enrich":
					jm := st["job"].(map[string]any)
					job := EnrichJob{LinkID: jm["linkId"].(string), URL: jm["url"].(string)}
					if k, ok := jm["known"].(map[string]any); ok {
						job.Known = KnownContent{Text: strArg(k["text"]), AuthorName: strArg(k["author_name"]), AuthorHandle: strArg(k["author_handle"])}
					}
					var scraped ScrapedContent
					if m, ok := st["scraped"].(map[string]any); ok {
						scraped = m
					}
					enrich := NewEnricher(store, ScraperFunc(func(context.Context, string, KnownContent) (ScrapedContent, error) { return scraped, nil }), "api",
						func() time.Time { return time.UnixMilli(now).UTC() }, nil)
					record(enrich(ctx, job), nil)
				default:
					t.Fatalf("unknown op %v", st["op"])
				}
				same(t, fmt.Sprintf("%s step %d (%v)", name, i, st["op"]), got, want)
			}
			var final []any
			for _, l := range store.Links {
				m := canonicalTimes(norm(l.Link)).(map[string]any)
				if l.OrderIndex != nil {
					m["order_index"] = *l.OrderIndex
				} else {
					m["order_index"] = nil
				}
				final = append(final, m)
			}
			same(t, name+" final links", final, sc["final"])
			members := []any{}
			for _, m := range store.Memberships {
				members = append(members, map[string]any{"linkId": m[0], "spaceId": m[1]})
			}
			same(t, name+" memberships", members, sc["memberships"])
			tags := []any{}
			for _, m := range store.LinkTags {
				tags = append(tags, map[string]any{"linkId": m[0], "tagId": m[1]})
			}
			same(t, name+" link tags", tags, sc["linkTags"])
		})
	}
}

func asCaptureError(err error, target **CaptureError) bool {
	ce, ok := err.(*CaptureError)
	if ok {
		*target = ce
	}
	return ok
}
