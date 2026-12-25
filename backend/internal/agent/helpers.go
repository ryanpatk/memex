package agent

// Unexported ports of the few @memex/core helpers the agent services import
// from outside packages/core/src/agent: capture/input.ts (isUuid, httpUrl),
// entities.ts (decodeHtmlEntities), linkContent.ts (normalizeHandle,
// parseContentMeta and what it needs), sources.ts (hostOf, sourceOf),
// markdown.ts (stripMarkdown, markdownExcerpt, noteDisplayTitle).
// internal/capture ports some of the same; these copies keep this package
// free of that dependency until the two are deduplicated.

import (
	"encoding/json"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

var uuidRE = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// IsUUID is capture isUuid: a canonical 8-4-4-4-12 hex UUID (any version).
func IsUUID(v string) bool { return uuidRE.MatchString(v) }

// isUUIDValue is isUuid on an untyped JSON value.
func isUUIDValue(v any) (string, bool) {
	s, ok := v.(string)
	return s, ok && IsUUID(s)
}

const urlMax = 2048

// parseURL is `new URL(raw)` for absolute http(s)-ish URLs: nil when it
// would throw or has no host.
func parseURL(raw string) *url.URL {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" || u.Opaque != "" {
		return nil
	}
	return u
}

func isHTTPScheme(u *url.URL) bool {
	s := strings.ToLower(u.Scheme)
	return s == "http" || s == "https"
}

// captureHTTPURL is capture/input.ts httpUrl: the trimmed input when it is an
// http(s) URL with no whitespace, within 2048 characters, with a host.
func captureHTTPURL(value any) (string, bool) {
	s, ok := value.(string)
	if !ok {
		return "", false
	}
	v := jscompat.Trim(s)
	if v == "" || jscompat.Len(v) > urlMax {
		return "", false
	}
	lower := strings.ToLower(v)
	var rest string
	switch {
	case strings.HasPrefix(lower, "https://"):
		rest = v[8:]
	case strings.HasPrefix(lower, "http://"):
		rest = v[7:]
	default:
		return "", false
	}
	if rest == "" || strings.IndexFunc(rest, jscompat.IsSpace) >= 0 {
		return "", false
	}
	u := parseURL(v)
	if u == nil || u.Hostname() == "" {
		return "", false
	}
	return v, true
}

// href is URL#href for an http(s) URL: lowercase scheme and host, "/" for an
// empty path. (WHATWG also re-encodes some characters; those are rare in
// stored URLs and left as they are.)
func href(u *url.URL) string {
	c := *u
	c.Scheme = strings.ToLower(c.Scheme)
	c.Host = strings.ToLower(c.Host)
	if (c.Scheme == "https" && strings.HasSuffix(c.Host, ":443")) || (c.Scheme == "http" && strings.HasSuffix(c.Host, ":80")) {
		c.Host = c.Host[:strings.LastIndexByte(c.Host, ':')]
	}
	if c.Path == "" && c.RawPath == "" {
		c.Path = "/"
	}
	return c.String()
}

// contentText is linkContent.ts text(): trimmed, cut to max, undefined when empty.
func contentText(value any, max int) (string, bool) {
	s, ok := value.(string)
	if !ok {
		return "", false
	}
	t := jscompat.Trim(s)
	if t == "" {
		return "", false
	}
	return jscompat.Slice(t, max), true
}

// contentHTTPURL is linkContent.ts httpUrl(): the URL's href, or false.
func contentHTTPURL(value any) (string, bool) {
	raw, ok := contentText(value, 2000)
	if !ok {
		return "", false
	}
	u := parseURL(raw)
	if u == nil || !isHTTPScheme(u) {
		return "", false
	}
	return href(u), true
}

var handleRE = regexp.MustCompile(`^[A-Za-z0-9_]{1,15}$`)

// normalizeHandle is linkContent.ts normalizeHandle: an X handle without the @.
func normalizeHandle(raw any) (string, bool) {
	s, ok := raw.(string)
	if !ok {
		return "", false
	}
	h := strings.TrimPrefix(jscompat.Trim(s), "@")
	if !handleRE.MatchString(h) {
		return "", false
	}
	return h, true
}

