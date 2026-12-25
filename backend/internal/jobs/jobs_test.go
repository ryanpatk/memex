package jobs

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/riverqueue/river/rivertype"

	"github.com/ryanpatk/memex/backend/internal/capture"
)

func TestArgsShape(t *testing.T) {
	a := FetchLinkContentArgs{}
	if a.Kind() != "fetch_link_content" {
		t.Fatalf("kind %q", a.Kind())
	}
	opts := a.InsertOpts()
	if opts.MaxAttempts != MaxAttempts || !opts.UniqueOpts.ByArgs {
		t.Fatalf("insert opts %+v", opts)
	}
	if slices.Contains(opts.UniqueOpts.ByState, rivertype.JobStateCompleted) {
		t.Fatal("a completed read must not block a later one")
	}
	for _, s := range []rivertype.JobState{rivertype.JobStateAvailable, rivertype.JobStatePending, rivertype.JobStateRunning, rivertype.JobStateScheduled} {
		if !slices.Contains(opts.UniqueOpts.ByState, s) {
			t.Fatalf("River requires %s in ByState", s)
		}
	}
}

func TestArgsValidation(t *testing.T) {
	job := capture.EnrichJob{LinkID: "E1000000-0000-4000-8000-000000000001", URL: "https://example.test/x"}
	got, err := argsFor("A0000000-0000-4000-8000-00000000000A", job)
	if err != nil {
		t.Fatal(err)
	}
	if got.UserID != "a0000000-0000-4000-8000-00000000000a" || got.LinkID != "e1000000-0000-4000-8000-000000000001" {
		t.Fatalf("ids not normalised: %+v", got)
	}
	if _, err := argsFor("not-a-user", job); err == nil {
		t.Fatal("bad user id accepted")
	}
	if _, err := argsFor(got.UserID, capture.EnrichJob{LinkID: "x"}); err == nil {
		t.Fatal("bad link id accepted")
	}
}

// No scraper configured: nothing is built, enqueued or started.
func TestInertRunner(t *testing.T) {
	r, err := New(Config{})
	if err != nil {
		t.Fatal(err)
	}
	if r.Enabled() || r.Client() != nil {
		t.Fatal("runner should be inert without a scraper")
	}
	ctx := context.Background()
	if err := r.Start(ctx); err != nil {
		t.Fatal(err)
	}
	if err := r.Enqueue(ctx, capture.EnrichJob{LinkID: "bad"}, "bad"); err != nil {
		t.Fatalf("inert enqueue should be a no-op, got %v", err)
	}
	r.EnqueueEnrich(ctx, "bad", capture.EnrichJob{})
	if err := r.Stop(ctx); err != nil {
		t.Fatal(err)
	}
	var _ Enqueuer = r
	var _ Enqueuer = NoopEnqueuer{}
}

func TestNewNeedsStoresAndPool(t *testing.T) {
	if _, err := New(Config{ScraperURL: "http://127.0.0.1:1"}); err == nil {
		t.Fatal("missing pool accepted")
	}
}

func TestSchemaName(t *testing.T) {
	for _, bad := range []string{"public", "River", "a;b", "1x"} {
		if _, err := checkSchema(bad); err == nil {
			t.Fatalf("schema %q accepted", bad)
		}
	}
	if s, _ := checkSchema(""); s != "river" {
		t.Fatalf("default schema %q", s)
	}
}

// db/river/0001_river.sql is exactly what this River version generates.
func TestMigrationSQLCheckedIn(t *testing.T) {
	want, err := MigrationSQL("")
	if err != nil {
		t.Fatal(err)
	}
	_, file, _, _ := runtime.Caller(0)
	got, err := os.ReadFile(filepath.Join(filepath.Dir(file), "..", "..", "db", "river", "0001_river.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != want {
		t.Fatal("db/river/0001_river.sql is stale: run `go run ./cmd/rivermigrate sql > db/river/0001_river.sql`")
	}
	up := want[strings.Index(want, "-- +goose Up"):strings.Index(want, "-- +goose Down")]
	if strings.Contains(up, "public.") {
		t.Fatal("River SQL names the public schema")
	}
}
