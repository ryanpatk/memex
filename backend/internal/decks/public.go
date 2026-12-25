package decks

import (
	"regexp"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of the share parts of packages/core/src/decks.ts.

// DeckNameMax is DECK_NAME_MAX.
const DeckNameMax = 80

// DeckShareLimits is DECK_SHARE_LIMITS: live shares per deck and per user,
// and the longest label.
var DeckShareLimits = struct{ PerDeck, PerUser, LabelMax int }{PerDeck: 5, PerUser: 50, LabelMax: 80}

var deckShareTokenRE = regexp.MustCompile(`^mxd_[A-Za-z0-9_-]{43}$`)

// IsDeckShareToken is isDeckShareToken.
func IsDeckShareToken(value string) bool { return deckShareTokenRE.MatchString(value) }

// PublicDeck is what a share link shows: the name and, in order, each link.
type PublicDeck struct {
	Name  string           `json:"name"`
	Links []PublicDeckLink `json:"links"`
}

// PublicDeckLink is one link of a PublicDeck (fields in toPublicDeck's order).
type PublicDeckLink struct {
	Title      string  `json:"title"`
	URL        string  `json:"url"`
	FaviconURL *string `json:"favicon_url"`
}

// openableURL is openableUrl: the href of an http(s) URL, else "", false.
func openableURL(raw *string) (string, bool) {
	if raw == nil {
		return "", false
	}
	value := jscompat.Trim(*raw)
	if len(value) < 7 {
		return "", false
	}
	lower := strings.ToLower(value[:min(len(value), 8)])
	if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
		return "", false
	}
	u, ok := parseWebURL(value)
	if !ok || (u.Protocol != "http:" && u.Protocol != "https:") {
		return "", false
	}
	return u.Href(), true
}

// deckLinkTitle is deckLinkTitle: the title, entities decoded and spaces
// collapsed, else the host.
func deckLinkTitle(title *string, url string) string {
	if title != nil && *title != "" {
		if t := jscompat.Trim(jscompat.CollapseSpace(decodeHTMLEntities(*title))); t != "" {
			return t
		}
	}
	return getHostname(url, true)
}

// ToPublicDeck is toPublicDeck: only http(s) links, an icon only when it is
// an http(s) URL too, a missing title shown as the host.
func ToPublicDeck(name string, links []PublicLink) PublicDeck {
	out := PublicDeck{Name: "Deck", Links: []PublicDeckLink{}}
	if t := jscompat.Trim(name); t != "" {
		out.Name = jscompat.Slice(t, DeckNameMax)
	}
	for _, l := range links {
		url, ok := openableURL(&l.URL)
		if !ok {
			continue
		}
		link := PublicDeckLink{Title: deckLinkTitle(l.Title, url), URL: url}
		if icon, ok := openableURL(l.FaviconURL); ok {
			link.FaviconURL = &icon
		}
		out.Links = append(out.Links, link)
	}
	return out
}
