package decks

import (
	"encoding/json"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of the parts of packages/core/src/query.ts a stored rule needs:
// parseStoredQuery and compileQuery over links (a share only ever shows links).

// searchQuery is SearchQuery.
type searchQuery struct {
	words, phrases, exclude, authors, sites []string
	types, kinds, sources                   []string
	saved                                   string // "" or today · yesterday · week · month
	decks                                   []string
	in                                      string // "" · deck · loose
	spaces, tagIds                          []string
	untagged                                bool
}

const unfiled = "unfiled"

func (q *searchQuery) isEmpty() bool {
	return len(q.words) == 0 && len(q.phrases) == 0 && len(q.exclude) == 0 && len(q.authors) == 0 &&
		len(q.sites) == 0 && len(q.types) == 0 && len(q.kinds) == 0 && len(q.sources) == 0 && q.saved == "" &&
		len(q.decks) == 0 && q.in == "" && len(q.spaces) == 0 && len(q.tagIds) == 0 && !q.untagged
}

func (q *searchQuery) usesDecks() bool  { return len(q.decks) > 0 || q.in != "" }
func (q *searchQuery) usesSpaces() bool { return len(q.spaces) > 0 }
func (q *searchQuery) usesTags() bool   { return len(q.tagIds) > 0 || q.untagged }
func (q *searchQuery) usesText() bool {
	return len(q.words) > 0 || len(q.phrases) > 0 || len(q.exclude) > 0
}
func (q *searchQuery) usesAuthor() bool {
	return len(q.authors) > 0 || slices.Contains(q.kinds, "post")
}

func unique(values []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, v := range values {
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out
}

func filter(values []string, keep func(string) bool) []string {
	var out []string
	for _, v := range values {
		if keep(v) {
			out = append(out, v)
		}
	}
	return out
}

func oneOf(options ...string) func(string) bool {
	return func(v string) bool { return slices.Contains(options, v) }
}

var (
	isItemType   = oneOf("note", "link", "task")
	isMediaKind  = oneOf("image", "video", "post")
	isSource     = oneOf("x", "pinterest", "youtube", "web")
	isSavedRange = oneOf("today", "yesterday", "week", "month")
)

// isLineTerminator: what `.` in a JavaScript regular expression won't match.
func isLineTerminator(r rune) bool { return r == '\n' || r == '\r' || r == 0x2028 || r == 0x2029 }

// normalizeSite is normalizeSite: no scheme, path or `www.`, lower case.
func normalizeSite(raw string) string {
	s := strings.ToLower(jscompat.Trim(raw))
	// .replace(/^[a-z]+:\/\//, '')
	i := 0
	for i < len(s) && s[i] >= 'a' && s[i] <= 'z' {
		i++
	}
	if i > 0 && strings.HasPrefix(s[i:], "://") {
		s = s[i+3:]
	}
	s = strings.TrimPrefix(s, "www.")
	// .replace(/[/?#].*$/, ''): the first of / ? # with no line break after it
	for j := 0; j < len(s); j++ {
		if c := s[j]; c == '/' || c == '?' || c == '#' {
			if strings.IndexFunc(s[j+1:], isLineTerminator) < 0 {
				return s[:j]
			}
		}
	}
	return s
}

// strs is query.ts' strings(): the array's non-blank strings, as they are.
func strs(v any) []string {
	list, ok := v.([]any)
	if !ok {
		return nil
	}
	var out []string
	for _, e := range list {
		if s, ok := e.(string); ok && jscompat.Trim(s) != "" {
			out = append(out, s)
		}
	}
	return out
}

// parseStoredQuery is parseStoredQuery over decks.query's JSON; nil for no
// rule, or one that says nothing.
func parseStoredQuery(raw json.RawMessage) *searchQuery {
	if len(raw) == 0 {
		return nil
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil
	}
	r, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	filters, ok := r["filters"].(map[string]any)
	if !ok {
		filters = map[string]any{}
	}
	q := &searchQuery{
		words:   strs(r["words"]),
		phrases: unique(strs(r["phrases"])),
		exclude: unique(strs(r["exclude"])),
		decks:   unique(strs(r["decks"])),
		spaces:  unique(strs(filters["spaces"])),
		tagIds:  unique(strs(filters["tagIds"])),
		types:   unique(filter(strs(filters["types"]), isItemType)),
		kinds:   unique(filter(strs(r["kinds"]), isMediaKind)),
		sources: unique(filter(strs(filters["sources"]), isSource)),
	}
	var sites, authors []string
	for _, s := range strs(r["sites"]) {
		if n := normalizeSite(s); n != "" {
			sites = append(sites, n)
		}
	}
	for _, s := range strs(r["authors"]) {
		if h := normalizeHandle(s); h != "" {
			authors = append(authors, strings.ToLower(h))
		}
	}
	q.sites, q.authors = unique(sites), unique(authors)
	if s, ok := r["saved"].(string); ok && isSavedRange(s) {
		q.saved = s
	}
	if s, _ := r["in"].(string); s == "deck" || s == "loose" {
		q.in = s
	}
	q.untagged = filters["untagged"] == true
	if q.isEmpty() {
		return nil
	}
	return q
}

const dayMs = 86_400_000

// savedRangeBounds is savedRangeBounds with the Worker's days (UTC): [from, to) in ms.
func savedRangeBounds(rng string, now int64) (float64, float64) {
	t := time.UnixMilli(now).UTC()
	today := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC).UnixMilli()
	switch rng {
	case "today":
		return float64(today), math.Inf(1)
	case "yesterday":
		return float64(today - dayMs), float64(today)
	case "week":
		return float64(today - 6*dayMs), math.Inf(1)
	}
	return float64(today - 29*dayMs), math.Inf(1)
}

// queryContext is QueryContext.
type queryContext struct {
	spacesOf    func(key string) []string
	decksOf     func(key string) []string
	resolveDeck func(idOrName string) []string
	deckHas     func(deckID, key string) bool
	now         int64
}

func siteMatches(host, site string) bool {
	if strings.Contains(site, ".") {
		return host == site || strings.HasSuffix(host, "."+site)
	}
	for _, label := range strings.Split(host, ".") {
		if strings.Contains(label, site) {
			return true
		}
	}
	return false
}

// compileQuery is compileQuery for link items.
func compileQuery(q *searchQuery, ctx queryContext) func(*linkItem) bool {
	if q == nil || q.isEmpty() {
		return func(*linkItem) bool { return true }
	}
	var words, phrases, exclude []string
	for _, w := range q.words {
		words = append(words, jscompat.Fields(foldText(w))...)
	}
	for _, p := range q.phrases {
		phrases = append(phrases, foldText(p))
	}
	for _, e := range q.exclude {
		if f := foldText(e); f != "" {
			exclude = append(exclude, f)
		}
	}
	needsText := len(words) > 0 || len(phrases) > 0 || len(exclude) > 0
	anyType := len(q.types) > 0 || len(q.kinds) > 0
	hasBounds := q.saved != ""
	var from, to float64
	if hasBounds {
		from, to = savedRangeBounds(q.saved, ctx.now)
	}
	spacesOf := ctx.spacesOf
	if spacesOf == nil {
		spacesOf = func(string) []string { return nil }
	}
	decksOf := ctx.decksOf
	if decksOf == nil {
		decksOf = func(string) []string { return nil }
	}
	var deckIDs []string
	hasDecks := len(q.decks) > 0
	if hasDecks {
		var all []string
		for _, d := range q.decks {
			if ctx.resolveDeck != nil {
				all = append(all, ctx.resolveDeck(d)...)
			}
		}
		deckIDs = unique(all)
	}
	deckHas := ctx.deckHas
	if deckHas == nil {
		deckHas = func(deckID, key string) bool { return slices.Contains(decksOf(key), deckID) }
	}

	return func(item *linkItem) bool {
		if anyType {
			byType := slices.Contains(q.types, "link")
			byKind := false
			if !byType && len(q.kinds) > 0 {
				for _, kind := range q.kinds {
					if kind == "post" {
						byKind = item.isXPost()
					} else {
						byKind = item.mediaKindOf() == kind
					}
					if byKind {
						break
					}
				}
			}
			if !byType && !byKind {
				return false
			}
		}
		if len(q.sources) > 0 && !slices.Contains(q.sources, sourceOf(item)) {
			return false
		}
		if len(q.authors) > 0 {
			h := item.authorHandle()
			if h == "" || !slices.Contains(q.authors, h) {
				return false
			}
		}
		if len(q.sites) > 0 {
			host := siteOf(item.url)
			found := false
			for _, site := range q.sites {
				if siteMatches(host, site) {
					found = true
					break
				}
			}
			if !found {
				return false
			}
		}
		if hasBounds {
			at, ok := dateParse(item.createdAt)
			if !ok || !(float64(at) >= from && float64(at) < to) {
				return false
			}
		}
		if len(q.spaces) > 0 {
			filed := spacesOf(item.key)
			found := false
			for _, space := range q.spaces {
				if (space == unfiled && len(filed) == 0) || (space != unfiled && slices.Contains(filed, space)) {
					found = true
					break
				}
			}
			if !found {
				return false
			}
		}
		if len(q.tagIds) > 0 || q.untagged {
			has := false
			for _, id := range q.tagIds {
				if slices.Contains(item.tags, id) {
					has = true
					break
				}
			}
			if !has && !(q.untagged && len(item.tags) == 0) {
				return false
			}
		}
		if hasDecks {
			found := false
			for _, id := range deckIDs {
				if deckHas(id, item.key) {
					found = true
					break
				}
			}
			if !found {
				return false
			}
		}
		if q.in != "" {
			n := len(decksOf(item.key))
			if q.in == "deck" && n == 0 {
				return false
			}
			if q.in == "loose" && n > 0 {
				return false
			}
		}
		if needsText {
			text := item.haystack()
			for _, w := range words {
				if !strings.Contains(text, w) {
					return false
				}
			}
			for _, p := range phrases {
				if !strings.Contains(text, p) {
					return false
				}
			}
			for _, w := range exclude {
				if strings.Contains(text, w) {
					return false
				}
			}
		}
		return true
	}
}
