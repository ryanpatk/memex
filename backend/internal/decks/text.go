package decks

import (
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Small text helpers from packages/core, copied here (unexported) so this
// package stands alone: linkContent.ts' text/normalizeHandle/tidyText/
// capExcerpt, search.ts' foldText, decodeURIComponent and Date.parse.

// contentText is linkContent's text(): a trimmed string cut to max, or "".
func contentText(v any, max int) string {
	s, ok := v.(string)
	if !ok {
		return ""
	}
	t := jscompat.Trim(s)
	if t == "" {
		return ""
	}
	return jscompat.Slice(t, max)
}

var handleRE = regexp.MustCompile(`^[A-Za-z0-9_]{1,15}$`)

// normalizeHandle is normalizeHandle: an X handle without the @, or "".
func normalizeHandle(raw any) string {
	s, ok := raw.(string)
	if !ok {
		return ""
	}
	h := strings.TrimPrefix(jscompat.Trim(s), "@")
	if handleRE.MatchString(h) {
		return h
	}
	return ""
}

var (
	controlChars  = regexp.MustCompile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
	inlineSpaceRE = regexp.MustCompile("[ \t\u00a0]+")
	manyNewlines  = regexp.MustCompile(`\n{3,}`)
)

// tidyText is tidyText.
func tidyText(raw string) string {
	s := strings.ReplaceAll(raw, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	s = controlChars.ReplaceAllString(s, "")
	lines := strings.Split(s, "\n")
	for i, line := range lines {
		lines[i] = jscompat.Trim(inlineSpaceRE.ReplaceAllString(line, " "))
	}
	s = manyNewlines.ReplaceAllString(strings.Join(lines, "\n"), "\n\n")
	return jscompat.Trim(s)
}

// capExcerpt is capExcerpt(raw, max) with atWord false (all parseQuoted uses).
func capExcerpt(raw any, max int) string {
	s, ok := raw.(string)
	if !ok {
		return ""
	}
	tidy := tidyText(decodeHTMLEntities(s))
	if jscompat.Len(tidy) <= max {
		return tidy
	}
	return jscompat.Slice(tidy, max)
}

// foldText is search.ts' foldText: NFD, combining marks U+0300–U+036F
// dropped, lower case.
func foldText(text string) string {
	d := norm.NFD.String(text)
	var b strings.Builder
	b.Grow(len(d))
	for _, r := range d {
		if r >= 0x300 && r <= 0x36f {
			continue
		}
		b.WriteRune(r)
	}
	return strings.ToLower(b.String())
}

// decodeURIComponent is JavaScript's: ok false where it would throw
// (a malformed escape, or escapes that aren't UTF-8).
func decodeURIComponent(s string) (string, bool) {
	if !strings.Contains(s, "%") {
		return s, true
	}
	var b strings.Builder
	for i := 0; i < len(s); {
		if s[i] != '%' {
			b.WriteByte(s[i])
			i++
			continue
		}
		lead, ok := escapedByte(s, i)
		if !ok {
			return "", false
		}
		i += 3
		if lead < 0x80 {
			b.WriteByte(lead)
			continue
		}
		var n int
		switch {
		case lead&0xe0 == 0xc0:
			n = 2
		case lead&0xf0 == 0xe0:
			n = 3
		case lead&0xf8 == 0xf0:
			n = 4
		default:
			return "", false
		}
		seq := []byte{lead}
		for k := 1; k < n; k++ {
			c, ok := escapedByte(s, i)
			if !ok || c&0xc0 != 0x80 {
				return "", false
			}
			seq = append(seq, c)
			i += 3
		}
		if !utf8.Valid(seq) {
			return "", false
		}
		b.Write(seq)
	}
	return b.String(), true
}

func escapedByte(s string, i int) (byte, bool) {
	if i+2 >= len(s) || s[i] != '%' || !isHex(s[i+1]) || !isHex(s[i+2]) {
		return 0, false
	}
	return unhex(s[i+1])<<4 | unhex(s[i+2]), true
}

// safeDecode is links.ts' safeDecode: decoded, or the input when it can't be.
func safeDecode(s string) string {
	if out, ok := decodeURIComponent(s); ok {
		return out
	}
	return s
}

// localeCompare stands in for String#localeCompare on ids and keys (ASCII:
// UUIDs and `link:<uuid>`), where it orders like a plain comparison.
func localeCompare(a, b string) int {
	return strings.Compare(a, b)
}

var isoDateRE = regexp.MustCompile(`^([+-]\d{6}|\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?)?$`)

// dateParse is Date.parse for the ISO forms PostgREST and the app write
// (date-only and zone-less date-times are read as UTC: the Worker's zone),
// plus Postgres' text form; ok false for NaN.
func dateParse(s string) (int64, bool) {
	if m := isoDateRE.FindStringSubmatch(s); m != nil {
		atoi := func(x string, def int) int {
			if x == "" {
				return def
			}
			n := 0
			for _, c := range strings.TrimLeft(x, "+-") {
				n = n*10 + int(c-'0')
			}
			if strings.HasPrefix(x, "-") {
				n = -n
			}
			return n
		}
		y, mo, d := atoi(m[1], 0), atoi(m[2], 1), atoi(m[3], 1)
		h, mi, sec := atoi(m[4], 0), atoi(m[5], 0), atoi(m[6], 0)
		if mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || sec > 59 || (h == 24 && (mi > 0 || sec > 0 || m[7] != "")) {
			return 0, false
		}
		ms := 0
		if m[7] != "" {
			ms = atoi((m[7] + "00")[:3], 0)
		}
		out := time.Date(y, time.Month(mo), d, h, mi, sec, ms*int(time.Millisecond), time.UTC).UnixMilli()
		if m[8] != "" && m[8] != "Z" {
			sign := 1
			if m[8][0] == '-' {
				sign = -1
			}
			oh, om := atoi(m[8][1:3], 0), atoi(m[8][4:6], 0)
			out -= int64(sign * (oh*60 + om) * 60_000)
		}
		return out, true
	}
	for _, layout := range []string{
		"2006-01-02 15:04:05Z07:00",
		"2006-01-02 15:04:05.999999999Z07:00",
		"2006-01-02 15:04:05.999999999-07",
		"2006-01-02 15:04:05-07",
		"2006-01-02T15:04:05.999999999-07",
		"2006-01-02T15:04:05-07",
	} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UnixMilli(), true
		}
	}
	return 0, false
}
