package httpapi

// The expected kinds are what packages/core deckKindFor returned for these
// inputs (run with tsx, 2026-12-24): the Go port must agree value for value.

import (
	"encoding/json"
	"testing"
)

func TestDeckKindForMatchesTS(t *testing.T) {
	cases := []struct{ query, kind string }{
		{"null", "manual"},
		{"{}", "manual"},
		{"[]", "manual"},
		{"\"ramen\"", "manual"},
		{"5", "manual"},
		{"{\"words\":[]}", "manual"},
		{"{\"words\":[\"  \"]}", "manual"},
		{"{\"words\":[\"ramen\"]}", "smart"},
		{"{\"words\":[\"   \"]}", "manual"},
		{"{\"words\":[\"​\"]}", "smart"},
		{"{\"phrases\":[\"a b\"]}", "smart"},
		{"{\"exclude\":[\"x\"]}", "smart"},
		{"{\"words\":[3]}", "manual"},
		{"{\"sites\":[\"  \"]}", "manual"},
		{"{\"sites\":[\"https://www.\"]}", "manual"},
		{"{\"sites\":[\"example.com\"]}", "smart"},
		{"{\"sites\":[\"http:///path\"]}", "manual"},
		{"{\"authors\":[\"@\"]}", "manual"},
		{"{\"authors\":[\"@someone\"]}", "smart"},
		{"{\"authors\":[\"too_long_handle_1234\"]}", "manual"},
		{"{\"authors\":[\"bad-handle\"]}", "manual"},
		{"{\"filters\":{\"types\":[\"note\"]}}", "smart"},
		{"{\"filters\":{\"types\":[\"image\"]}}", "manual"},
		{"{\"kinds\":[\"image\"]}", "smart"},
		{"{\"kinds\":[\"note\"]}", "manual"},
		{"{\"filters\":{\"sources\":[\"x\"]}}", "smart"},
		{"{\"filters\":{\"sources\":[\"mastodon\"]}}", "manual"},
		{"{\"saved\":\"today\"}", "smart"},
		{"{\"saved\":\"year\"}", "manual"},
		{"{\"saved\":[\"today\"]}", "manual"},
		{"{\"decks\":[\"d1\"]}", "smart"},
		{"{\"decks\":[\" \"]}", "manual"},
		{"{\"in\":\"deck\"}", "smart"},
		{"{\"in\":\"loose\"}", "smart"},
		{"{\"in\":\"other\"}", "manual"},
		{"{\"filters\":{\"spaces\":[\"s\"]}}", "smart"},
		{"{\"filters\":{\"spaces\":[]}}", "manual"},
		{"{\"filters\":{\"tagIds\":[\"t\"]}}", "smart"},
		{"{\"filters\":{\"untagged\":true}}", "smart"},
		{"{\"filters\":{\"untagged\":\"true\"}}", "manual"},
		{"{\"filters\":null}", "manual"},
		{"{\"filters\":[]}", "manual"},
		{"{\"text\":\"ramen\"}", "manual"},
		{"{\"q\":\"ramen\"}", "manual"},
		{"{\"sort\":\"newest\"}", "manual"},
		{"{\"filters\":{\"spaces\":[\"  \"]}}", "manual"},
		{"{\"filters\":{\"tagIds\":[1]}}", "manual"},
		{"{\"authors\":[\" @abc \"]}", "smart"},
	}
	for _, c := range cases {
		if got := deckKindFor(json.RawMessage(c.query)); got != c.kind {
			t.Errorf("deckKindFor(%s) = %s, want %s", c.query, got, c.kind)
		}
	}
	if got := deckKindFor(nil); got != "manual" {
		t.Errorf("deckKindFor(nil) = %s", got)
	}
}