// ── entities ───────────────────────────────────────────────────────────────

var namedEntities = map[string]string{
	"amp": "&", "AMP": "&", "lt": "<", "LT": "<", "gt": ">", "GT": ">", "quot": `"`, "QUOT": `"`, "apos": "'", "nbsp": "\u00a0",
	"hellip": "…", "mdash": "—", "ndash": "–", "rsquo": "’", "lsquo": "‘", "ldquo": "“", "rdquo": "”",
	"sbquo": "‚", "bdquo": "„", "laquo": "«", "raquo": "»", "lsaquo": "‹", "rsaquo": "›",
	"bull": "•", "middot": "·", "copy": "©", "COPY": "©", "reg": "®", "REG": "®", "trade": "™", "TRADE": "™",
	"deg": "°", "para": "¶", "sect": "§",
	"times": "×", "divide": "÷", "plusmn": "±", "minus": "−", "frac12": "½", "frac14": "¼", "frac34": "¾",
	"euro": "€", "pound": "£", "yen": "¥", "cent": "¢", "curren": "¤", "micro": "µ",
	"iexcl": "¡", "iquest": "¿", "ordf": "ª", "ordm": "º", "sup1": "¹", "sup2": "²", "sup3": "³", "not": "¬", "shy": "\u00ad", "macr": "¯", "acute": "´", "cedil": "¸", "uml": "¨", "brvbar": "¦",
	"sol": "/", "bsol": `\`, "num": "#", "percnt": "%", "commat": "@", "colon": ":", "semi": ";", "equals": "=", "plus": "+", "ast": "*",
	"lpar": "(", "rpar": ")", "lsqb": "[", "rsqb": "]", "lcub": "{", "rcub": "}", "lowbar": "_", "verbar": "|", "grave": "`",
	"ensp": "\u2002", "emsp": "\u2003", "thinsp": "\u2009", "zwnj": "\u200c", "zwj": "\u200d", "lrm": "\u200e", "rlm": "\u200f",
	"larr": "←", "rarr": "→", "uarr": "↑", "darr": "↓", "harr": "↔", "prime": "′", "Prime": "″", "infin": "∞", "ne": "≠", "le": "≤", "ge": "≥", "asymp": "≈", "dagger": "†", "Dagger": "‡", "permil": "‰", "loz": "◊", "hearts": "♥",
	"Agrave": "À", "Aacute": "Á", "Acirc": "Â", "Atilde": "Ã", "Auml": "Ä", "Aring": "Å", "AElig": "Æ", "Ccedil": "Ç",
	"Egrave": "È", "Eacute": "É", "Ecirc": "Ê", "Euml": "Ë", "Igrave": "Ì", "Iacute": "Í", "Icirc": "Î", "Iuml": "Ï",
	"ETH": "Ð", "Ntilde": "Ñ", "Ograve": "Ò", "Oacute": "Ó", "Ocirc": "Ô", "Otilde": "Õ", "Ouml": "Ö", "Oslash": "Ø",
	"Ugrave": "Ù", "Uacute": "Ú", "Ucirc": "Û", "Uuml": "Ü", "Yacute": "Ý", "THORN": "Þ", "szlig": "ß",
	"agrave": "à", "aacute": "á", "acirc": "â", "atilde": "ã", "auml": "ä", "aring": "å", "aelig": "æ", "ccedil": "ç",
	"egrave": "è", "eacute": "é", "ecirc": "ê", "euml": "ë", "igrave": "ì", "iacute": "í", "icirc": "î", "iuml": "ï",
	"eth": "ð", "ntilde": "ñ", "ograve": "ò", "oacute": "ó", "ocirc": "ô", "otilde": "õ", "ouml": "ö", "oslash": "ø",
	"ugrave": "ù", "uacute": "ú", "ucirc": "û", "uuml": "ü", "yacute": "ý", "thorn": "þ", "yuml": "ÿ",
	"OElig": "Œ", "oelig": "œ", "Scaron": "Š", "scaron": "š", "Yuml": "Ÿ", "fnof": "ƒ", "circ": "ˆ", "tilde": "˜",
}

