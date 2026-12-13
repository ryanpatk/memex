/*
 * One deck concept (docs/decks.md): a deck's cards are
 *
 *     (cards matching its rule) + (cards added by hand) − (cards hidden)
 *
 * No rule: a hand-picked deck. A rule and nothing added: it simply follows a
 * search. Anything in between is normal. Freeze writes what the rule shows
 * now as hand-added rows and drops the rule.
 *
 * Rows: a `deck_links` row is a hand-added link at its `position`, or, with
 * `hidden`, a link the rule matches that this deck leaves out. Only links
 * have rows, so only links can be added, hidden or frozen; a rule may also
 * show notes and tasks (the decks made from spaces do).
 *
 * Order: hand-placed cards first, in their order; then the rule's matches,
 * newest saved first (a space's pins lead a deck made from that space).
 *
 * Pure TS, shared by the app and memex-api (a shared rule deck is worked out
 * on the server with this same code).
 */
import { compileQuery, describeQuery, parseStoredQuery, type QueryContext, type QueryNames, type SearchQuery } from './query';
import { foldText } from './search';
import { itemKey, type StreamItem } from './stream/items';
import { itemSavedAt } from './stream/sort';
import type { Deck, DeckLink } from './types';

type DeckRow = Pick<DeckLink, 'deck_id' | 'link_id' | 'position' | 'created_at'> & { hidden?: boolean | null };
type RuleDeck = Pick<Deck, 'id' | 'name'> & { query?: unknown };

/** A deck's rule, or null when it has none (a hand-picked deck). */
export const deckRule = (deck: { query?: unknown }): SearchQuery | null => parseStoredQuery(deck.query);

/** The `kind` to store: derived, never chosen. */
export const deckKindFor = (query: unknown): 'smart' | 'manual' => (parseStoredQuery(query) ? 'smart' : 'manual');

/** The space a deck was made from (Milestone A folded each space into a deck), if any. */
export const deckSpaceId = (deck: { query?: unknown; layout?: unknown }): string | null => {
  const layout = deck.layout && typeof deck.layout === 'object' ? (deck.layout as Record<string, unknown>) : {};
  if (typeof layout.from_space === 'string' && layout.from_space) return layout.from_space;
  const rule = deckRule(deck);
  return rule && rule.spaces.length === 1 && rule.spaces[0] !== 'unfiled' ? rule.spaces[0] : null;
};

export interface DeckEntry {
  key: string;
  item: StreamItem;
  /** `added`: a hand-added row (it can be reordered and removed). `rule`: a match (it can be hidden, or dragged to pin it). */
  origin: 'added' | 'rule';
}

export interface DeckContents {
  rule: SearchQuery | null;
  entries: DeckEntry[];
  /** Hand-added cards shown. */
  added: number;
  /** Rule matches left out by a hidden row. */
  hidden: number;
  /** Link ids of those, for “Show hidden”. */
  hiddenIds: string[];
}

const byPosition = (a: DeckRow, b: DeckRow) =>
  a.position - b.position || (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.link_id.localeCompare(b.link_id));

const newestFirst = (a: StreamItem, b: StreamItem) => {
  const at = itemSavedAt(a);
  const bt = itemSavedAt(b);
  return at < bt ? 1 : at > bt ? -1 : a.key.localeCompare(b.key);
};

export interface EvaluateInput {
  deck: RuleDeck;
  /** Every deck_links row (any deck); the deck's own are picked out. */
  rows: readonly DeckRow[];
  items: readonly StreamItem[];
  itemsByKey?: ReadonlyMap<string, StreamItem>;
  context?: QueryContext;
  /** Link ids to lead the rule's matches, in order (a space's pins). */
  lead?: readonly string[];
}

