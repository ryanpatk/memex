package decks

import (
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/idna"
)

// webURL is what `new URL(…)` gives JavaScript: a WHATWG URL parse. Copied
// from internal/capture (http and https) and widened to the other schemes a
// saved link can carry: ws, wss and ftp parse like http; file keeps an
// optional host; any other scheme has an opaque host (case kept) or none.
type webURL struct {
	Protocol string // "https:", "ftp:", "obsidian:"…
	Username string
	Password string
	Hostname string // lowercase, punycode, IPv4 normalised
	Port     string // "" for the scheme's default
	Pathname string // at least "/"
	Search   string // "" or "?…"
	Hash     string // "" or "#…"
	query    string // the query without "?", "" when none (null) or empty
}

// Host is hostname plus ":port" when there is one.
func (u *webURL) Host() string {
	if u.Port == "" {
		return u.Hostname
	}
	return u.Hostname + ":" + u.Port
}

// Href is the serialised URL.
func (u *webURL) Href() string {
	var b strings.Builder
	b.WriteString(u.Protocol)
	b.WriteString("//")
	if u.Username != "" || u.Password != "" {
		b.WriteString(u.Username)
		if u.Password != "" {
			b.WriteString(":")
			b.WriteString(u.Password)
		}
		b.WriteString("@")
	}
	b.WriteString(u.Host())
	b.WriteString(u.Pathname)
	b.WriteString(u.Search)
	b.WriteString(u.Hash)
	return b.String()
}

// SearchParam is url.searchParams.get(name): the first value, decoded as a form.
func (u *webURL) SearchParam(name string) (string, bool) {
	if u.query == "" {
		return "", false
	}
	for _, pair := range strings.Split(u.query, "&") {
		if pair == "" {
			continue
		}
		k, v, _ := strings.Cut(pair, "=")
		if formDecode(k) == name {
			return formDecode(v), true
		}
	}
	return "", false
}

func formDecode(s string) string {
	return percentDecodeString(strings.ReplaceAll(s, "+", " "))
}

// percentDecode is the URL standard's percent-decode: invalid escapes stay as they are.
func percentDecode(s string) []byte {
	out := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == '%' && i+2 < len(s) && isHex(s[i+1]) && isHex(s[i+2]) {
			out = append(out, unhex(s[i+1])<<4|unhex(s[i+2]))
			i += 2
			continue
		}
		out = append(out, c)
	}
	return out
}

// percentDecodeString decodes as UTF-8 without BOM, invalid sequences becoming U+FFFD.
func percentDecodeString(s string) string {
	return strings.ToValidUTF8(string(percentDecode(s)), "\ufffd")
}

func isHex(c byte) bool {
	return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
}

func unhex(c byte) byte {
	switch {
	case c >= '0' && c <= '9':
		return c - '0'
	case c >= 'a' && c <= 'f':
		return c - 'a' + 10
	default:
		return c - 'A' + 10
	}
}

const upperHex = "0123456789ABCDEF"

// percentEncode encodes every byte for which enc says so, and every non-ASCII byte.
func percentEncode(s string, enc func(byte) bool) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 0x80 || c < 0x20 || c == 0x7f || enc(c) {
			b.WriteByte('%')
			b.WriteByte(upperHex[c>>4])
			b.WriteByte(upperHex[c&15])
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}

func inPathSet(c byte) bool {
	switch c {
	case ' ', '"', '#', '<', '>', '?', '`', '{', '}', '^':
		return true
	}
	return false
}

func inSpecialQuerySet(c byte) bool {
	switch c {
	case ' ', '"', '#', '<', '>', '\'':
		return true
	}
	return false
}

func inFragmentSet(c byte) bool {
	switch c {
	case ' ', '"', '<', '>', '`':
		return true
	}
	return false
}

func inUserinfoSet(c byte) bool {
	if inPathSet(c) {
		return true
	}
	switch c {
	case '/', ':', ';', '=', '@', '[', '\\', ']', '|':
		return true
	}
	return false
}

