package agent

import (
	"regexp"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// ImageLimits is IMAGE_LIMITS.
var ImageLimits = struct{ PageDefault, PageMax, PerItem, AltChars int }{20, 50, 5, 200}

// Image is an AgentImage: a URL (never bytes) and where it came from.
type Image struct {
	URL  string  `json:"url"`
	Alt  *string `json:"alt"`
	Kind string  `json:"kind"` // preview · embedded
}

var mdImageAllRE = regexp.MustCompile(`!\[([^\]\n]{0,500})\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"\n]*")?\s*\)`)

// MarkdownImages is markdownImages: http(s) images embedded in markdown, in
// order, deduped, at most max.
func MarkdownImages(text *string, max int) []Image {
	if text == nil || *text == "" {
		return nil
	}
	out := []Image{}
	seen := map[string]bool{}
	for _, m := range mdImageAllRE.FindAllStringSubmatch(*text, -1) {
		u, ok := captureHTTPURL(m[2])
		if !ok || seen[u] {
			continue
		}
		seen[u] = true
		img := Image{URL: u, Kind: "embedded"}
		if alt := jscompat.Slice(jscompat.Trim(m[1]), ImageLimits.AltChars); alt != "" {
			img.Alt = &alt
		}
		out = append(out, img)
		if len(out) >= max {
			break
		}
	}
	return out
}
