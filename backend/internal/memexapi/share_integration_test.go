package memexapi_test

// GET /share/decks/<token> end to end on Postgres: a share made through
// POST /deck-shares is read through pgstore.ShareStore (the hash lookup as
// service_role, everything after it as the owner under RLS) and
// internal/decks. Synthetic data only.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/ryanpatk/memex/backend/internal/decks"
	"github.com/ryanpatk/memex/backend/internal/memexapi"
)

const deckA2 = "ae000000-0000-4000-8000-000000000002" // the fixtures' rule deck (its hidden row: link …003)

func TestPublicDeckShare(t *testing.T) {
	e := setup(t, func(c *memexapi.Config) {
		c.Share = &decks.Handler{Store: c.DB.Shares()}
		c.ShareTooMany = decks.ShareTooMany
	})
	share := func(deck string) string {
		r := e.do(t, "POST", "/deck-shares", sessionA, `{"deckId":"`+deck+`"}`)
		expect(t, r, 201)
		return r.data(t)["token"].(string)
	}
	type public struct {
		Name  string `json:"name"`
		Links []struct {
			Title      string  `json:"title"`
			URL        string  `json:"url"`
			FaviconURL *string `json:"favicon_url"`
		} `json:"links"`
	}
	read := func(token string) (reply, public) {
		r := e.do(t, "GET", "/share/decks/"+token, "", "")
		var p public
		if r.status == 200 {
			if err := json.Unmarshal(r.body, &p); err != nil {
				t.Fatal(err)
			}
		}
		return r, p
	}

	// A hand-picked deck: its rows by position, nothing but name and links.
	hand := share(deckA1)
	r, p := read(hand)
	expect(t, r, 200)
	if r.header.Get("Cache-Control") != "no-store" || r.header.Get("X-Robots-Tag") != "noindex, nofollow" || r.header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("share headers: %v", r.header)
	}
	var want []string
	rows, err := e.db.Admin.Query(context.Background(), `
SELECT l.url FROM public.deck_links dl JOIN public.links l ON l.id = dl.link_id
WHERE dl.deck_id = $1 AND NOT dl.hidden ORDER BY dl.position, dl.created_at, dl.link_id`, deckA1)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var u string
		if err := rows.Scan(&u); err != nil {
			t.Fatal(err)
		}
		want = append(want, u)
	}
	rows.Close()
	if p.Name != "[test] Hand deck" || len(p.Links) != len(want) {
		t.Fatalf("hand deck: %+v want %v", p, want)
	}
	for i, l := range p.Links {
		if l.URL != want[i] {
			t.Fatalf("order: %d %s want %s", i, l.URL, want[i])
		}
	}
	for _, leak := range []string{"user_id", "deck_id", "created_at", deckA1, "a1000000-"} {
		if strings.Contains(string(r.body), leak) {
			t.Fatalf("answer leaks %q: %s", leak, r.body)
		}
	}
	if e.count(t, `SELECT count(*) FROM public.deck_shares WHERE token_hash = $1 AND last_viewed_at IS NOT NULL`, hash(hand)) != 1 {
		t.Fatal("last_viewed_at not written")
	}

	// A rule deck: worked out over the owner's library; its hidden row never shows.
	smart := share(deckA2)
	r, p = read(smart)
	expect(t, r, 200)
	if p.Name != "[test] Smart deck" || len(p.Links) == 0 {
		t.Fatalf("smart deck: %s", r.body)
	}
	var hidden string
	if err := e.db.Admin.QueryRow(context.Background(), `SELECT url FROM public.links WHERE id = 'a1000000-0000-4000-8000-000000000003'`).Scan(&hidden); err != nil {
		t.Fatal(err)
	}
	for _, l := range p.Links {
		if l.URL == hidden {
			t.Fatalf("hidden row shown: %s", r.body)
		}
	}

	// Every failure is the same 404: revoked, unknown, malformed, another verb.
	notFound := `{"success":false,"error":"Not found"}`
	if _, err := e.db.Admin.Exec(context.Background(), `UPDATE public.deck_shares SET revoked_at = now() WHERE token_hash = $1`, hash(hand)); err != nil {
		t.Fatal(err)
	}
	for _, token := range []string{hand, "mxd_" + strings.Repeat("z", 43), "nope"} {
		r, _ := read(token)
		if r.status != 404 || string(r.body) != notFound {
			t.Fatalf("%s: %d %s", token, r.status, r.body)
		}
	}
	r = e.do(t, "POST", "/share/decks/"+smart, "", "")
	expect(t, r, http.StatusMethodNotAllowed)
	if r.header.Get("Allow") != "GET, OPTIONS" {
		t.Fatalf("allow: %v", r.header)
	}
	// User B's fixture share (an invented hash) has no token anyone knows; B's
	// own reads never see A's deck either way.
	if e.count(t, `SELECT count(*) FROM public.deck_shares WHERE user_id = 'b0000000-0000-4000-8000-00000000000b' AND last_viewed_at IS NOT NULL`) != 0 {
		t.Fatal("touched another user's share")
	}
}
