package pgstore_test

// Integration tests for the agent read store's paging and filters and the
// capture store's batched candidate read (MEMEX_TEST_DATABASE_URL;
// internal/testdb). Synthetic data only.

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/fixtures"
	"github.com/ryanpatk/memex/backend/internal/pgstore"
	"github.com/ryanpatk/memex/backend/internal/testdb"
)

func TestAgentPagingAndFilters(t *testing.T) {
	db := testdb.New(t)
	ctx := context.Background()
	s := pgstore.New(db.App, "authenticated", "service_role").Agent(fixtures.UserA)

	for _, itemType := range agent.ItemTypes {
		for _, dir := range []string{agent.Desc, agent.Asc} {
			all, err := s.ListItems(ctx, agent.ItemQuery{Type: itemType, Terms: []string{}, Direction: dir, Limit: 1000})
			if err != nil {
				t.Fatal(err)
			}
			var paged []agent.Record
			var after *agent.PageKey
			for {
				page, err := s.ListItems(ctx, agent.ItemQuery{Type: itemType, Terms: []string{}, Direction: dir, Limit: 2, After: after})
				if err != nil {
					t.Fatal(err)
				}
				paged = append(paged, page...)
				if len(page) < 2 {
					break
				}
				k := agent.KeyOf(page[len(page)-1])
				after = &k
			}
			if len(paged) != len(all) {
				t.Fatalf("%s %s: paged %d, whole %d", itemType, dir, len(paged), len(all))
			}
			for i := range all {
				if paged[i].ID != all[i].ID {
					t.Fatalf("%s %s: order differs at %d", itemType, dir, i)
				}
				if i > 0 && agent.CompareInScan(agent.KeyOf(all[i-1]), agent.KeyOf(all[i]), dir) >= 0 {
					t.Fatalf("%s %s: not in scan order at %d", itemType, dir, i)
				}
			}
			for _, r := range all {
				if r.SpaceIDs == nil || r.TagNames == nil || !strings.HasSuffix(r.CreatedAt, "Z") || len(r.CreatedAt) != 27 {
					t.Fatalf("record shape %+v", r)
				}
			}
		}
	}

	// Terms: every word, case-insensitive, in some text column.
	links, err := s.ListItems(ctx, agent.ItemQuery{Type: agent.TypeLink, Terms: []string{"EXAMPLE"}, Direction: agent.Desc, Limit: 100})
	if err != nil || len(links) == 0 {
		t.Fatalf("terms %d %v", len(links), err)
	}
	none, _ := s.ListItems(ctx, agent.ItemQuery{Type: agent.TypeLink, Terms: []string{"example", "no-such-word-anywhere"}, Direction: agent.Desc, Limit: 100})
	if len(none) != 0 {
		t.Fatalf("all terms must match: %d", len(none))
	}

	// One item, and nobody else's.
	if r, err := s.GetItem(ctx, agent.TypeNote, "a6000000-0000-4000-8000-000000000001"); err != nil || r == nil {
		t.Fatalf("get own %v %v", r, err)
	}
	if r, err := s.GetItem(ctx, agent.TypeNote, "b6000000-0000-4000-8000-000000000001"); err != nil || r != nil {
		t.Fatalf("get B's %v %v", r, err)
	}

	// Spaces and their counts match the tables.
	spaces, err := s.ListSpaces(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, sp := range spaces {
		var links int
		_ = db.Admin.QueryRow(ctx, `SELECT count(*) FROM public.profile_links WHERE profile_id = $1`, sp.ID).Scan(&links)
		if sp.Counts.Link != links || strings.HasPrefix(sp.ID, "b") {
			t.Fatalf("space %+v (links %d)", sp, links)
		}
	}

	// Activity reads every dated link once, oldest first.
	acts, err := s.Activity(ctx, agent.ActivityQuery{Type: agent.TypeLink, From: "2000-01-01T00:00:00.000Z", To: "2100-01-01T00:00:00.000Z", Limit: 5000})
	if err != nil {
		t.Fatal(err)
	}
	var dated int
	_ = db.Admin.QueryRow(ctx, `SELECT count(*) FROM public.links WHERE user_id = $1 AND created_at IS NOT NULL`, fixtures.UserA).Scan(&dated)
	if len(acts) != dated {
		t.Fatalf("activity %d, dated links %d", len(acts), dated)
	}
}

func TestCandidatesInChunks(t *testing.T) {
	db := testdb.New(t)
	ctx := context.Background()
	st := pgstore.New(db.App, "authenticated", "service_role").Capture(fixtures.UserA)
	var url string
	if err := db.Admin.QueryRow(ctx, `SELECT url FROM public.links WHERE id = 'a1000000-0000-4000-8000-000000000001'`).Scan(&url); err != nil {
		t.Fatal(err)
	}
	// Enough long matches to need several reads; the real one comes last.
	var ms []capture.LinkMatch
	for i := 0; i < 120; i++ {
		ms = append(ms, capture.LinkMatch{Source: "web", URLs: []string{fmt.Sprintf("https://example.test/%s/%d", strings.Repeat("p", 60), i)}})
	}
	ms = append(ms, capture.LinkMatchFor(url))
	got, err := st.FindCandidatesMany(ctx, ms)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, l := range got {
		found = found || l.ID == "a1000000-0000-4000-8000-000000000001"
	}
	if !found {
		t.Fatalf("candidate not found among %d", len(got))
	}
	// B's copy of anything is never a candidate for A.
	bs, err := pgstore.New(db.App, "authenticated", "service_role").Capture(fixtures.UserB).FindCandidates(ctx, capture.LinkMatchFor(url))
	if err != nil {
		t.Fatal(err)
	}
	for _, l := range bs {
		if strings.HasPrefix(l.ID, "a") {
			t.Fatal("B saw A's link")
		}
	}
}
