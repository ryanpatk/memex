// Package jscompat reproduces the few JavaScript string and date behaviours
// the ported @memex/core rules depend on, so Go answers exactly what the
// TypeScript does: lengths and slices count UTF-16 code units (String#length,
// String#slice), `\s` and String#trim use JavaScript's whitespace set, and
// times print as Date#toISOString does.
package jscompat

import (
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"
)

// Len is s.length in JavaScript: UTF-16 code units.
func Len(s string) int {
	n := 0
	for _, r := range s {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

// Slice is s.slice(0, n) in JavaScript. A cut through a surrogate pair leaves
// JavaScript a lone surrogate, which UTF-8 can't hold; it becomes U+FFFD, as
// it does once JavaScript's string goes through JSON to any UTF-8 reader, so
// the result still counts n units.
func Slice(s string, n int) string {
	if n <= 0 {
		return ""
	}
	units := 0
	for i, r := range s {
		w := 1
		if r >= 0x10000 {
			w = 2
		}
		if units+w > n {
			if units < n {
				return s[:i] + "\ufffd"
			}
			return s[:i]
		}
		units += w
	}
	return s
}

// SliceFrom is s.slice(start) in JavaScript (start ≥ 0).
func SliceFrom(s string, start int) string {
	if start <= 0 {
		return s
	}
	units := 0
	for i, r := range s {
		if units >= start {
			return s[i:]
		}
		if r >= 0x10000 {
			units += 2
		} else {
			units++
		}
	}
	return ""
}

// Units is s as UTF-16 code units (for code that indexes like JavaScript).
func Units(s string) []uint16 { return utf16.Encode([]rune(s)) }

// FromUnits turns UTF-16 code units back into a string; lone surrogates become U+FFFD.
func FromUnits(u []uint16) string { return string(utf16.Decode(u)) }

// IsSpace reports whether r matches JavaScript's `\s` (WhiteSpace and LineTerminator).
func IsSpace(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0x00a0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff:
		return true
	}
	return r >= 0x2000 && r <= 0x200a
}

// Trim is String#trim.
func Trim(s string) string { return strings.TrimFunc(s, IsSpace) }

// TrimEnd is String#trimEnd.
func TrimEnd(s string) string { return strings.TrimRightFunc(s, IsSpace) }

// TrimStart is String#trimStart.
func TrimStart(s string) string { return strings.TrimLeftFunc(s, IsSpace) }

// CollapseSpace is s.replace(/\s+/g, ' ').
func CollapseSpace(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	inSpace := false
	for _, r := range s {
		if IsSpace(r) {
			if !inSpace {
				b.WriteByte(' ')
			}
			inSpace = true
			continue
		}
		inSpace = false
		b.WriteRune(r)
	}
	return b.String()
}

// Fields is s.split(/\s+/) with empty strings dropped (what callers filter(Boolean) to).
func Fields(s string) []string { return strings.FieldsFunc(s, IsSpace) }

// ISO is Date#toISOString: UTC, milliseconds, `Z`.
func ISO(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

// ISOms is new Date(ms).toISOString().
func ISOms(ms int64) string { return ISO(time.UnixMilli(ms)) }

// ValidUTF8 replaces invalid bytes so a string is safe to store and compare.
func ValidUTF8(s string) string {
	if utf8.ValidString(s) {
		return s
	}
	return strings.ToValidUTF8(s, "\ufffd")
}