// parseWebURL is `new URL(input)` for http and https; ok false where
// JavaScript would throw, or for any other scheme.
func parseWebURL(input string) (*webURL, bool) {
	if !utf8.ValidString(input) {
		input = strings.ToValidUTF8(input, "\ufffd")
	}
	// Leading and trailing C0 controls and spaces go; tabs and newlines anywhere.
	input = strings.TrimFunc(input, func(r rune) bool { return r <= 0x20 })
	input = strings.Map(func(r rune) rune {
		if r == '\t' || r == '\n' || r == '\r' {
			return -1
		}
		return r
	}, input)

	colon := strings.IndexByte(input, ':')
	if colon <= 0 {
		return nil, false
	}
	scheme := input[:colon]
	if !isAlpha(scheme[0]) {
		return nil, false
	}
	for i := 1; i < len(scheme); i++ {
		c := scheme[i]
		if !isAlpha(c) && !(c >= '0' && c <= '9') && c != '+' && c != '-' && c != '.' {
			return nil, false
		}
	}
	scheme = strings.ToLower(scheme)
	defaultPort, special := specialSchemes[scheme]
	if !special {
		return parseOpaqueURL(scheme, input[colon+1:])
	}
	u := &webURL{Protocol: scheme + ":"}
	rest := strings.TrimLeft(input[colon+1:], "/\\")

	end := strings.IndexAny(rest, "/\\?#")
	if end < 0 {
		end = len(rest)
	}
	authority, rest := rest[:end], rest[end:]
	if at := strings.LastIndexByte(authority, '@'); at >= 0 {
		info := authority[:at]
		authority = authority[at+1:]
		user, pass, _ := strings.Cut(info, ":")
		u.Username = percentEncode(user, inUserinfoSet)
		u.Password = percentEncode(pass, inUserinfoSet)
	}
	hostPart, portPart := authority, ""
	if strings.HasPrefix(authority, "[") {
		close := strings.IndexByte(authority, ']')
		if close < 0 {
			return nil, false
		}
		hostPart = authority[:close+1]
		after := authority[close+1:]
		if after != "" {
			if after[0] != ':' {
				return nil, false
			}
			portPart = after[1:]
		}
	} else if i := strings.IndexByte(authority, ':'); i >= 0 {
		hostPart, portPart = authority[:i], authority[i+1:]
	}
	if hostPart == "" && scheme != "file" {
		return nil, false
	}
	if hostPart != "" {
		host, ok := parseHost(hostPart)
		if !ok {
			return nil, false
		}
		if !(scheme == "file" && host == "localhost") {
			u.Hostname = host
		}
	}
	if portPart != "" {
		for i := 0; i < len(portPart); i++ {
			if portPart[i] < '0' || portPart[i] > '9' {
				return nil, false
			}
		}
		n, err := strconv.ParseUint(strings.TrimLeft(portPart, "0"), 10, 32)
		if strings.TrimLeft(portPart, "0") == "" {
			n, err = 0, nil
		}
		if err != nil || n > 65535 {
			return nil, false
		}
		if scheme == "file" {
			return nil, false
		}
		if int(n) != defaultPort {
			u.Port = strconv.FormatUint(n, 10)
		}
	}

	path, query, fragment := rest, "", ""
	hasQuery, hasFragment := false, false
	if i := strings.IndexByte(path, '#'); i >= 0 {
		path, fragment, hasFragment = path[:i], path[i+1:], true
	}
	if i := strings.IndexByte(path, '?'); i >= 0 {
		path, query, hasQuery = path[:i], path[i+1:], true
	}
	u.Pathname = normalizePath(path)
	if hasQuery {
		q := percentEncode(query, inSpecialQuerySet)
		u.query = q
		if q != "" {
			u.Search = "?" + q
		}
	}
	if hasFragment {
		f := percentEncode(fragment, inFragmentSet)
		if f != "" {
			u.Hash = "#" + f
		}
	}
	return u, true
}

