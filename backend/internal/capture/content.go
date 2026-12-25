package capture

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of the parts of packages/core/src/linkContent.ts that capture and the
// read behind it use: the caps, content_meta's forgiving parser, and what a
// scraper's answer becomes on a link.

// Content statuses.
const (
	ContentPending = "pending"
	ContentDone    = "done"
	ContentFailed  = "failed"
	ContentSkipped = "skipped"
)

const (
	PostExcerptMax       = 4000
	PageExcerptMax       = 1500
	QuotedTextMax        = 300
	MediaMax             = 4
	ContentMetaMaxBytes  = 2048
	contentAuthorNameMax = 100
)

var contentSources = map[string]bool{"extension": true, "fxtwitter": true, "syndication": true, "oembed": true, "meta": true, "page": true}

// ContentAuthor is who wrote the saved thing.
type ContentAuthor struct {
	Name   string `json:"name,omitempty"`
	Handle string `json:"handle,omitempty"`
	Avatar string `json:"avatar,omitempty"`
}

// ContentMedia is one picture or video.
type ContentMedia struct {
	Type  string `json:"type"`
	URL   string `json:"url"`
	Thumb string `json:"thumb,omitempty"`
}

// ContentQuoted is a quoted post.
type ContentQuoted struct {
	Text         string `json:"text"`
	AuthorName   string `json:"author_name,omitempty"`
	AuthorHandle string `json:"author_handle,omitempty"`
	URL          string `json:"url,omitempty"`
}

// LinkContentMeta is links.content_meta; absent keys are left out as the TS does.
type LinkContentMeta struct {
	Kind      string         `json:"kind,omitempty"`
	Source    string         `json:"source,omitempty"`
	Author    *ContentAuthor `json:"author,omitempty"`
	Media     []ContentMedia `json:"media,omitempty"`
	Quoted    *ContentQuoted `json:"quoted,omitempty"`
	Thread    bool           `json:"thread,omitempty"`
	Lang      string         `json:"lang,omitempty"`
	Truncated bool           `json:"truncated,omitempty"`
	CreatedAt string         `json:"created_at,omitempty"`
	FetchedBy string         `json:"fetched_by,omitempty"`
	Attempts  *int           `json:"attempts,omitempty"`
}

// contentText is linkContent's text(): a trimmed string cut to max, or "".
func contentText(v any, max int) string {
	s, ok := v.(string)
	if !ok {
		return ""
	}
	t := jscompat.Trim(s)
	if t == "" {
		return ""
	}
	return jscompat.Slice(t, max)
}

// contentHTTPURL is linkContent's httpUrl(): the URL's href, or "".
func contentHTTPURL(v any) string {
	raw := contentText(v, 2000)
	if raw == "" {
		return ""
	}
	u, ok := parseWebURL(raw)
	if !ok {
		return ""
	}
	return u.Href()
}

var handleRE = regexp.MustCompile(`^[A-Za-z0-9_]{1,15}$`)

// NormalizeHandle is normalizeHandle: an X handle without the @, or "".
func NormalizeHandle(raw any) string {
	s, ok := raw.(string)
	if !ok {
		return ""
	}
	h := strings.TrimPrefix(jscompat.Trim(s), "@")
	if handleRE.MatchString(h) {
		return h
	}
	return ""
}

var (
	controlChars  = regexp.MustCompile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
	inlineSpaceRE = regexp.MustCompile("[ \t\u00a0]+")
	manyNewlines  = regexp.MustCompile(`\n{3,}`)
)

