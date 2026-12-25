package agent

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	_ "time/tzdata" // IANA zones in distroless images
)

const dayMS = 86_400_000

var dayRE = regexp.MustCompile(`^(\d{4})-(\d{2})-(\d{2})$`)

// IsDay is isDay: a real calendar day in YYYY-MM-DD form.
func IsDay(v any) bool {
	s, ok := v.(string)
	if !ok {
		return false
	}
	m := dayRE.FindStringSubmatch(s)
	if m == nil {
		return false
	}
	y, _ := strconv.Atoi(m[1])
	mo, _ := strconv.Atoi(m[2])
	d, _ := strconv.Atoi(m[3])
	t := time.Date(y, time.Month(mo), d, 0, 0, 0, 0, time.UTC)
	return t.Year() == y && int(t.Month()) == mo && t.Day() == d
}

var (
	zoneCache sync.Map // string → *time.Location
	offsetRE  = regexp.MustCompile(`^([+-])(\d{2}):?(\d{2})$`)
)

// location resolves a zone name the way Intl.DateTimeFormat accepts it:
// IANA names (case-insensitively), UTC/GMT, and ±hh:mm offsets.
func location(name string) (*time.Location, bool) {
	if name == "" || len(name) > 64 || name == "Local" {
		return nil, false
	}
	if v, ok := zoneCache.Load(name); ok {
		return v.(*time.Location), true
	}
	var loc *time.Location
	if m := offsetRE.FindStringSubmatch(name); m != nil {
		h, _ := strconv.Atoi(m[2])
		mi, _ := strconv.Atoi(m[3])
		if h <= 23 && mi <= 59 {
			off := h*3600 + mi*60
			if m[1] == "-" {
				off = -off
			}
			loc = time.FixedZone(name, off)
		}
	} else if l, err := time.LoadLocation(name); err == nil {
		loc = l
	} else if l, err := time.LoadLocation(titleZone(name)); err == nil {
		loc = l
	} else if l, err := time.LoadLocation(strings.ToUpper(name)); err == nil {
		loc = l
	}
	if loc == nil {
		return nil, false
	}
	zoneCache.Store(name, loc)
	return loc, true
}

// titleZone capitalises each word of a zone name ("america/new_york" → "America/New_York").
func titleZone(name string) string {
	b := []byte(strings.ToLower(name))
	up := true
	for i, c := range b {
		if up && c >= 'a' && c <= 'z' {
			b[i] = c - 32
		}
		up = c == '/' || c == '_' || c == '-'
	}
	return string(b)
}

// IsTimeZone is isTimeZone.
func IsTimeZone(v any) bool {
	s, ok := v.(string)
	if !ok {
		return false
	}
	_, ok = location(s)
	return ok
}

func mustLoc(tz string) *time.Location {
	loc, ok := location(tz)
	if !ok {
		return time.UTC
	}
	return loc
}

func parseDay(day string) (int, int, int) {
	p := strings.SplitN(day, "-", 3)
	y, _ := strconv.Atoi(p[0])
	m, _ := strconv.Atoi(p[1])
	d, _ := strconv.Atoi(p[2])
	return y, m, d
}

// offsetMinutes is how far the zone is ahead of UTC at an instant, in minutes.
func offsetMinutes(ms int64, tz string) int64 {
	_, off := time.UnixMilli(ms).In(mustLoc(tz)).Zone()
	return int64(roundHalfUp(float64(off) / 60))
}

// DayOf is dayOf: the calendar day an instant (epoch ms) falls on in a zone.
func DayOf(ms int64, tz string) string {
	t := time.UnixMilli(ms).In(mustLoc(tz))
	return fmt.Sprintf("%04d-%02d-%02d", t.Year(), int(t.Month()), t.Day())
}

// DayOfString is dayOf for an ISO string.
func DayOfString(instant, tz string) string {
	ms, _ := dateParse(instant)
	return DayOf(ms, tz)
}

// DayStartMS is dayStartMs: epoch ms of local midnight starting day in tz.
func DayStartMS(day, tz string) int64 {
	y, m, d := parseDay(day)
	guess := time.Date(y, time.Month(m), d, 0, 0, 0, 0, time.UTC).UnixMilli()
	start := guess - offsetMinutes(guess, tz)*60_000
	again := offsetMinutes(start, tz)
	return guess - again*60_000
}

// AddDays is addDays: calendar arithmetic, zone-free.
func AddDays(day string, days int) string {
	y, m, d := parseDay(day)
	t := time.UnixMilli(time.Date(y, time.Month(m), d, 0, 0, 0, 0, time.UTC).UnixMilli() + int64(days)*dayMS).UTC()
	return fmt.Sprintf("%04d-%02d-%02d", t.Year(), int(t.Month()), t.Day())
}

// DaySpan is daySpan: inclusive count of days from from to to.
func DaySpan(from, to string) int {
	ms := func(day string) int64 {
		y, m, d := parseDay(day)
		return time.Date(y, time.Month(m), d, 0, 0, 0, 0, time.UTC).UnixMilli()
	}
	return int(roundHalfUp(float64(ms(to)-ms(from))/dayMS)) + 1
}

// BucketStart is bucketStart: the first day of the bucket (weeks start Monday).
func BucketStart(day, bucket string) string {
	switch bucket {
	case "day":
		return day
	case "month":
		return day[:7] + "-01"
	}
	y, m, d := parseDay(day)
	weekday := int(time.Date(y, time.Month(m), d, 0, 0, 0, 0, time.UTC).Weekday())
	return AddDays(day, -((weekday + 6) % 7))
}