var c1Map = map[int64]rune{
	0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6,
	0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c,
	0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
	0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
}

var entityRE = regexp.MustCompile(`&(?:#([0-9]{1,8})|#[xX]([0-9a-fA-F]{1,8})|([A-Za-z][A-Za-z0-9]{1,10}));`)

func fromCodePoint(code int64) string {
	if code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) {
		return "\ufffd"
	}
	if m, ok := c1Map[code]; ok {
		return string(m)
	}
	return string(rune(code))
}

func decodeOnce(v string) string {
	return entityRE.ReplaceAllStringFunc(v, func(whole string) string {
		m := entityRE.FindStringSubmatch(whole)
		switch {
		case m[1] != "":
			n, _ := strconv.ParseInt(m[1], 10, 64)
			return fromCodePoint(n)
		case m[2] != "":
			n, _ := strconv.ParseInt(m[2], 16, 64)
			return fromCodePoint(n)
		default:
			if s, ok := namedEntities[m[3]]; ok {
				return s
			}
			return whole
		}
	})
}

// decodeHTMLEntities is entities.ts decodeHtmlEntities (one level of double encoding).
func decodeHTMLEntities(v string) string {
	if v == "" || !strings.Contains(v, "&") {
		return v
	}
	once := decodeOnce(v)
	if once == v || !strings.Contains(once, "&") {
		return once
	}
	return decodeOnce(once)
}

// ── link content ───────────────────────────────────────────────────────────

const quotedTextMax = 300
const mediaMax = 4

var ctrlTidyRE = regexp.MustCompile("[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]")
var spaceRunRE = regexp.MustCompile("[ \t\u00a0]+")
var manyNewlinesRE = regexp.MustCompile(`\n{3,}`)

