package pgjson

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestTimeMarshalsLikePostgREST(t *testing.T) {
	ny, _ := time.LoadLocation("America/New_York")
	cases := []struct {
		in   Time
		want string
	}{
		{Time{}, `null`},
		{At(time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)), `"2026-01-02T03:04:05+00:00"`},
		{At(time.Date(2026, 1, 2, 3, 4, 5, 120000000, time.UTC)), `"2026-01-02T03:04:05.12+00:00"`},
		{At(time.Date(2026, 1, 2, 3, 4, 5, 123456000, time.UTC)), `"2026-01-02T03:04:05.123456+00:00"`},
		// Another zone is written in UTC, as a UTC session does.
		{At(time.Date(2026, 1, 1, 22, 4, 5, 0, ny)), `"2026-01-02T03:04:05+00:00"`},
	}
	for _, c := range cases {
		got, err := json.Marshal(c.in)
		if err != nil {
			t.Fatal(err)
		}
		if string(got) != c.want {
			t.Errorf("Marshal(%v) = %s, want %s", c.in, got, c.want)
		}
	}
}

func TestTimeScanAndCursorKey(t *testing.T) {
	var v Time
	if err := v.ScanTimestamptz(pgtype.Timestamptz{}); err != nil || v.Valid {
		t.Fatalf("NULL scanned as %v, %v", v, err)
	}
	if v.CursorKey() != "infinity" {
		t.Errorf("NULL cursor key = %q", v.CursorKey())
	}
	at := time.Date(2026, 3, 4, 5, 6, 7, 891000, time.UTC)
	if err := v.ScanTimestamptz(pgtype.Timestamptz{Time: at, Valid: true}); err != nil || !v.Valid {
		t.Fatalf("scan: %v %v", v, err)
	}
	if got := v.CursorKey(); got != "2026-03-04T05:06:07.000891Z" {
		t.Errorf("cursor key = %q", got)
	}
	if err := v.ScanTimestamptz(pgtype.Timestamptz{Valid: true, InfinityModifier: pgtype.Infinity}); err == nil {
		t.Error("infinity should not scan")
	}
}
