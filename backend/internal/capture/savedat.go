package capture

import (
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of capture/savedAt.ts and sync/snowflake.ts.

var (
	// SavedAtMin is SAVED_AT_MIN (2005-01-01), ms.
	SavedAtMin = time.Date(2005, 1, 1, 0, 0, 0, 0, time.UTC).UnixMilli()
	// PostedAtMin is POSTED_AT_MIN (1991-01-01), ms.
	PostedAtMin = time.Date(1991, 1, 1, 0, 0, 0, 0, time.UTC).UnixMilli()
)

// SavedAtSkewMs is SAVED_AT_SKEW_MS.
const SavedAtSkewMs = 5 * 60_000

var isoRE = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$`)

var isoParts = regexp.MustCompile(`^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-])(\d{2}):?(\d{2}))$`)

// parseISOms is Date.parse for the strings isoRE accepts, plus the calendar
// check realCalendarDate makes (an impossible date is "not real" either way).
func parseISOms(value string) (int64, bool) {
	m := isoParts.FindStringSubmatch(value)
	if m == nil {
		return 0, false
	}
	atoi := func(s string) int { n, _ := strconv.Atoi(s); return n }
	y, mo, d, h, mi := atoi(m[1]), atoi(m[2]), atoi(m[3]), atoi(m[4]), atoi(m[5])
	s := 0
	if m[6] != "" {
		s = atoi(m[6])
	}
	if mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59 {
		return 0, false
	}
	day := time.Date(y, time.Month(mo), d, 0, 0, 0, 0, time.UTC)
	if day.Month() != time.Month(mo) || day.Day() != d {
		return 0, false
	}
	ms := 0
	if m[7] != "" {
		frac := (m[7] + "00")[:3]
		ms = atoi(frac)
	}
	offset := 0
	if m[8] != "Z" {
		oh, om := atoi(m[10]), atoi(m[11])
		if oh > 23 || om > 59 {
			return 0, false
		}
		offset = (oh*60 + om) * 60_000
		if m[9] == "-" {
			offset = -offset
		}
	}
	t := time.Date(y, time.Month(mo), d, h, mi, s, ms*int(time.Millisecond), time.UTC)
	return t.UnixMilli() - int64(offset), true
}

// TimeResult is a SavedAtResult: Value nil when absent, Err set on refusal.
type TimeResult struct {
	Value *string
	Err   string
}

func isoDay(ms int64) string { return jscompat.ISOms(ms)[:10] }

// ParseCaptureTime is parseCaptureTime.
func ParseCaptureTime(value any, field string, min int64, now int64) TimeResult {
	if value == nil {
		return TimeResult{}
	}
	if s, ok := value.(string); ok && s == "" {
		return TimeResult{}
	}
	s, ok := value.(string)
	if !ok || jscompat.Len(s) > 40 || !isoRE.MatchString(jscompat.Trim(s)) {
		return TimeResult{Err: field + " must be an ISO 8601 date-time with a time zone"}
	}
	ms, ok := parseISOms(jscompat.Trim(s))
	if !ok {
		return TimeResult{Err: field + " is not a real date"}
	}
	if ms > now+SavedAtSkewMs {
		return TimeResult{Err: field + " is in the future"}
	}
	if ms < min {
		return TimeResult{Err: field + " is before " + isoDay(min)}
	}
	iso := jscompat.ISOms(ms)
	return TimeResult{Value: &iso}
}

// ParseSavedAt is parseSavedAt (field "savedAt" unless given).
func ParseSavedAt(value any, now int64, field string) TimeResult {
	if field == "" {
		field = "savedAt"
	}
	return ParseCaptureTime(value, field, SavedAtMin, now)
}

// ParsePostedAt is parsePostedAt.
func ParsePostedAt(value any, now int64) TimeResult {
	return ParseCaptureTime(value, "postedAt", PostedAtMin, now)
}

// CaptureDates are a capture's resolved dates.
type CaptureDates struct {
	PostedAt        *string
	PlatformSavedAt *string
}

// ParseCaptureDates is parseCaptureDates; err non-empty on refusal.
func ParseCaptureDates(body map[string]any, source string, sourceID *string, now int64) (CaptureDates, string) {
	posted := ParsePostedAt(body["postedAt"], now)
	if posted.Err != "" {
		return CaptureDates{}, posted.Err
	}
	platform := ParseSavedAt(body["platformSavedAt"], now, "platformSavedAt")
	if platform.Err != "" {
		return CaptureDates{}, platform.Err
	}
	legacy := ParseSavedAt(body["savedAt"], now, "")
	if legacy.Err != "" {
		return CaptureDates{}, legacy.Err
	}
	newFields := body["postedAt"] != nil || body["platformSavedAt"] != nil
	if source == SourceX {
		var id any
		if sourceID != nil {
			id = *sourceID
		}
		if p := XPostedAt(id, now); p != nil {
			return CaptureDates{PostedAt: p}, ""
		}
		return CaptureDates{PostedAt: posted.Value}, ""
	}
	out := CaptureDates{PostedAt: posted.Value, PlatformSavedAt: platform.Value}
	if out.PlatformSavedAt == nil && !newFields {
		out.PlatformSavedAt = legacy.Value
	}
	return out, ""
}

// ResyncCreatedAt is resyncCreatedAt.
func ResyncCreatedAt(d CaptureDates, fallback string) string {
	if d.PlatformSavedAt != nil {
		return *d.PlatformSavedAt
	}
	if d.PostedAt != nil {
		return *d.PostedAt
	}
	return fallback
}

// ── snowflake.ts ──

// XEpochMs is X_EPOCH_MS.
const XEpochMs = 1288834974657

// XSnowflakeMinID is X_SNOWFLAKE_MIN_ID.
const XSnowflakeMinID = 100_000_000_000

var digits20 = regexp.MustCompile(`^\d{1,20}$`)

func snowflakeID(id any) (uint64, bool) {
	var text string
	switch v := id.(type) {
	case string:
		text = v
	case int64:
		text = strconv.FormatInt(v, 10)
	default:
		f, ok := jsNumber(v)
		if !ok {
			return 0, false
		}
		text = jsNumberString(f)
	}
	if !digits20.MatchString(text) {
		return 0, false
	}
	n, err := strconv.ParseUint(text, 10, 64)
	if err != nil {
		return 0, false
	}
	return n, true
}

// SnowflakeMs is snowflakeMs.
func SnowflakeMs(id any) (int64, bool) {
	n, ok := snowflakeID(id)
	if !ok {
		return 0, false
	}
	return int64(n>>22) + XEpochMs, true
}

// XPostedAt is xPostedAt: an X post's time from its id, or nil.
func XPostedAt(postID any, now int64) *string {
	n, ok := snowflakeID(postID)
	if !ok || n < XSnowflakeMinID {
		return nil
	}
	ms := int64(n>>22) + XEpochMs
	if ms > now+5*60_000 {
		return nil
	}
	iso := jscompat.ISOms(ms)
	return &iso
}

func jsNumberString(f float64) string {
	if f == 0 {
		return "0"
	}
	abs := f
	if abs < 0 {
		abs = -abs
	}
	if abs >= 1e21 || abs < 1e-6 {
		s := strconv.FormatFloat(f, 'e', -1, 64)
		mant, exp, _ := strings.Cut(s, "e")
		if exp[0] == '+' || exp[0] == '-' {
			sign := exp[:1]
			exp = strings.TrimLeft(exp[1:], "0")
			if exp == "" {
				exp = "0"
			}
			return mant + "e" + sign + exp
		}
		return s
	}
	return strconv.FormatFloat(f, 'f', -1, 64)
}
