package agent

import (
	"fmt"
	"regexp"
	"strings"
	"time"
)

var typeRank = map[string]int{TypeLink: 0, TypeNote: 1, TypeTask: 2, TypeJot: 3}

var canonicalRE = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(?:Z|[+-]00(?::?00)?)$`)

// CanonicalTimestamp is canonicalTimestamp: one fixed-width UTC form
// (2026-11-01T09:30:00.123456Z) so string order is time order.
func CanonicalTimestamp(value string) (string, error) {
	if m := canonicalRE.FindStringSubmatch(value); m != nil {
		frac := (m[3] + "000000")[:6]
		return m[1] + "T" + m[2] + "." + frac + "Z", nil
	}
	ms, ok := dateParse(value)
	if !ok {
		return "", fmt.Errorf("Not a timestamp: %s", value)
	}
	return time.UnixMilli(ms).UTC().Format("2006-01-02T15:04:05.000") + "000Z", nil
}

// CanonicalTime is CanonicalTimestamp for a time.Time (microseconds kept).
func CanonicalTime(t time.Time) string {
	return t.UTC().Format("2006-01-02T15:04:05.000000Z")
}

// KeyOf is keyOf.
func KeyOf(r Record) PageKey { return PageKey{At: r.CreatedAt, Type: r.Type, ID: r.ID} }

// CompareKeys is compareKeys: ascending order of positions.
func CompareKeys(a, b PageKey) int {
	if a.At != b.At {
		if a.At < b.At {
			return -1
		}
		return 1
	}
	if a.Type != b.Type {
		return typeRank[a.Type] - typeRank[b.Type]
	}
	switch {
	case a.ID == b.ID:
		return 0
	case a.ID < b.ID:
		return -1
	}
	return 1
}

// CompareInScan is compareInScan: negative when a comes first in the scan.
func CompareInScan(a, b PageKey, direction string) int {
	if direction == Asc {
		return CompareKeys(a, b)
	}
	return CompareKeys(b, a)
}

// IsAfterCursor is isAfterCursor.
func IsAfterCursor(key, cursor PageKey, direction string) bool {
	return CompareInScan(key, cursor, direction) > 0
}

// Bound is keysetBound's answer: the created_at condition that selects
// exactly the rows after a cursor in one type's table:
// `created_at Op At OR (TieID != "" AND created_at = At AND id TieOp TieID)`.
type Bound struct {
	Op    string // lt · lte · gt · gte
	At    string
	TieID string // "" when no tie clause applies
	TieOp string // lt · gt
}

// KeysetBound is keysetBound.
func KeysetBound(itemType string, cursor PageKey, direction string) Bound {
	down := direction == Desc
	strict := "gt"
	if down {
		strict = "lt"
	}
	if itemType == cursor.Type {
		return Bound{Op: strict, At: cursor.At, TieID: cursor.ID, TieOp: strict}
	}
	var typeAfter bool
	if down {
		typeAfter = typeRank[itemType] < typeRank[cursor.Type]
	} else {
		typeAfter = typeRank[itemType] > typeRank[cursor.Type]
	}
	op := strict
	if typeAfter {
		if down {
			op = "lte"
		} else {
			op = "gte"
		}
	}
	return Bound{Op: op, At: cursor.At, TieOp: strict}
}

var cursorRE = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)~([a-z]+)~([0-9a-fA-F-]{36})$`)

// EncodeCursor is encodeCursor: `<at>~<type>~<id>`.
func EncodeCursor(k PageKey) string { return k.At + "~" + k.Type + "~" + k.ID }

// DecodeCursor is decodeCursor: the position a cursor names, or nil.
func DecodeCursor(c string) *PageKey {
	m := cursorRE.FindStringSubmatch(c)
	if m == nil || !IsItemType(m[2]) || !IsUUID(m[3]) {
		return nil
	}
	return &PageKey{At: m[1], Type: m[2], ID: strings.ToLower(m[3])}
}
