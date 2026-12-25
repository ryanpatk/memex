package capture

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of capture/share.ts: what another app shared, as a link or text.

const (
	ShareNoteMax = 200
	ShareTextMax = 10_000
)

// SharePayload is what a share sheet sends.
type SharePayload struct {
	Text  any // string or anything else (ignored)
	URL   any
	Title any
}

// SharedContent is parseSharedContent's answer: Kind "link", "text" or "empty".
type SharedContent struct {
	Kind  string  `json:"kind"`
	URL   string  `json:"url,omitempty"`
	Title *string `json:"title,omitempty"`
	Note  *string `json:"note,omitempty"`
	Text  string  `json:"text,omitempty"`
}

const jsSpaceClass = `\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}`

var (
	urlInText   = regexp.MustCompile(`(?i)https?://[^` + jsSpaceClass + `<>"'“”‘’]+`)
	trailPunct  = regexp.MustCompile(`[.,;:!?'"»”’\]}>]+$`)
	noteEdges   = regexp.MustCompile(`^[` + jsSpaceClass + `\-–—|:·•]+|[` + jsSpaceClass + `\-–—|:·•]+$`)
	quotedWhole = regexp.MustCompile(`^["“'‘](.*)["”'’]$`)
)

func trimSharedURL(raw string) string {
	u := trailPunct.ReplaceAllString(raw, "")
	for strings.HasSuffix(u, ")") && strings.Count(u, "(") < strings.Count(u, ")") {
		u = u[:len(u)-1]
	}
	return u
}

// URLsInText is urlsInText: every http(s) URL in the text, in order, once.
func URLsInText(text string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, raw := range urlInText.FindAllString(text, -1) {
		u := trimSharedURL(raw)
		if HTTPURL(u) == "" || seen[u] {
			continue
		}
		seen[u] = true
		out = append(out, u)
	}
	return out
}

func oneLine(s string) string { return jscompat.Trim(jscompat.CollapseSpace(s)) }

func cleanNote(s string) string {
	n := noteEdges.ReplaceAllString(oneLine(s), "")
	n = quotedWhole.ReplaceAllString(n, "$1")
	return jscompat.Trim(n)
}

func cleanTitle(v any) *string {
	s, ok := v.(string)
	if !ok {
		return nil
	}
	t := oneLine(s)
	if t == "" {
		return nil
	}
	t = jscompat.Slice(t, Limits.Title)
	return &t
}

// ParseSharedContent is parseSharedContent.
func ParseSharedContent(p SharePayload) SharedContent {
	text := ""
	if s, ok := p.Text.(string); ok {
		text = jscompat.Slice(jscompat.Trim(s), ShareTextMax)
	}
	found := URLsInText(text)
	url := HTTPURL(p.URL)
	if url == "" && len(found) == 1 {
		url = found[0]
	}
	if url != "" {
		others := 0
		for _, u := range found {
			if u != url {
				others++
			}
		}
		rest := ""
		if text != "" {
			re := regexp.MustCompile(regexp.QuoteMeta(url) + `[.,;:!?'"»”’\]}>)]*`)
			rest = cleanNote(re.ReplaceAllString(text, " "))
		}
		if others == 0 && jscompat.Len(rest) <= ShareNoteMax {
			out := SharedContent{Kind: "link", URL: url, Title: cleanTitle(p.Title)}
			if rest != "" {
				out.Note = &rest
			}
			return out
		}
		if strings.Contains(text, url) {
			return SharedContent{Kind: "text", Text: text}
		}
		return SharedContent{Kind: "text", Text: text + "\n" + url}
	}
	if text != "" {
		return SharedContent{Kind: "text", Text: text}
	}
	return SharedContent{Kind: "empty"}
}

// MarshalJSON writes the shape the TypeScript returns: a link always carries
// title and note (null when absent).
func (c SharedContent) MarshalJSON() ([]byte, error) {
	switch c.Kind {
	case "link":
		return json.Marshal(struct {
			Kind  string  `json:"kind"`
			URL   string  `json:"url"`
			Title *string `json:"title"`
			Note  *string `json:"note"`
		}{c.Kind, c.URL, c.Title, c.Note})
	case "text":
		return json.Marshal(struct {
			Kind string `json:"kind"`
			Text string `json:"text"`
		}{c.Kind, c.Text})
	}
	return json.Marshal(struct {
		Kind string `json:"kind"`
	}{c.Kind})
}