// TidyText is tidyText.
func TidyText(raw string) string {
	s := strings.ReplaceAll(raw, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	s = controlChars.ReplaceAllString(s, "")
	lines := strings.Split(s, "\n")
	for i, line := range lines {
		lines[i] = jscompat.Trim(inlineSpaceRE.ReplaceAllString(line, " "))
	}
	s = manyNewlines.ReplaceAllString(strings.Join(lines, "\n"), "\n\n")
	return jscompat.Trim(s)
}

// CapExcerpt is capExcerpt: at most max UTF-16 units of tidied text; atWord
// ends at a whole word with an ellipsis.
func CapExcerpt(raw any, max int, atWord bool) string {
	s, ok := raw.(string)
	if !ok {
		return ""
	}
	tidy := TidyText(DecodeHTMLEntities(s))
	if jscompat.Len(tidy) <= max {
		return tidy
	}
	if !atWord {
		return jscompat.Slice(tidy, max)
	}
	cut := jscompat.Slice(tidy, max)
	// cut.search(/\s\S*$/): the last whitespace, in UTF-16 units.
	units := jscompat.Units(cut)
	space := -1
	for i := len(units) - 1; i >= 0; i-- {
		if jscompat.IsSpace(rune(units[i])) {
			space = i
			break
		}
	}
	if float64(space) > float64(max)*0.6 {
		cut = jscompat.FromUnits(units[:space])
	}
	return jscompat.TrimEnd(cut) + "…"
}

var (
	xHosts     = map[string]bool{"x.com": true, "twitter.com": true, "mobile.twitter.com": true, "mobile.x.com": true}
	maybeXHost = regexp.MustCompile(`(?i)x\.com|twitter\.com|%|[^ -~]`)
	maybeTwimg = regexp.MustCompile(`(?i)twimg|%|[^ -~]`)
	digitsID   = regexp.MustCompile(`^\d{1,20}$`)
	avatarPath = regexp.MustCompile(`^/(profile_images|default_profile_images)/`)
)

// XRef is an X post's address in parts.
type XRef struct {
	Handle string // "" for /i/web/status/<id>
	ID     string
}

// XPostRef is xPostRef; nil for anything that isn't an X post's address.
func XPostRef(rawURL string) *XRef {
	if rawURL == "" || !maybeXHost.MatchString(rawURL) {
		return nil
	}
	u, ok := parseWebURL(rawURL)
	if !ok {
		return nil
	}
	if !xHosts[strings.TrimPrefix(strings.ToLower(u.Hostname), "www.")] {
		return nil
	}
	parts := pathSegments(u.Pathname)
	at := func(i int) string {
		if i < len(parts) {
			return parts[i]
		}
		return ""
	}
	if at(0) == "i" {
		id := ""
		if at(1) == "web" && at(2) == "status" {
			id = at(3)
		} else if at(1) == "status" {
			id = at(2)
		}
		if id != "" && digitsID.MatchString(id) {
			return &XRef{ID: id}
		}
		return nil
	}
	if len(parts) < 3 || (parts[1] != "status" && parts[1] != "statuses") {
		return nil
	}
	handle := NormalizeHandle(parts[0])
	if handle != "" && digitsID.MatchString(parts[2]) {
		return &XRef{Handle: handle, ID: parts[2]}
	}
	return nil
}

// IsAvatarURL is isAvatarUrl: a profile picture on X's image host.
func IsAvatarURL(rawURL string) bool {
	if rawURL == "" || !maybeTwimg.MatchString(rawURL) {
		return false
	}
	u, ok := parseWebURL(rawURL)
	if !ok {
		return false
	}
	return strings.ToLower(u.Hostname) == "pbs.twimg.com" && avatarPath.MatchString(u.Pathname)
}

func asRecord(v any) (map[string]any, bool) {
	m, ok := v.(map[string]any)
	return m, ok
}

func parseAuthor(raw any) *ContentAuthor {
	r, ok := asRecord(raw)
	if !ok {
		return nil
	}
	nameVal := r["name"]
	if s, ok := nameVal.(string); ok {
		nameVal = DecodeHTMLEntities(s)
	}
	a := ContentAuthor{Name: contentText(nameVal, contentAuthorNameMax), Handle: NormalizeHandle(r["handle"]), Avatar: contentHTTPURL(r["avatar"])}
	if a == (ContentAuthor{}) {
		return nil
	}
	return &a
}

func parseMedia(raw any) []ContentMedia {
	list, ok := raw.([]any)
	if !ok {
		return nil
	}
	var out []ContentMedia
	for _, one := range list {
		if len(out) >= MediaMax {
			break
		}
		r, ok := asRecord(one)
		if !ok {
			continue
		}
		url := contentHTTPURL(r["url"])
		if url == "" || IsAvatarURL(url) {
			continue
		}
		m := ContentMedia{Type: "photo", URL: url}
		if r["type"] == "video" {
			m.Type = "video"
		}
		if thumb := contentHTTPURL(r["thumb"]); thumb != "" && !IsAvatarURL(thumb) {
			m.Thumb = thumb
		}
		out = append(out, m)
	}
	return out
}

func parseQuoted(raw any) *ContentQuoted {
	r, ok := asRecord(raw)
	if !ok {
		return nil
	}
	text := CapExcerpt(r["text"], QuotedTextMax, false)
	if text == "" {
		return nil
	}
	nameVal := r["author_name"]
	if s, ok := nameVal.(string); ok {
		nameVal = DecodeHTMLEntities(s)
	}
	return &ContentQuoted{Text: text, AuthorName: contentText(nameVal, 100), AuthorHandle: NormalizeHandle(r["author_handle"]), URL: contentHTTPURL(r["url"])}
}

// ParseContentMeta is parseContentMeta: forgiving, unknown keys dropped. raw
// may be a decoded JSON value, a JSON string, raw JSON bytes or a
// *LinkContentMeta; nil when it isn't an object.
func ParseContentMeta(raw any) *LinkContentMeta {
	value := raw
	switch v := raw.(type) {
	case *LinkContentMeta:
		if v == nil {
			return nil
		}
		value = metaToMap(v)
	case json.RawMessage:
		if len(v) == 0 {
			return nil
		}
		var x any
		if err := jsonUnmarshal(v, &x); err != nil {
			return nil
		}
		value = x
	case string:
		var x any
		if err := jsonUnmarshal([]byte(v), &x); err != nil {
			return nil
		}
		value = x
	}
	r, ok := asRecord(value)
	if !ok {
		return nil
	}
	meta := &LinkContentMeta{}
	if k, _ := r["kind"].(string); k == "x-post" || k == "page" {
		meta.Kind = k
	}
	if s, ok := r["source"].(string); ok && contentSources[s] {
		meta.Source = s
	}
	meta.Author = parseAuthor(r["author"])
	meta.Media = parseMedia(r["media"])
	meta.Quoted = parseQuoted(r["quoted"])
	if r["thread"] == true {
		meta.Thread = true
	}
	meta.Lang = contentText(r["lang"], 12)
	if r["truncated"] == true {
		meta.Truncated = true
	}
	if created := contentText(r["created_at"], 40); created != "" {
		if ms, ok := jsDateParse(created); ok {
			meta.CreatedAt = jscompat.ISOms(ms)
		}
	}
	meta.FetchedBy = contentText(r["fetched_by"], 20)
	if n, ok := isInt(r["attempts"]); ok && n >= 0 {
		a := int(n)
		if a > 99 {
			a = 99
		}
		meta.Attempts = &a
	}
	return meta
}

func jsonUnmarshal(data []byte, v any) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	return dec.Decode(v)
}

