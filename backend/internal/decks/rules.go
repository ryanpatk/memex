package decks

import (
	"encoding/json"
	"sort"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of packages/core/src/deckRules.ts for links: a deck's cards are
// (rule matches) + (added by hand) − (hidden). Order: hand-added rows by
// position, then the rule's matches newest saved first (a space's pins lead
// the deck made from that space).

type deckEntry struct {
	key  string
	item *linkItem
}

type deckContents struct {
	rule    *searchQuery
	entries []deckEntry
}

// deckSpaceID is deckSpaceId: the space a deck was made from, or "".
func deckSpaceID(d DeckRow) string {
	var layout map[string]any
	if len(d.Layout) > 0 {
		_ = json.Unmarshal(d.Layout, &layout)
	}
	if s, ok := layout["from_space"].(string); ok && s != "" {
		return s
	}
	if rule := parseStoredQuery(d.Query); rule != nil && len(rule.spaces) == 1 && rule.spaces[0] != unfiled {
		return rule.spaces[0]
	}
	return ""
}

func byPosition(a, b DeckLinkRow) bool {
	if a.Position != b.Position {
		return a.Position < b.Position
	}
	if a.CreatedAt != b.CreatedAt {
		return a.CreatedAt < b.CreatedAt
	}
	return localeCompare(a.LinkID, b.LinkID) < 0
}

func newestFirst(a, b *linkItem) bool {
	if a.createdAt != b.createdAt {
		return a.createdAt > b.createdAt
	}
	return localeCompare(a.key, b.key) < 0
}

// evaluateDeck is evaluateDeck.
func evaluateDeck(deck DeckRow, rows []DeckLinkRow, items []*linkItem, byKey map[string]*linkItem, ctx queryContext, lead []string) deckContents {
	var own []DeckLinkRow
	for _, r := range rows {
		if r.DeckID == deck.ID {
			own = append(own, r)
		}
	}
	rule := parseStoredQuery(deck.Query)
	var shown []DeckLinkRow
	for _, r := range own {
		if !r.Hidden {
			shown = append(shown, r)
		}
	}
	sort.SliceStable(shown, func(i, j int) bool { return byPosition(shown[i], shown[j]) })
	var entries []deckEntry
	placed := map[string]bool{}
	for _, r := range shown {
		key := itemKey("link", r.LinkID)
		item := byKey[key]
		if item == nil || strings.HasPrefix(item.id, "temp-") || placed[key] {
			continue
		}
		placed[key] = true
		entries = append(entries, deckEntry{key, item})
	}
	if rule == nil {
		return deckContents{entries: entries}
	}
	hidden := map[string]bool{}
	for _, r := range own {
		if r.Hidden {
			hidden[itemKey("link", r.LinkID)] = true
		}
	}
	matches := compileQuery(rule, ctx)
	var matched []*linkItem
	for _, item := range items {
		if strings.HasPrefix(item.id, "temp-") || placed[item.key] || !matches(item) {
			continue
		}
		if !hidden[item.key] {
			matched = append(matched, item)
		}
	}
	sort.SliceStable(matched, func(i, j int) bool { return newestFirst(matched[i], matched[j]) })
	if len(lead) > 0 {
		rank := map[string]int{}
		for i, id := range lead {
			rank[itemKey("link", id)] = i // new Map: a repeated id keeps its last place
		}
		at := func(it *linkItem) int {
			if r, ok := rank[it.key]; ok {
				return r
			}
			return len(lead) // Infinity: after every pin
		}
		sort.SliceStable(matched, func(i, j int) bool { return at(matched[i]) < at(matched[j]) })
	}
	for _, item := range matched {
		entries = append(entries, deckEntry{item.key, item})
	}
	return deckContents{rule: rule, entries: entries}
}

// deckWorld is DeckWorld.
type deckWorld struct {
	decks    []DeckRow
	rows     []DeckLinkRow
	items    []*linkItem
	spacesOf func(key string) []string
	pinsOf   func(spaceID string) []string
	now      int64
}

// deckIndex is createDeckIndex: decks worked out as they're asked for, a
// rule naming its own deck (directly or in a ring) seeing it as empty.
type deckIndex struct {
	world      deckWorld
	byID       map[string]DeckRow
	itemsByKey map[string]*linkItem
	done       map[string]deckContents
	keySets    map[string]map[string]bool
	working    map[string]bool
	membership map[string][]string
	building   bool
	cuts       int
	ctx        queryContext
}

func createDeckIndex(world deckWorld) *deckIndex {
	x := &deckIndex{
		world: world, byID: map[string]DeckRow{}, itemsByKey: map[string]*linkItem{},
		done: map[string]deckContents{}, keySets: map[string]map[string]bool{}, working: map[string]bool{},
	}
	for _, d := range world.decks {
		x.byID[d.ID] = d // new Map keeps the last value for a repeated key
	}
	for _, it := range world.items {
		x.itemsByKey[it.key] = it
	}
	x.ctx = queryContext{spacesOf: world.spacesOf, decksOf: x.decksOf, deckHas: x.deckHas, resolveDeck: x.resolveDeck, now: world.now}
	return x
}

func (x *deckIndex) resolveDeck(idOrName string) []string {
	if _, ok := x.byID[idOrName]; ok {
		return []string{idOrName}
	}
	wanted := foldText(jscompat.Trim(idOrName))
	if wanted == "" {
		return nil
	}
	type named struct{ id, name string }
	names := make([]named, len(x.world.decks))
	for i, d := range x.world.decks {
		names[i] = named{d.ID, foldText(d.Name)}
	}
	pick := func(test func(string) bool) []string {
		var out []string
		for _, n := range names {
			if test(n.name) {
				out = append(out, n.id)
			}
		}
		return out
	}
	if exact := pick(func(n string) bool { return n == wanted }); len(exact) > 0 {
		return exact
	}
	if starts := pick(func(n string) bool { return strings.HasPrefix(n, wanted) }); len(starts) > 0 {
		return starts
	}
	return pick(func(n string) bool { return strings.Contains(n, wanted) })
}

func (x *deckIndex) decksOf(key string) []string {
	if x.membership == nil {
		if x.building {
			x.cuts++
			return nil
		}
		x.building = true
		m := map[string][]string{}
		for _, d := range x.world.decks {
			if r := parseStoredQuery(d.Query); r != nil && r.in != "" {
				continue
			}
			for _, e := range x.contents(d.ID).entries {
				m[e.key] = append(m[e.key], d.ID)
			}
		}
		x.membership = m
		x.building = false
	}
	return x.membership[key]
}

func (x *deckIndex) deckHas(deckID, key string) bool {
	keys, ok := x.keySets[deckID]
	if !ok {
		before := x.cuts
		keys = map[string]bool{}
		for _, e := range x.contents(deckID).entries {
			keys[e.key] = true
		}
		if x.cuts == before {
			x.keySets[deckID] = keys
		}
	}
	return keys[key]
}

func (x *deckIndex) contents(deckID string) deckContents {
	if known, ok := x.done[deckID]; ok {
		return known
	}
	deck, ok := x.byID[deckID]
	if !ok {
		return deckContents{}
	}
	if x.working[deckID] {
		x.cuts++
		return deckContents{}
	}
	x.working[deckID] = true
	before := x.cuts
	var lead []string
	if x.world.pinsOf != nil {
		if space := deckSpaceID(deck); space != "" {
			lead = x.world.pinsOf(space)
		}
	}
	result := evaluateDeck(deck, x.world.rows, x.world.items, x.itemsByKey, x.ctx, lead)
	delete(x.working, deckID)
	if x.cuts == before {
		x.done[deckID] = result
	}
	return result
}
