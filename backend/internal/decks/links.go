package decks

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// A link as the rule matcher sees it: stream/items.ts' linkToItem over the
// columns ruleDeckLinks reads, plus what links.ts, sources.ts and
// linkContent.ts work out from them. Each answer is worked out once.

type linkItem struct {
	id          string
	key         string // itemKey('link', id)
	url         string
	title       *string
	description *string
	favicon     *string
	source      *string
	excerpt     *string
	contentMeta json.RawMessage
	createdAt   string
	tags        []string // tag ids, deduplicated (mergeTags)

	metaDone bool
	meta     *contentMeta
	postDone bool
	post     bool
	hayDone  bool
	hay      string
}

func itemKey(kind, id string) string { return kind + ":" + id }

// newLinkItem is linkToItem for a row of ruleDeckLinks' select.
func newLinkItem(l LibraryLink) *linkItem {
	var tags []string
	seen := map[string]bool{}
	add := func(id string) {
		if !seen[id] {
			seen[id] = true
			tags = append(tags, id)
		}
	}
	if l.TagID != nil && *l.TagID != "" {
		add(*l.TagID)
	}
	for _, id := range l.LinkTags {
		add(id)
	}
	return &linkItem{
		id: l.ID, key: itemKey("link", l.ID), url: l.URL, title: l.Title, description: l.Description,
		favicon: l.FaviconURL, source: l.Source, excerpt: l.Excerpt, contentMeta: l.ContentMeta,
		createdAt: l.CreatedAt, tags: tags,
	}
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// ── links.ts ──

func withProtocol(url string) string {
	if strings.Contains(url, "://") {
		return url
	}
	return "https://" + url
}

func trimWWW(host string) string { return strings.TrimPrefix(host, "www.") }

// getHostname is getHostname(url, removeWww).
func getHostname(url string, removeWww bool) string {
	if url == "" {
		return "Unknown"
	}
	if u, ok := parseWebURL(withProtocol(url)); ok {
		if removeWww {
			return trimWWW(u.Hostname)
		}
		return u.Hostname
	}
	cleaned := stripHTTPScheme(url)
	if i := strings.IndexByte(cleaned, '/'); i >= 0 {
		cleaned = cleaned[:i]
	}
	if removeWww {
		cleaned = trimWWW(cleaned)
	}
	if cleaned == "" {
		return "Unknown"
	}
	return cleaned
}

// stripHTTPScheme is .replace(/^https?:\/\//, ”) (case-sensitive).
func stripHTTPScheme(s string) string {
	if strings.HasPrefix(s, "http://") {
		return s[len("http://"):]
	}
	if strings.HasPrefix(s, "https://") {
		return s[len("https://"):]
	}
	return s
}

func trimTrailingSlashes(s string) string { return strings.TrimRight(s, "/") }

// getUrlLabel's fallback (its try fails exactly when getUrlTitle's does).
func urlLabelFallback(url string) string {
	s := trimTrailingSlashes(trimWWW(stripHTTPScheme(url)))
	if s == "" {
		return "Unknown"
	}
	return s
}

// getUrlTitle is getUrlTitle.
func getUrlTitle(url string) string {
	u, ok := parseWebURL(withProtocol(url))
	if !ok {
		return urlLabelFallback(url)
	}
	path := strings.Trim(safeDecode(u.Pathname), "/")
	if path != "" {
		return path + u.Search
	}
	return trimWWW(u.Hostname)
}

func lowerNoScheme(s string) string {
	return trimTrailingSlashes(stripHTTPScheme(strings.ToLower(jscompat.Trim(s))))
}

// isBareUrlTitle: a stored title that's only the host or the URL.
func isBareUrlTitle(title, url string) bool {
	normalized := lowerNoScheme(title)
	if normalized == "" {
		return true
	}
	host := strings.ToLower(getHostname(url, false))
	return normalized == host || normalized == trimWWW(host) || normalized == lowerNoScheme(url)
}

// getLinkTitle is getLinkTitle(link) (no scraped title).
func getLinkTitle(l *linkItem) string {
	if l.title != nil {
		if stored := jscompat.Trim(*l.title); stored != "" && !isBareUrlTitle(stored, l.url) {
			return decodeHTMLEntities(stored)
		}
	}
	return getUrlTitle(l.url)
}

// ── sources.ts ──

var (
	pinterestHost = regexp.MustCompile(`(^|\.)pinterest\.|^pin\.it$`)
	xHost         = regexp.MustCompile(`^(x|twitter)\.com$`)
	youtubeHost   = regexp.MustCompile(`(^|\.)youtube\.com$|^youtu\.be$`)
)

// sourceOf is sourceOf(link).key.
func sourceOf(l *linkItem) string {
	host := trimWWW(getHostname(l.url, true))
	platform, _, _ := strings.Cut(deref(l.source), ":")
	switch {
	case platform == "pinterest" || pinterestHost.MatchString(host):
		return "pinterest"
	case platform == "x" || xHost.MatchString(host):
		return "x"
	case platform == "youtube" || youtubeHost.MatchString(host):
		return "youtube"
	}
	return "web"
}

// ── linkContent.ts ──

type contentMeta struct {
	kind         string
	authorName   string
	authorHandle string
	quotedText   string
}

// linkContentMeta is linkContentMeta → parseContentMeta, keeping only what
// the matcher reads (kind, author name and handle, quoted text).
func (l *linkItem) linkContentMeta() *contentMeta {
	if l.metaDone {
		return l.meta
	}
	l.metaDone = true
	l.meta = parseContentMeta(l.contentMeta)
	return l.meta
}

func parseContentMeta(raw json.RawMessage) *contentMeta {
	if len(raw) == 0 {
		return nil
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil || value == nil {
		return nil
	}
	if s, ok := value.(string); ok {
		value = nil
		if err := json.Unmarshal([]byte(s), &value); err != nil {
			return nil
		}
	}
	r, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	meta := &contentMeta{}
	if k, _ := r["kind"].(string); k == "x-post" || k == "page" {
		meta.kind = k
	}
	if a, ok := r["author"].(map[string]any); ok {
		name := a["name"]
		if s, ok := name.(string); ok {
			name = decodeHTMLEntities(s)
		}
		meta.authorName = contentText(name, 100)
		meta.authorHandle = normalizeHandle(a["handle"])
	}
	if q, ok := r["quoted"].(map[string]any); ok {
		meta.quotedText = capExcerpt(q["text"], 300)
	}
	return meta
}

var (
	xHosts     = map[string]bool{"x.com": true, "twitter.com": true, "mobile.twitter.com": true, "mobile.x.com": true}
	maybeXHost = regexp.MustCompile(`(?i)x\.com|twitter\.com|%|[^ -~]`)
	digitsID   = regexp.MustCompile(`^\d{1,20}$`)
	xOrTwitter = regexp.MustCompile(`(^|\.)(x|twitter)\.com$`)
)

// xPostHandle is xPostRef(url): ok when the address is an X post; handle ""
// for /i/web/status/<id>.
func xPostHandle(rawURL string) (handle string, ok bool) {
	if rawURL == "" || !maybeXHost.MatchString(rawURL) {
		return "", false
	}
	u, parsed := parseWebURL(rawURL)
	if !parsed || !xHosts[trimWWW(strings.ToLower(u.Hostname))] {
		return "", false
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
		return "", id != "" && digitsID.MatchString(id)
	}
	if len(parts) < 3 || (parts[1] != "status" && parts[1] != "statuses") {
		return "", false
	}
	h := normalizeHandle(parts[0])
	if h != "" && digitsID.MatchString(parts[2]) {
		return h, true
	}
	return "", false
}

// isXPost is isXPost: read as one, saved from X, or an X status address.
func (l *linkItem) isXPost() bool {
	if l.postDone {
		return l.post
	}
	l.postDone = true
	kind := ""
	if m := l.linkContentMeta(); m != nil {
		kind = m.kind
	}
	_, ref := xPostHandle(l.url)
	src := deref(l.source)
	l.post = kind == "x-post" || ref ||
		((l.source != nil && (src == "x" || src == "x:bookmark")) && kind != "page" && xOrTwitter.MatchString(getHostname(l.url, true)))
	return l.post
}

// authorHandle is authorHandle: cardAuthor's handle, lower case, or "".
func (l *linkItem) authorHandle() string {
	if m := l.linkContentMeta(); m != nil && (m.authorName != "" || m.authorHandle != "") {
		return strings.ToLower(m.authorHandle)
	}
	h, _ := xPostHandle(l.url)
	return strings.ToLower(h)
}

// cardDescription is cardDescription.
func (l *linkItem) cardDescription() string {
	return decodeHTMLEntities(jscompat.Trim(deref(l.description)))
}

// ── query.ts ──

var (
	videoHosts = regexp.MustCompile(`(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|tiktok\.com|dailymotion\.com|loom\.com)$`)
	imageHosts = regexp.MustCompile(`(^|\.)(pinterest\.[a-z.]+|pin\.it|imgur\.com|flickr\.com|unsplash\.com|dribbble\.com|are\.na)$`)
	imagePath  = regexp.MustCompile(`(?i)\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)`)
	videoPath  = regexp.MustCompile(`(?i)\.(mp4|mov|webm|m4v)(\?|#|$)`)
)

// siteOf is siteOf: a card's host as the Site facet shows it.
func siteOf(url string) string { return normalizeSite(getHostname(url, true)) }

// mediaKindOf is mediaKindOf: "video", "image" or "".
func (l *linkItem) mediaKindOf() string {
	host := siteOf(l.url)
	source := sourceOf(l)
	if source == "youtube" || videoHosts.MatchString(host) || videoPath.MatchString(l.url) {
		return "video"
	}
	if source == "pinterest" || imageHosts.MatchString(host) || imagePath.MatchString(l.url) {
		return "image"
	}
	return ""
}

// haystack is itemHaystack for a link: every field folded, one per line.
func (l *linkItem) haystack() string {
	if l.hayDone {
		return l.hay
	}
	l.hayDone = true
	meta := l.linkContentMeta()
	excerpt := ""
	if l.excerpt != nil && *l.excerpt != "" {
		excerpt = decodeHTMLEntities(*l.excerpt)
	}
	name, handle, quoted := "", "", ""
	if meta != nil {
		name = meta.authorName
		if meta.authorHandle != "" {
			handle = "@" + meta.authorHandle
		}
		quoted = meta.quotedText
	}
	l.hay = foldText(strings.Join([]string{
		getLinkTitle(l), excerpt, name, handle, getHostname(l.url, true), l.url, l.cardDescription(), quoted,
	}, "\n"))
	return l.hay
}