/** What a deck shows right now, in order. */
export const evaluateDeck = ({ deck, rows, items, itemsByKey, context, lead }: EvaluateInput): DeckContents => {
  const byKey = itemsByKey ?? new Map(items.map((item) => [item.key, item]));
  const own = rows.filter((row) => row.deck_id === deck.id);
  const rule = deckRule(deck);
  const entries: DeckEntry[] = [];
  const placed = new Set<string>();
  for (const row of own.filter((entry) => !entry.hidden).sort(byPosition)) {
    const key = itemKey('link', row.link_id);
    const item = byKey.get(key);
    // Deleted, or not saved yet
    if (!item || item.id.startsWith('temp-') || placed.has(key)) continue;
    placed.add(key);
    entries.push({ key, item, origin: 'added' });
  }
  const added = entries.length;
  if (!rule) return { rule: null, entries, added, hidden: 0, hiddenIds: [] };

  const hiddenKeys = new Set(own.filter((row) => row.hidden).map((row) => itemKey('link', row.link_id)));
  const matches = compileQuery(rule, context);
  const matched: StreamItem[] = [];
  const hiddenIds: string[] = [];
  for (const item of items) {
    if (item.id.startsWith('temp-') || placed.has(item.key) || !matches(item)) continue;
    if (hiddenKeys.has(item.key)) hiddenIds.push(item.id);
    else matched.push(item);
  }
  matched.sort(newestFirst);
  if (lead?.length) {
    const rank = new Map(lead.map((id, index) => [itemKey('link', id), index]));
    matched.sort((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity));
  }
  matched.forEach((item) => entries.push({ key: item.key, item, origin: 'rule' }));
  return { rule, entries, added, hidden: hiddenIds.length, hiddenIds };
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A deck's header in two parts, so a narrow screen can shorten the rule and
 * still show the counts: `lead` is `Follows “ramen”` or `Hand-picked`, `counts`
 * is what follows it (`2 added`, `1 hidden`, or `12 cards`).
 */
export const deckSummaryParts = (
  contents: Pick<DeckContents, 'rule' | 'entries' | 'added' | 'hidden'>,
  names: QueryNames = {},
): { lead: string; counts: string[] } => {
  if (!contents.rule) return { lead: 'Hand-picked', counts: [plural(contents.entries.length, 'card')] };
  return {
    lead: `Follows ${describeQuery(contents.rule, names)}`,
    counts: [...(contents.added ? [`${contents.added} added`] : []), ...(contents.hidden ? [`${contents.hidden} hidden`] : [])],
  };
};

/**
 * A deck's header, always in plain words:
 * `Follows “ramen” · 2 added · 1 hidden`, or `Hand-picked · 12 cards`.
 */
export const deckSummary = (contents: Pick<DeckContents, 'rule' | 'entries' | 'added' | 'hidden'>, names: QueryNames = {}): string => {
  const { lead, counts } = deckSummaryParts(contents, names);
  return [lead, ...counts].join(' · ');
};

/** The short line a deck's tile carries: `Follows “ramen”`, or nothing for a hand-picked deck. */
export const deckFollows = (deck: { query?: unknown }, names: QueryNames = {}): string | null => {
  const rule = deckRule(deck);
  return rule ? `Follows ${describeQuery(rule, names)}` : null;
};

/** The links a deck shows, in order (what Open tabs, Copy and a share link use). */
export const deckLinkEntries = (contents: Pick<DeckContents, 'entries'>): (DeckEntry & { item: Extract<StreamItem, { type: 'link' }> })[] =>
  contents.entries.filter((entry): entry is DeckEntry & { item: Extract<StreamItem, { type: 'link' }> } => entry.item.type === 'link');

/**
 * Freeze: the rows that make what the rule shows now a fixed set. The
 * matched links, in the order shown, after the deck's hand-placed ones.
 * (Notes and tasks a rule shows have no rows: they leave a frozen deck.)
 */
export const freezeRows = (contents: Pick<DeckContents, 'entries'>, rows: readonly DeckRow[], deckId: string): { link_id: string; position: number }[] => {
  let next = rows.filter((row) => row.deck_id === deckId && !row.hidden).reduce((max, row) => Math.max(max, row.position), 0) + 1;
  return contents.entries
    .filter((entry) => entry.origin === 'rule' && entry.item.type === 'link')
    .map((entry) => ({ link_id: entry.item.id, position: next++ }));
};

/* ---------- Every deck at once ---------- */

export interface DeckWorld {
  decks: readonly (RuleDeck & { layout?: unknown })[];
  rows: readonly DeckRow[];
  items: readonly StreamItem[];
  spacesOf?: (key: string) => readonly string[];
  /** A space's pinned link ids, in order: they lead the deck made from that space. */
  pinsOf?: (spaceId: string) => readonly string[];
  now?: number;
}

export interface DeckIndex {
  /** What a deck shows; an unknown id is an empty hand-picked deck. */
  contents: (deckId: string) => DeckContents;
  /**
   * The decks a card is in right now: what “In a deck” and “Loose” mean.
   * Decks whose own rule asks that question (“loose cards”) don't count, or
   * making one would leave nothing loose.
   */
  decksOf: (key: string) => readonly string[];
  /** Whether a deck shows a card right now. */
  deckHas: (deckId: string, key: string) => boolean;
  /** A `deck:` value → deck ids: an id, else a name (exact, then starting with, then containing). */
  resolveDeck: (idOrName: string) => readonly string[];
}

const EMPTY: DeckContents = { rule: null, entries: [], added: 0, hidden: 0, hiddenIds: [] };
const NO_IDS: readonly string[] = [];

/**
 * Works decks out as they're asked for and keeps the answers, so a page that
 * shows one deck evaluates one, and “In a deck” / “Loose” evaluate each once.
 * A rule that names its own deck (directly or in a ring) sees that deck as
 * empty rather than looping.
 */
export const createDeckIndex = (world: DeckWorld): DeckIndex => {
  const byId = new Map(world.decks.map((deck) => [deck.id, deck]));
  const itemsByKey = new Map(world.items.map((item) => [item.key, item]));
  const done = new Map<string, DeckContents>();
  const keySets = new Map<string, Set<string>>();
  const working = new Set<string>();
  let membership: Map<string, string[]> | null = null;
  let buildingMembership = false;
  /** Goes up each time a ring was cut short: an answer worked out meanwhile isn't kept. */
  let cuts = 0;

  const resolveDeck = (idOrName: string): readonly string[] => {
    if (byId.has(idOrName)) return [idOrName];
    const wanted = foldText(idOrName.trim());
    if (!wanted) return NO_IDS;
    const names = world.decks.map((deck) => ({ id: deck.id, name: foldText(deck.name) }));
    const exact = names.filter((deck) => deck.name === wanted);
    if (exact.length) return exact.map((deck) => deck.id);
    const starts = names.filter((deck) => deck.name.startsWith(wanted));
    return (starts.length ? starts : names.filter((deck) => deck.name.includes(wanted))).map((deck) => deck.id);
  };

  const decksOf = (key: string): readonly string[] => {
    if (!membership) {
      if (buildingMembership) {
        cuts += 1;
        return NO_IDS;
      }
      buildingMembership = true;
      const map = new Map<string, string[]>();
      for (const deck of world.decks) {
        if (deckRule(deck)?.in) continue;
        for (const entry of contents(deck.id).entries) {
          const list = map.get(entry.key);
          if (list) list.push(deck.id);
          else map.set(entry.key, [deck.id]);
        }
      }
      membership = map;
      buildingMembership = false;
    }
    return membership.get(key) ?? NO_IDS;
  };

  const deckHas = (deckId: string, key: string): boolean => {
    let keys = keySets.get(deckId);
    if (!keys) {
      const before = cuts;
      keys = new Set(contents(deckId).entries.map((entry) => entry.key));
      if (cuts === before) keySets.set(deckId, keys);
    }
    return keys.has(key);
  };

  const context: QueryContext = { spacesOf: world.spacesOf, decksOf, deckHas, resolveDeck, now: world.now };

  const contents = (deckId: string): DeckContents => {
    const known = done.get(deckId);
    if (known) return known;
    const deck = byId.get(deckId);
    if (!deck) return EMPTY;
    if (working.has(deckId)) {
      cuts += 1;
      return EMPTY;
    }
    working.add(deckId);
    const before = cuts;
    const space = world.pinsOf ? deckSpaceId(deck) : null;
    const result = evaluateDeck({ deck, rows: world.rows, items: world.items, itemsByKey, context, lead: space ? world.pinsOf?.(space) : undefined });
    working.delete(deckId);
    if (cuts === before) done.set(deckId, result);
    return result;
  };

  return { contents, decksOf, deckHas, resolveDeck };
};
