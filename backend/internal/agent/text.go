package agent

import (
	"regexp"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Limits is AGENT_LIMITS (text.ts).
var Limits = struct {
	PageDefault, PageMax, JournalPageDefault, JournalPageMax, JournalRangeDays, StatsRangeDays,
	StatsDayBuckets, StatsRowsPerType, RecentMax, QueryChars, MaxTerms, TermChars, TitleChars,
	ExcerptChars, ContentChars, FullTextChars, ScanBatch, MaxScans int
}{
	PageDefault: 20, PageMax: 50, JournalPageDefault: 50, JournalPageMax: 100, JournalRangeDays: 92,
	StatsRangeDays: 731, StatsDayBuckets: 366, StatsRowsPerType: 5000, RecentMax: 25, QueryChars: 200,
	MaxTerms: 6, TermChars: 64, TitleChars: 300, ExcerptChars: 280, ContentChars: 1500,
	FullTextChars: 20_000, ScanBatch: 100, MaxScans: 5,
}

var termStripRE = regexp.MustCompile("[*%\\\\\u0000-\u001f\u007f]")

// SearchTerms is searchTerms: lower-cased words, no wildcards, deduped, capped.
func SearchTerms(query string) []string {
	q := termStripRE.ReplaceAllString(jscompat.Slice(query, Limits.QueryChars), " ")
	seen := map[string]bool{}
	out := []string{}
	for _, w := range jscompat.Fields(q) {
		t := strings.ToLower(jscompat.Slice(w, Limits.TermChars))
		if t == "" || seen[t] {
			continue
		}
		seen[t] = true
		out = append(out, t)
		if len(out) == Limits.MaxTerms {
			break
		}
	}
	return out
}

// MatchesTerms is matchesTerms: every term appears in at least one field.
func MatchesTerms(fields []*string, terms []string) bool {
	var hay []string
	for _, f := range fields {
		if f != nil && *f != "" {
			hay = append(hay, strings.ToLower(*f))
		}
	}
	for _, t := range terms {
		found := false
		for _, h := range hay {
			if strings.Contains(h, t) {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

// Clip is clip: cut to max characters on a word boundary when one is near, with an ellipsis.
func Clip(text string, max int) string {
	if jscompat.Len(text) <= max {
		return text
	}
	cut := jscompat.Slice(text, max)
	space := lastIndex16(cut, " ")
	if float64(space) > float64(max)*0.8 {
		cut = jscompat.Slice(cut, space)
	}
	return jscompat.TrimEnd(cut) + "…"
}

// lastIndex16 is String#lastIndexOf in UTF-16 units (-1 when absent).
func lastIndex16(s, sub string) int {
	i := strings.LastIndex(s, sub)
	if i < 0 {
		return -1
	}
	return jscompat.Len(s[:i])
}

// FirstLine is firstLine: the first non-empty trimmed line.
func FirstLine(text string) string {
	for _, l := range strings.Split(text, "\n") {
		if t := jscompat.Trim(l); t != "" {
			return t
		}
	}
	return ""
}
