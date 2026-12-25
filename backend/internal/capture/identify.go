package capture

import (
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of capture/identify.ts and capture/urlKey.ts.

// Source keys (CONTEXT.md → Sources).
const (
	SourceX         = "x"
	SourcePinterest = "pinterest"
	SourceYouTube   = "youtube"
	SourceWeb       = "web"
)

// SourceKeys is SOURCE_KEYS.
var SourceKeys = []string{SourceX, SourcePinterest, SourceYouTube, SourceWeb}

func isSourceKey(s string) bool {
	return s == SourceX || s == SourcePinterest || s == SourceYouTube || s == SourceWeb
}

// Identified is which platform item a URL points at.
type Identified struct {
	Source string
	// SourceID is the platform's own id; nil for the open web.
	SourceID *string
	// URL is canonical for platform items, the input otherwise.
	URL string
	// FallbackImage is a picture that always exists (YouTube thumbnails), or nil.
	FallbackImage *string
}

var sourceIDPatterns = map[string]*regexp.Regexp{
	SourceX:         regexp.MustCompile(`^\d{1,25}$`),
	SourcePinterest: regexp.MustCompile(`^\d{1,25}$`),
	SourceYouTube:   regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`),
}

// IsValidSourceID is isValidSourceId for x, pinterest and youtube.
func IsValidSourceID(source, id string) bool {
	re, ok := sourceIDPatterns[source]
	return ok && re.MatchString(id)
}

var (
	xHost         = regexp.MustCompile(`(?i)^(?:www\.|mobile\.)?(?:x|twitter)\.com$`)
	pinterestHost = regexp.MustCompile(`(?i)^(?:[a-z]{2,3}\.|www\.)?pinterest\.(?:com|[a-z]{2,3}(?:\.[a-z]{2})?)$`)
	youtubeHost   = regexp.MustCompile(`(?i)^(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com$`)
	youtuBeHost   = regexp.MustCompile(`(?i)^(?:www\.)?youtu\.be$`)
	xHandleRE     = regexp.MustCompile(`^[A-Za-z0-9_]{1,15}$`)
	pinIDRE       = regexp.MustCompile(`^(?:.*--)?(\d{1,25})$`)
)

// CanonicalURL is the URL memex stores for a platform item.
func CanonicalURL(source, id string, handle string) string {
	switch source {
	case SourceX:
		if handle != "" {
			return "https://x.com/" + handle + "/status/" + id
		}
		return "https://x.com/i/web/status/" + id
	case SourcePinterest:
		return "https://www.pinterest.com/pin/" + id + "/"
	case SourceYouTube:
		return "https://www.youtube.com/watch?v=" + id
	}
	return ""
}

func platformItem(source, id, handle string) Identified {
	out := Identified{Source: source, SourceID: &id, URL: CanonicalURL(source, id, handle)}
	if source == SourceYouTube {
		img := "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"
		out.FallbackImage = &img
	}
	return out
}

func pathSegments(pathname string) []string {
	out := []string{}
	for _, s := range strings.Split(pathname, "/") {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}

// IdentifySource is identifySource.
func IdentifySource(url string) Identified {
	web := Identified{Source: SourceWeb, URL: url}
	u, ok := parseWebURL(url)
	if !ok {
		return web
	}
	host := u.Hostname
	segments := pathSegments(u.Pathname)
	seg := func(i int) string {
		if i >= 0 && i < len(segments) {
			return segments[i]
		}
		return ""
	}

	if xHost.MatchString(host) {
		at := -1
		for i, s := range segments {
			if s == "status" {
				at = i
				break
			}
		}
		if at > 0 {
			id := seg(at + 1)
			if id != "" && IsValidSourceID(SourceX, id) {
				handle := ""
				if at == 1 && xHandleRE.MatchString(segments[0]) && segments[0] != "i" {
					handle = segments[0]
				}
				return platformItem(SourceX, id, handle)
			}
		}
		return web
	}

	if pinterestHost.MatchString(host) || host == "pin.it" {
		if seg(0) == "pin" && seg(1) != "" {
			if m := pinIDRE.FindStringSubmatch(segments[1]); m != nil {
				return platformItem(SourcePinterest, m[1], "")
			}
		}
		return web
	}

	if youtubeHost.MatchString(host) {
		v, hasV := u.SearchParam("v")
		if seg(0) == "watch" && hasV && v != "" && IsValidSourceID(SourceYouTube, v) {
			return platformItem(SourceYouTube, v, "")
		}
		switch seg(0) {
		case "shorts", "embed", "live", "v":
			if seg(1) != "" && IsValidSourceID(SourceYouTube, segments[1]) {
				return platformItem(SourceYouTube, segments[1], "")
			}
		}
		return web
	}

	if youtuBeHost.MatchString(host) && seg(0) != "" && IsValidSourceID(SourceYouTube, segments[0]) {
		return platformItem(SourceYouTube, segments[0], "")
	}
	return web
}

// LegacyIDFragments is legacyIdFragments.
func LegacyIDFragments(source string, id *string) []string {
	if id == nil || *id == "" {
		return []string{}
	}
	switch source {
	case SourceX:
		return []string{"/status/" + *id}
	case SourcePinterest:
		return []string{"/pin/" + *id, "--" + *id}
	case SourceYouTube:
		return []string{"v=" + *id, "youtu.be/" + *id, "/shorts/" + *id, "/embed/" + *id, "/live/" + *id}
	}
	return []string{}
}

// URLHasFragment is urlHasFragment.
func URLHasFragment(url, fragment string) bool {
	from := 0
	for {
		i := strings.Index(url[from:], fragment)
		if i < 0 {
			return false
		}
		at := from + i
		next := at + len(fragment)
		if next >= len(url) || strings.IndexByte("/?&#", url[next]) >= 0 {
			return true
		}
		from = at + 1
	}
}

// ── urlKey.ts ──

var trackingParams = map[string]bool{
	"fbclid": true, "gclid": true, "gclsrc": true, "dclid": true, "msclkid": true, "twclid": true, "li_fat_id": true, "mc_cid": true, "mc_eid": true,
	"igshid": true, "igsh": true, "ref_src": true, "ref_url": true, "si": true, "feature": true, "pp": true, "_hsenc": true, "_hsmi": true, "mkt_tok": true,
	"yclid": true, "wt_mc": true, "cmpid": true, "spm": true, "share_id": true, "ttclid": true,
}

func isTracking(name string) bool {
	key := strings.ToLower(name)
	return strings.HasPrefix(key, "utm_") || trackingParams[key]
}

// safeDecode is decodeURIComponent, or the input when it throws (bad escapes or bad UTF-8).
func safeDecode(value string) string {
	b := make([]byte, 0, len(value))
	for i := 0; i < len(value); i++ {
		if value[i] != '%' {
			b = append(b, value[i])
			continue
		}
		if i+2 >= len(value) || !isHex(value[i+1]) || !isHex(value[i+2]) {
			return value
		}
		b = append(b, unhex(value[i+1])<<4|unhex(value[i+2]))
		i += 2
	}
	if !utf8.Valid(b) {
		return value
	}
	return string(b)
}

func parseHTTP(url string) (*webURL, bool) { return parseWebURL(jscompat.Trim(url)) }

var hashRouteRE = regexp.MustCompile(`^#[!/]`)

// NormalizeURLKey is normalizeUrlKey; ok false for anything that isn't http(s).
func NormalizeURLKey(url string) (string, bool) {
	u, ok := parseHTTP(url)
	if !ok {
		return "", false
	}
	host := strings.TrimPrefix(strings.ToLower(u.Hostname), "www.")
	port := ""
	if u.Port != "" && u.Port != "80" && u.Port != "443" {
		port = ":" + u.Port
	}
	path := strings.TrimRight(u.Pathname, "/")
	var params []string
	for _, pair := range strings.Split(strings.TrimPrefix(u.Search, "?"), "&") {
		if pair == "" {
			continue
		}
		name, _, _ := strings.Cut(pair, "=")
		if isTracking(safeDecode(name)) {
			continue
		}
		params = append(params, pair)
	}
	sortUTF16(params)
	query := ""
	if len(params) > 0 {
		query = "?" + strings.Join(params, "&")
	}
	hash := ""
	if hashRouteRE.MatchString(u.Hash) {
		hash = u.Hash
	}
	return host + port + path + query + hash, true
}

// sortUTF16 sorts like Array#sort's default (UTF-16 code unit order).
func sortUTF16(s []string) {
	sort.SliceStable(s, func(i, j int) bool { return lessUTF16(s[i], s[j]) })
}

func lessUTF16(a, b string) bool {
	ua, ub := jscompat.Units(a), jscompat.Units(b)
	for i := 0; i < len(ua) && i < len(ub); i++ {
		if ua[i] != ub[i] {
			return ua[i] < ub[i]
		}
	}
	return len(ua) < len(ub)
}

var (
	schemeHostRE = regexp.MustCompile(`(?i)^https?://[^/?#]+`)
	wwwPrefixRE  = regexp.MustCompile(`(?i)^www\.`)
)

// URLVariants is urlVariants: at most 9 spellings an older row might have stored.
func URLVariants(url string) []string {
	trimmed := jscompat.Trim(url)
	u, ok := parseHTTP(trimmed)
	if !ok {
		return []string{trimmed}
	}
	rest := schemeHostRE.ReplaceAllString(trimmed, "")
	host := wwwPrefixRE.ReplaceAllString(u.Host(), "")
	seen := map[string]bool{}
	out := []string{}
	add := func(s string) {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	add(trimmed)
	for _, scheme := range []string{"https", "http"} {
		for _, h := range []string{host, "www." + host} {
			base := scheme + "://" + h + rest
			add(base)
			if !strings.ContainsAny(rest, "?#") {
				if strings.HasSuffix(base, "/") {
					add(strings.TrimRight(base, "/"))
				} else {
					add(base + "/")
				}
			}
		}
	}
	if len(out) > 9 {
		out = out[:9]
	}
	return out
}

// LinkURLKey is linkUrlKey.
func LinkURLKey(url string, urlKey *string) string {
	if urlKey != nil {
		return *urlKey
	}
	if k, ok := NormalizeURLKey(url); ok {
		return k
	}
	return jscompat.Trim(url)
}