func isAlpha(c byte) bool { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') }

func normalizePath(path string) string {
	path = strings.ReplaceAll(path, "\\", "/")
	segments := strings.Split(strings.TrimPrefix(path, "/"), "/")
	out := make([]string, 0, len(segments))
	for i, seg := range segments {
		last := i == len(segments)-1
		switch strings.ToLower(seg) {
		case "..", ".%2e", "%2e.", "%2e%2e":
			if len(out) > 0 {
				out = out[:len(out)-1]
			}
			if last {
				out = append(out, "")
			}
		case ".", "%2e":
			if last {
				out = append(out, "")
			}
		default:
			out = append(out, percentEncode(seg, inPathSet))
		}
	}
	return "/" + strings.Join(out, "/")
}

var urlIDNA = idna.New(
	idna.MapForLookup(),
	idna.Transitional(false),
	idna.StrictDomainName(false),
	idna.CheckHyphens(false),
	idna.VerifyDNSLength(false),
	idna.RemoveLeadingDots(false),
)

func isForbiddenDomain(r rune) bool {
	if r <= 0x20 || r == 0x7f {
		return true
	}
	switch r {
	case '#', '%', '/', ':', '<', '>', '?', '@', '[', '\\', ']', '^', '|':
		return true
	}
	return false
}

func parseHost(raw string) (string, bool) {
	if strings.HasPrefix(raw, "[") {
		inner := strings.ToLower(raw[1 : len(raw)-1])
		if inner == "" || strings.Trim(inner, "0123456789abcdef:.") != "" {
			return "", false
		}
		return "[" + inner + "]", true
	}
	domain := percentDecodeString(raw)
	ascii := true
	for i := 0; i < len(domain); i++ {
		if domain[i] >= 0x80 {
			ascii = false
			break
		}
	}
	var host string
	if ascii && !strings.Contains(strings.ToLower(domain), "xn--") {
		host = strings.ToLower(domain)
	} else {
		h, err := urlIDNA.ToASCII(domain)
		if err != nil {
			return "", false
		}
		host = h
	}
	if host == "" {
		return "", false
	}
	for _, r := range host {
		if isForbiddenDomain(r) {
			return "", false
		}
	}
	if endsInNumber(host) {
		return parseIPv4(host)
	}
	return host, true
}

func endsInNumber(host string) bool {
	parts := strings.Split(host, ".")
	if parts[len(parts)-1] == "" {
		if len(parts) == 1 {
			return false
		}
		parts = parts[:len(parts)-1]
	}
	last := parts[len(parts)-1]
	if last != "" && strings.Trim(last, "0123456789") == "" {
		return true
	}
	if strings.HasPrefix(last, "0x") || strings.HasPrefix(last, "0X") {
		return strings.Trim(last[2:], "0123456789abcdefABCDEF") == ""
	}
	return false
}

func parseIPv4(host string) (string, bool) {
	parts := strings.Split(host, ".")
	if parts[len(parts)-1] == "" && len(parts) > 1 {
		parts = parts[:len(parts)-1]
	}
	if len(parts) > 4 {
		return "", false
	}
	nums := make([]uint64, len(parts))
	for i, p := range parts {
		if p == "" {
			return "", false
		}
		base := 10
		switch {
		case len(p) >= 2 && (p[:2] == "0x" || p[:2] == "0X"):
			p, base = p[2:], 16
		case len(p) >= 2 && p[0] == '0':
			p, base = p[1:], 8
		}
		if p == "" {
			nums[i] = 0
			continue
		}
		n, err := strconv.ParseUint(p, base, 64)
		if err != nil {
			return "", false
		}
		nums[i] = n
	}
	for i := 0; i < len(nums)-1; i++ {
		if nums[i] > 255 {
			return "", false
		}
	}
	last := nums[len(nums)-1]
	if last >= 1<<(8*(5-len(nums))) {
		return "", false
	}
	ip := last
	for i := 0; i < len(nums)-1; i++ {
		ip += nums[i] << (8 * (3 - i))
	}
	return strconv.FormatUint(ip>>24, 10) + "." + strconv.FormatUint(ip>>16&255, 10) + "." +
		strconv.FormatUint(ip>>8&255, 10) + "." + strconv.FormatUint(ip&255, 10), true
}

// specialSchemes are the WHATWG special schemes and their default ports (file has none).
var specialSchemes = map[string]int{"http": 80, "https": 443, "ws": 80, "wss": 443, "ftp": 21, "file": -1}

// parseOpaqueURL parses a non-special scheme's rest: `//host…` gives an opaque
// host (percent-encoded C0 controls, case kept); without `//` there is no host.
func parseOpaqueURL(scheme, rest string) (*webURL, bool) {
	u := &webURL{Protocol: scheme + ":"}
	path := rest
	if strings.HasPrefix(rest, "//") {
		rest = rest[2:]
		end := strings.IndexAny(rest, "/?#")
		if end < 0 {
			end = len(rest)
		}
		authority := rest[:end]
		path = rest[end:]
		if at := strings.LastIndexByte(authority, '@'); at >= 0 {
			info := authority[:at]
			authority = authority[at+1:]
			user, pass, _ := strings.Cut(info, ":")
			u.Username = percentEncode(user, inUserinfoSet)
			u.Password = percentEncode(pass, inUserinfoSet)
		}
		hostPart, portPart := authority, ""
		if i := strings.LastIndexByte(authority, ':'); i >= 0 && !strings.HasPrefix(authority, "[") {
			hostPart, portPart = authority[:i], authority[i+1:]
		}
		for _, r := range hostPart {
			if r != '%' && isForbiddenDomain(r) && r > 0x20 {
				return nil, false
			}
			if r == ' ' {
				return nil, false
			}
		}
		u.Hostname = percentEncode(hostPart, func(byte) bool { return false })
		if portPart != "" {
			for i := 0; i < len(portPart); i++ {
				if portPart[i] < '0' || portPart[i] > '9' {
					return nil, false
				}
			}
			n, err := strconv.ParseUint(portPart, 10, 32)
			if err != nil || n > 65535 {
				return nil, false
			}
			u.Port = strconv.FormatUint(n, 10)
		}
	}
	hasQuery, hasFragment := false, false
	query, fragment := "", ""
	if i := strings.IndexByte(path, '#'); i >= 0 {
		path, fragment, hasFragment = path[:i], path[i+1:], true
	}
	if i := strings.IndexByte(path, '?'); i >= 0 {
		path, query, hasQuery = path[:i], path[i+1:], true
	}
	if strings.HasPrefix(path, "/") {
		u.Pathname = normalizePath(path)
	} else {
		u.Pathname = percentEncode(path, func(byte) bool { return false })
	}
	if hasQuery {
		q := percentEncode(query, func(c byte) bool { return c == ' ' || c == '"' || c == '#' || c == '<' || c == '>' })
		u.query = q
		if q != "" {
			u.Search = "?" + q
		}
	}
	if hasFragment {
		if f := percentEncode(fragment, inFragmentSet); f != "" {
			u.Hash = "#" + f
		}
	}
	return u, true
}

// pathSegments is pathname.split('/').filter(Boolean).
func pathSegments(pathname string) []string {
	var out []string
	for _, s := range strings.Split(pathname, "/") {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}
