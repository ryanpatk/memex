// Package pgjson holds column types whose JSON is byte-for-byte what
// PostgREST (Supabase's REST API) sends, so a client reading the Go backend
// sees exactly what it saw from Supabase.
package pgjson

import (
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

// PostgresLayout is Postgres' JSON form of a timestamptz in a UTC session:
// microseconds with trailing zeros dropped (and the dot when there are
// none), then +00:00. to_json('2026-01-02 03:04:05.12+00'::timestamptz)
// is "2026-01-02T03:04:05.12+00:00".
const PostgresLayout = "2006-01-02T15:04:05.999999-07:00"

// Time is a nullable timestamptz column.
type Time struct {
	Time  time.Time
	Valid bool
}

// At makes a valid Time.
func At(t time.Time) Time { return Time{Time: t, Valid: true} }

// ScanTimestamptz implements pgtype.TimestamptzScanner.
func (t *Time) ScanTimestamptz(v pgtype.Timestamptz) error {
	if !v.Valid {
		*t = Time{}
		return nil
	}
	if v.InfinityModifier != pgtype.Finite {
		return errors.New("pgjson: infinite timestamptz is not supported")
	}
	*t = Time{Time: v.Time, Valid: true}
	return nil
}

// TimestamptzValue implements pgtype.TimestamptzValuer.
func (t Time) TimestamptzValue() (pgtype.Timestamptz, error) {
	return pgtype.Timestamptz{Time: t.Time, Valid: t.Valid}, nil
}

// String is the PostgREST form, or "" when NULL.
func (t Time) String() string {
	if !t.Valid {
		return ""
	}
	return t.Time.UTC().Format(PostgresLayout)
}

// MarshalJSON writes null or the PostgREST form.
func (t Time) MarshalJSON() ([]byte, error) {
	if !t.Valid {
		return []byte("null"), nil
	}
	return []byte(`"` + t.String() + `"`), nil
}

// CursorKey is the value as Postgres reads it back exactly (a keyset
// cursor): RFC 3339 with every microsecond, or "infinity" for NULL, which is
// how the queries sort a NULL created_at (first under DESC).
func (t Time) CursorKey() string {
	if !t.Valid {
		return "infinity"
	}
	return t.Time.UTC().Format(time.RFC3339Nano)
}