// metaToMap is a LinkContentMeta as the plain object JavaScript would hold.
func metaToMap(m *LinkContentMeta) map[string]any {
	data, _ := json.Marshal(m)
	var out map[string]any
	_ = jsonUnmarshal(data, &out)
	return out
}

// metaBytes is new TextEncoder().encode(JSON.stringify(meta)).length.
func metaBytes(m LinkContentMeta) int {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(m)
	n := buf.Len() - 1 // the encoder's newline
	// Go writes U+2028/U+2029 as 6-byte escapes; JavaScript as 3 raw bytes.
	n -= 3 * (bytes.Count(buf.Bytes(), []byte(`\u2028`)) + bytes.Count(buf.Bytes(), []byte(`\u2029`)))
	return n
}

// FitContentMeta is fitContentMeta: under the size cap.
func FitContentMeta(meta LinkContentMeta) LinkContentMeta {
	fitted := meta
	if metaBytes(fitted) > ContentMetaMaxBytes && len(fitted.Media) > 1 {
		fitted.Media = fitted.Media[:1]
	}
	if metaBytes(fitted) > ContentMetaMaxBytes && fitted.Quoted != nil {
		q := *fitted.Quoted
		q.Text = jscompat.Slice(q.Text, 120)
		fitted.Quoted = &q
	}
	if metaBytes(fitted) > ContentMetaMaxBytes {
		fitted.Quoted = nil
		fitted.Media = nil
	}
	return fitted
}