// tidyText is linkContent.ts tidyText.
func tidyText(raw string) string {
	s := strings.ReplaceAll(raw, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	s = ctrlTidyRE.ReplaceAllString(s, "")
	lines := strings.Split(s, "\n")
	for i, l := range lines {
		lines[i] = jscompat.Trim(spaceRunRE.ReplaceAllString(l, " "))
	}
	s = strings.Join(lines, "\n")
	s = manyNewlinesRE.ReplaceAllString(s, "\n\n")
	return jscompat.Trim(s)
}

// capExcerpt is linkContent.ts capExcerpt with atWord = false (the only use here).
func capExcerpt(raw any, max int) string {
	s, ok := raw.(string)
	if !ok {
		return ""
	}
	t := tidyText(decodeHTMLEntities(s))
	if jscompat.Len(t) <= max {
		return t
	}
	return jscompat.Slice(t, max)
}

var twimgPathRE = regexp.MustCompile(`^/(profile_images|default_profile_images)/`)

// isAvatarURL is linkContent.ts isAvatarUrl.
func isAvatarURL(raw string) bool {
	if raw == "" {
		return false
	}
	u := parseURL(raw)
	if u == nil {
		return false
	}
	return strings.ToLower(u.Hostname()) == "pbs.twimg.com" && twimgPathRE.MatchString(u.EscapedPath())
}

// ContentAuthor, ContentMedia, ContentQuoted and LinkContentMeta are the
// shape parseContentMeta promises (field order as linkContent.ts builds it).
type contentAuthor struct {
	Name   string `json:"name,omitempty"`
	Handle string `json:"handle,omitempty"`
	Avatar string `json:"avatar,omitempty"`
}

type contentQuoted struct {
	Text         string
	AuthorName   string
	AuthorHandle string
}

type linkContentMeta struct {
	Kind    string
	Source  string
	Author  *contentAuthor
	Quoted  *contentQuoted
	HasMeta bool
}

var contentSources = map[string]bool{"extension": true, "fxtwitter": true, "syndication": true, "oembed": true, "meta": true, "page": true}

func asRecord(v any) (map[string]any, bool) {
	m, ok := v.(map[string]any)
	return m, ok && m != nil
}

// parseContentMeta is linkContent.ts parseContentMeta, keeping only what the
// agent read service reads (kind, source, author name/handle, quoted text and
// handle). raw is the stored jsonb (any JSON) or a JSON string of it.
func parseContentMeta(raw json.RawMessage) *linkContentMeta {
	if len(raw) == 0 {
		return nil
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil
	}
	if s, ok := value.(string); ok {
		if err := json.Unmarshal([]byte(s), &value); err != nil {
			return nil
		}
	}
	rec, ok := asRecord(value)
	if !ok {
		return nil
	}
	meta := &linkContentMeta{HasMeta: true}
	if k, _ := rec["kind"].(string); k == "x-post" || k == "page" {
		meta.Kind = k
	}
	if s, _ := rec["source"].(string); contentSources[s] {
		meta.Source = s
	}
	if a, ok := asRecord(rec["author"]); ok {
		author := &contentAuthor{}
		nameVal := a["name"]
		if s, ok := nameVal.(string); ok {
			nameVal = decodeHTMLEntities(s)
		}
		if n, ok := contentText(nameVal, 100); ok {
			author.Name = n
		}
		if h, ok := normalizeHandle(a["handle"]); ok {
			author.Handle = h
		}
		if av, ok := contentHTTPURL(a["avatar"]); ok {
			author.Avatar = av
		}
		if author.Name != "" || author.Handle != "" || author.Avatar != "" {
			meta.Author = author
		}
	}
	if q, ok := asRecord(rec["quoted"]); ok {
		if text := capExcerpt(q["text"], quotedTextMax); text != "" {
			quoted := &contentQuoted{Text: text}
			if h, ok := normalizeHandle(q["author_handle"]); ok {
				quoted.AuthorHandle = h
			}
			nameVal := q["author_name"]
			if s, ok := nameVal.(string); ok {
				nameVal = decodeHTMLEntities(s)
			}
			if n, ok := contentText(nameVal, 100); ok {
				quoted.AuthorName = n
			}
			meta.Quoted = quoted
		}
	}
	return meta
}

// ── sources ────────────────────────────────────────────────────────────────

// hostnameOf is links.ts hostnameOf(url, removeWww = true).
func hostnameOf(raw string) string {
	with := raw
	if !strings.Contains(raw, "://") {
		with = "https://" + raw
	}
	if u := parseURL(with); u != nil && u.Host != "" {
		return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	}
	cleaned := raw
	if strings.HasPrefix(cleaned, "https://") {
		cleaned = cleaned[8:]
	} else if strings.HasPrefix(cleaned, "http://") {
		cleaned = cleaned[7:]
	}
	cleaned = strings.SplitN(cleaned, "/", 2)[0]
	cleaned = strings.TrimPrefix(cleaned, "www.")
	if cleaned == "" {
		return "Unknown"
	}
	return cleaned
}

// hostOf is sources.ts hostOf: the host without www.
func hostOf(raw string) string {
	if raw == "" {
		return "Unknown"
	}
	return strings.TrimPrefix(hostnameOf(raw), "www.")
}

var (
	pinterestHostRE = regexp.MustCompile(`(^|\.)pinterest\.|^pin\.it$`)
	xHostRE         = regexp.MustCompile(`^(x|twitter)\.com$`)
	youtubeHostRE   = regexp.MustCompile(`(^|\.)youtube\.com$|^youtu\.be$`)
)

// sourceKeyOf is sources.ts sourceOf(...).key.
func sourceKeyOf(rawURL string, source *string) string {
	host := hostOf(rawURL)
	platform := ""
	if source != nil {
		platform = strings.SplitN(*source, ":", 2)[0]
	}
	switch {
	case platform == "pinterest" || pinterestHostRE.MatchString(host):
		return "pinterest"
	case platform == "x" || xHostRE.MatchString(host):
		return "x"
	case platform == "youtube" || youtubeHostRE.MatchString(host):
		return "youtube"
	}
	return "web"
}

// ── markdown ───────────────────────────────────────────────────────────────

var (
	mdFenceRE   = regexp.MustCompile("```[^\n]*\n?")
	mdImageRE   = regexp.MustCompile(`!\[[^\]]*\]\([^)]*\)`)
	mdLinkRE    = regexp.MustCompile(`\[([^\]]+)\]\([^)]*\)`)
	mdEmphRE    = regexp.MustCompile("(\\*\\*|__|\\*|_|~~|`)")
	mdLeadRE    = regexp.MustCompile(`^[ \t\f\v\x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}\r\n]{0,3}(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)`)
	mdRuleRE    = regexp.MustCompile(`^\s*([-*_]\s*){3,}$`)
	jsSpaceRune = jscompat.IsSpace
)

// replaceLines applies a JS /^…/gm replacement line by line (JS `m` makes ^
// and $ match at line terminators; memex text only has \n).
func replaceLines(s string, re *regexp.Regexp, repl string) string {
	lines := strings.Split(s, "\n")
	for i, l := range lines {
		lines[i] = re.ReplaceAllString(l, repl)
	}
	return strings.Join(lines, "\n")
}

// stripMarkdown is markdown.ts stripMarkdown.
func stripMarkdown(source string) string {
	s := mdFenceRE.ReplaceAllString(source, "")
	s = mdImageRE.ReplaceAllString(s, "")
	s = mdLinkRE.ReplaceAllString(s, "$1")
	s = replaceLines(s, mdLeadRE, "")
	s = mdEmphRE.ReplaceAllString(s, "")
	s = replaceLines(s, mdRuleRE, "")
	s = jscompat.CollapseSpace(s)
	return jscompat.Trim(s)
}

// markdownExcerpt is markdown.ts markdownExcerpt.
func markdownExcerpt(source string, max int) string {
	stripped := stripMarkdown(source)
	if jscompat.Len(stripped) <= max {
		return stripped
	}
	return jscompat.TrimEnd(jscompat.Slice(stripped, max)) + "…"
}

// noteDisplayTitle is markdown.ts noteDisplayTitle.
func noteDisplayTitle(title *string, body string) string {
	if title != nil {
		if t := jscompat.Trim(*title); t != "" {
			return t
		}
	}
	for _, line := range strings.Split(body, "\n") {
		if s := stripMarkdown(line); s != "" {
			return s
		}
	}
	return "Untitled note"
}

// ── time ───────────────────────────────────────────────────────────────────

var isoLikeRE = regexp.MustCompile(`^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$`)

// dateParse is Date.parse for the ISO-like strings memex stores: date-only
// and zone-less date-times as V8 reads them (date-only as UTC, date-time
// without a zone as UTC here, since memex's servers run in UTC), and
// RFC 1123 / RFC 3339 variants. ok is false where Date.parse gives NaN.
func dateParse(s string) (int64, bool) {
	m := isoLikeRE.FindStringSubmatch(jscompat.Trim(s))
	if m == nil {
		for _, layout := range []string{time.RFC1123, time.RFC1123Z, time.RFC850, time.ANSIC, "Mon Jan 02 15:04:05 -0700 2006"} {
			if t, err := time.Parse(layout, jscompat.Trim(s)); err == nil {
				return t.UnixMilli(), true
			}
		}
		return 0, false
	}
	atoi := func(v string) int { n, _ := strconv.Atoi(v); return n }
	y, mo, d := atoi(m[1]), atoi(m[2]), atoi(m[3])
	h, mi, sec := atoi(m[4]), atoi(m[5]), atoi(m[6])
	if mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || sec > 59 {
		return 0, false
	}
	ms := 0
	if m[7] != "" {
		frac := (m[7] + "000")[:3]
		ms = atoi(frac)
	}
	t := time.Date(y, time.Month(mo), d, h, mi, sec, ms*1e6, time.UTC)
	off := 0
	if z := m[8]; z != "" && z != "Z" {
		zz := strings.ReplaceAll(z[1:], ":", "")
		off = atoi(zz[:2])*60 + atoi(zz[2:])
		if z[0] == '-' {
			off = -off
		}
	}
	return t.UnixMilli() - int64(off)*60_000, true
}

func roundHalfUp(x float64) float64 { return math.Floor(x + 0.5) }

// ParseDate is Date.parse for the timestamps memex stores (ISO 8601 and the
// shapes Postgres writes), in Unix milliseconds; false when it isn't a date.
func ParseDate(s string) (int64, bool) { return dateParse(s) }
