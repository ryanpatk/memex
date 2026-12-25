package httpapi

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// deckKindFor is packages/core/src/deckRules.ts deckKindFor: a deck whose
// stored rule (decks.query) parses to a non-empty query is "smart", any
// other "manual". It mirrors query.ts parseStoredQuery + isEmptyQuery
// exactly, value for value, so both backends store the same kind.
func deckKindFor(raw json.RawMessage) string {
	if ruleIsSet(raw) {
		return "smart"
	}
	return "manual"
}

var (
	schemeRE   = regexp.MustCompile(`^[a-z]+://`)
	wwwRE      = regexp.MustCompile(`^www\.`)
	afterHost  = regexp.MustCompile(`[/?#].*$`)
	handleRE   = regexp.MustCompile(`^[A-Za-z0-9_]{1,15}$`)
	itemTypes  = map[string]bool{"note": true, "link": true, "task": true}
	mediaKinds = map[string]bool{"image": true, "video": true, "post": true}
	sourceKeys = map[string]bool{"x": true, "pinterest": true, "youtube": true, "web": true}
	savedRange = map[string]bool{"today": true, "yesterday": true, "week": true, "month": true}
)

// stringsOf is query.ts `strings`: the entries that are strings with
// something other than whitespace in them.
func stringsOf(v any) []string {
	arr, ok := v.([]any)
	if !ok {
		return nil
	}
	var out []string
	for _, e := range arr {
		if s, ok := e.(string); ok && jscompat.Trim(s) != "" {
			out = append(out, s)
		}
	}
	return out
}

func normalizeSite(raw string) string {
	s := strings.ToLower(jscompat.Trim(raw))
	s = schemeRE.ReplaceAllString(s, "")
	s = wwwRE.ReplaceAllString(s, "")
	return afterHost.ReplaceAllString(s, "")
}

func normalizeHandle(raw string) bool {
	h := strings.TrimPrefix(jscompat.Trim(raw), "@")
	return handleRE.MatchString(h)
}

func anyOf(values []string, keep func(string) bool) bool {
	for _, v := range values {
		if keep(v) {
			return true
		}
	}
	return false
}

func ruleIsSet(raw json.RawMessage) bool {
	if len(raw) == 0 {
		return false
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return false
	}
	q, ok := v.(map[string]any)
	if !ok {
		return false
	}
	filters, _ := q["filters"].(map[string]any)
	if filters == nil {
		filters = map[string]any{}
	}
	if len(stringsOf(q["words"])) > 0 || len(stringsOf(q["phrases"])) > 0 || len(stringsOf(q["exclude"])) > 0 {
		return true
	}
	if anyOf(stringsOf(q["sites"]), func(s string) bool { return normalizeSite(s) != "" }) {
		return true
	}
	if anyOf(stringsOf(q["authors"]), normalizeHandle) {
		return true
	}
	if anyOf(stringsOf(filters["types"]), func(s string) bool { return itemTypes[s] }) {
		return true
	}
	if anyOf(stringsOf(q["kinds"]), func(s string) bool { return mediaKinds[s] }) {
		return true
	}
	if anyOf(stringsOf(filters["sources"]), func(s string) bool { return sourceKeys[s] }) {
		return true
	}
	if s, ok := q["saved"].(string); ok && savedRange[s] {
		return true
	}
	if len(stringsOf(q["decks"])) > 0 {
		return true
	}
	if s, ok := q["in"].(string); ok && (s == "deck" || s == "loose") {
		return true
	}
	if len(stringsOf(filters["spaces"])) > 0 || len(stringsOf(filters["tagIds"])) > 0 {
		return true
	}
	return filters["untagged"] == true
}