// ScrapedContent is memex-scraper's `data`, as JSON (scraper/README.md).
type ScrapedContent map[string]any

func (s ScrapedContent) str(key string) string {
	v, _ := s[key].(string)
	return v
}

// LinkContentPatch is what a read writes: the four content columns.
type LinkContentPatch struct {
	Excerpt          *string         `json:"excerpt"`
	ContentMeta      LinkContentMeta `json:"content_meta"`
	ContentStatus    string          `json:"content_status"`
	ContentFetchedAt string          `json:"content_fetched_at"`
}

// PreviousContent is what a link already had before the read.
type PreviousContent struct {
	Excerpt     *string
	ContentMeta any
}

// ContentFromScrape is contentFromScrape.
func ContentFromScrape(scraped ScrapedContent, now, fetchedBy string, previous *PreviousContent) LinkContentPatch {
	var before LinkContentMeta
	var prevExcerpt *string
	if previous != nil {
		if m := ParseContentMeta(previous.ContentMeta); m != nil {
			before = *m
		}
		prevExcerpt = previous.Excerpt
	}
	attempts := 1
	if before.Attempts != nil {
		attempts = *before.Attempts + 1
	}
	var kept *string
	if prevExcerpt != nil && jscompat.Trim(*prevExcerpt) != "" {
		kept = prevExcerpt
	}
	answered := scraped != nil && (truthy(scraped["url"]) || truthy(scraped["title"]) || truthy(scraped["excerpt"]) || truthy(scraped["description"]) || truthy(scraped["kind"]))
	if !answered {
		meta := before
		meta.Attempts = &attempts
		if fetchedBy != "" {
			meta.FetchedBy = fetchedBy
		}
		status := ContentFailed
		if kept != nil {
			status = ContentDone
		}
		return LinkContentPatch{Excerpt: kept, ContentMeta: FitContentMeta(meta), ContentStatus: status, ContentFetchedAt: now}
	}
	kind := "page"
	if scraped["kind"] == "x-post" {
		kind = "x-post"
	}
	var excerpt string
	if kind == "x-post" {
		excerpt = CapExcerpt(scraped["excerpt"], PostExcerptMax, false)
	} else {
		excerpt = CapExcerpt(scraped["excerpt"], PageExcerptMax, true)
	}
	withKind := map[string]any{}
	for k, v := range scraped {
		withKind[k] = v
	}
	withKind["kind"] = kind
	parsed := LinkContentMeta{}
	if m := ParseContentMeta(withKind); m != nil {
		parsed = *m
	}
	parsed.Kind = kind
	parsed.Attempts = &attempts
	if fetchedBy != "" {
		parsed.FetchedBy = fetchedBy
	}
	out := LinkContentPatch{ContentMeta: FitContentMeta(parsed), ContentFetchedAt: now}
	switch {
	case excerpt != "":
		out.Excerpt = &excerpt
		out.ContentStatus = ContentDone
	case kept != nil:
		out.Excerpt = kept
		out.ContentStatus = ContentDone
	default:
		out.ContentStatus = ContentSkipped
	}
	return out
}

// LinkFields are the four fields a read may fill when empty.
type LinkFields struct {
	Title           *string `json:"title,omitempty"`
	Description     *string `json:"description,omitempty"`
	FaviconURL      *string `json:"favicon_url,omitempty"`
	PreviewImageURL *string `json:"preview_image_url,omitempty"`
}

func emptyText(p *string) bool { return p == nil || jscompat.Trim(*p) == "" }

// FillFromScrape is fillFromScrape: only what the link doesn't have yet.
func FillFromScrape(link LinkFields, scraped ScrapedContent) LinkFields {
	var fill LinkFields
	if scraped == nil {
		return fill
	}
	titleVal, descVal := scraped["title"], scraped["description"]
	if s, ok := titleVal.(string); ok {
		titleVal = DecodeHTMLEntities(s)
	}
	if s, ok := descVal.(string); ok {
		descVal = DecodeHTMLEntities(s)
	}
	if t := contentText(titleVal, 500); emptyText(link.Title) && t != "" {
		fill.Title = &t
	}
	if d := contentText(descVal, 2000); emptyText(link.Description) && d != "" {
		fill.Description = &d
	}
	if (link.FaviconURL == nil || *link.FaviconURL == "") && truthy(scraped["logo"]) {
		if logo, ok := scraped["logo"].(string); ok {
			fill.FaviconURL = &logo
		}
	}
	if img := scraped.str("image"); (link.PreviewImageURL == nil || *link.PreviewImageURL == "") && img != "" && !IsAvatarURL(img) {
		fill.PreviewImageURL = &img
	}
	return fill
}

// ── Date.parse for the forms a scraper or a stored row can carry ──

var (
	isoDateRE     = regexp.MustCompile(`^([+-]\d{6}|\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?)?$`)
	legacyLayouts = []string{
		"Mon Jan 02 15:04:05 -0700 2006",
		time.RFC1123,
		time.RFC1123Z,
		"Mon, 2 Jan 2006 15:04:05 MST",
		"Mon, 2 Jan 2006 15:04:05 -0700",
		"2006-01-02 15:04:05Z07:00",
		"2006-01-02 15:04:05.999999999Z07:00",
		"2006-01-02 15:04:05.999999999-07",
		"2006-01-02 15:04:05-07",
	}
)

// jsDateParse is Date.parse for ISO strings (date-only is UTC, a date-time
// without a zone is local time, as in JavaScript) and the common legacy
// forms (X's created_at, RFC 1123, Postgres' text form).
func jsDateParse(s string) (int64, bool) {
	if m := isoDateRE.FindStringSubmatch(s); m != nil {
		atoi := func(x string, def int) int {
			if x == "" {
				return def
			}
			n := 0
			for _, c := range strings.TrimLeft(x, "+") {
				if c == '-' {
					continue
				}
				n = n*10 + int(c-'0')
			}
			if strings.HasPrefix(x, "-") {
				n = -n
			}
			return n
		}
		y, mo, d := atoi(m[1], 0), atoi(m[2], 1), atoi(m[3], 1)
		h, mi, sec := atoi(m[4], 0), atoi(m[5], 0), atoi(m[6], 0)
		if mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || sec > 59 || (h == 24 && (mi > 0 || sec > 0 || m[7] != "")) {
			return 0, false
		}
		ms := 0
		if m[7] != "" {
			ms = atoi((m[7] + "00")[:3], 0)
		}
		loc := time.UTC
		if m[4] != "" && m[8] == "" {
			loc = time.Local
		}
		t := time.Date(y, time.Month(mo), d, h, mi, sec, ms*int(time.Millisecond), loc)
		// Like V8, day 29–31 in a shorter month rolls over into the next (time.Date does the same).
		out := t.UnixMilli()
		if m[8] != "" && m[8] != "Z" {
			sign := 1
			if m[8][0] == '-' {
				sign = -1
			}
			oh, om := atoi(m[8][1:3], 0), atoi(m[8][4:6], 0)
			out -= int64(sign * (oh*60 + om) * 60_000)
		}
		return out, true
	}
	for _, layout := range legacyLayouts {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UnixMilli(), true
		}
	}
	return 0, false
}
