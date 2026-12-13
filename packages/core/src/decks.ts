import { isDensity, type Density } from './density';
import { decodeHtmlEntities } from './entities';
import { getHostname } from './links';
import { movePin, pinPositionUpdates, type PinPosition } from './pins';
import type { Deck, DeckLink, DeckShare, Link, Profile } from './types';

/*
 * Decks (Milestone 1, docs/decks.md; CONTEXT.md: Deck): an ordered set of
 * links you open together as tabs. Cards are what you save; a deck is a hand
 * you deal into tabs. Separate from spaces: a deck may have a home space and
 * may hold links from any space; one link can be in many decks.
 *
 * Order works like pins (pins.ts): a deck's links are numbered 1…n, and a
 * move renumbers them and writes only the rows whose number changed.
 */

export const DECK_NAME_MAX = 80;

/** A deck name as typed: trimmed, inner whitespace collapsed, capped; null when blank. */
export const normalizeDeckName = (raw: string): string | null => {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, DECK_NAME_MAX).trim();
  return name || null;
};

/* ---------- Decks ---------- */

const byCreated = (a: { created_at: string; id: string }, b: { created_at: string; id: string }) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id.localeCompare(b.id);

/** Your decks in your order: numbered first (lowest first), then the rest oldest first. */
export const orderDecks = <D extends Pick<Deck, 'id' | 'position' | 'created_at'>>(decks: readonly D[]): D[] =>
  [...decks].sort((a, b) => {
    const pa = a.position ?? null;
    const pb = b.position ?? null;
    if (pa !== null && pb !== null && pa !== pb) return pa - pb;
    if (pa !== null && pb === null) return -1;
    if (pa === null && pb !== null) return 1;
    return byCreated(a, b);
  });

/** Decks by when they were last opened, newest first; never-opened ones after, in their own order. */
export const decksByRecent = <D extends Pick<Deck, 'id' | 'position' | 'created_at' | 'last_opened_at'>>(decks: readonly D[]): D[] => {
  const ordered = orderDecks(decks);
  const at = (deck: D) => (deck.last_opened_at ? Date.parse(deck.last_opened_at) || 0 : 0);
  return ordered
    .map((deck, index) => ({ deck, index }))
    .sort((a, b) => at(b.deck) - at(a.deck) || a.index - b.index)
    .map((entry) => entry.deck);
};


/** Where a new deck goes: after all of them. */
export const nextDeckPosition = (decks: readonly Pick<Deck, 'position'>[]): number =>
  decks.reduce((max, deck) => (typeof deck.position === 'number' && deck.position > max ? deck.position : max), 0) + 1;

/** The home space of a deck, if it still exists. */
export const deckHome = (deck: Pick<Deck, 'space_id'>, spaces: readonly Pick<Profile, 'id'>[]): string | null =>
  deck.space_id && spaces.some((space) => space.id === deck.space_id) ? deck.space_id : null;

/** One space's decks (its home decks), in order. */
export const decksInSpace = <D extends Deck>(decks: readonly D[], spaceId: string): D[] =>
  orderDecks(decks.filter((deck) => deck.space_id === spaceId));

export interface DeckGroup<D extends Deck = Deck> {
  /** The home space, or null for “Across spaces” (no home). */
  space: Profile | null;
  decks: D[];
}

/**
 * Every deck grouped by home space, in the spaces' order; decks with no home
 * (or a deleted one) last, under “Across spaces”. Empty groups are left out.
 */
export const groupDecksBySpace = <D extends Deck>(decks: readonly D[], spaces: readonly Profile[]): DeckGroup<D>[] => {
  const groups: DeckGroup<D>[] = spaces
    .map((space) => ({ space, decks: decksInSpace(decks, space.id) }))
    .filter((group) => group.decks.length > 0);
  const homeless = orderDecks(decks.filter((deck) => !deckHome(deck, spaces)));
  if (homeless.length) groups.push({ space: null, decks: homeless });
  return groups;
};

export const ACROSS_SPACES = 'Across spaces';

/* ---------- A deck's layout ---------- */

export interface DeckLayout {
  density?: Density;
}

/** `decks.layout`, read forgivingly: unknown or broken fields are dropped. */
export const parseDeckLayout = (raw: unknown): DeckLayout => {
  const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return isDensity(record.density) ? { density: record.density } : {};
};

/* ---------- A deck's links ---------- */

const byPosition = (a: Pick<DeckLink, 'position' | 'created_at' | 'link_id'>, b: Pick<DeckLink, 'position' | 'created_at' | 'link_id'>) =>
  a.position - b.position || (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.link_id.localeCompare(b.link_id));

/** A deck's hand-added rows in its order (hidden rows aren't in a deck: they leave a rule's match out). */
export const deckRows = <R extends Pick<DeckLink, 'deck_id' | 'position' | 'created_at' | 'link_id'> & { hidden?: boolean | null }>(rows: readonly R[], deckId: string): R[] =>
  rows.filter((row) => row.deck_id === deckId && !row.hidden).sort(byPosition);

/** Optimistic rows (`temp-` ids) can't go in a deck yet. */
const isSaved = (link: Pick<Link, 'id'>) => !link.id.startsWith('temp-');

/** A deck's links in its order, skipping any that were deleted. */
export const linksInDeck = <L extends Pick<Link, 'id'>>(rows: readonly DeckLink[], deckId: string, links: readonly L[]): L[] => {
  const byId = new Map(links.map((link) => [link.id, link]));
  return deckRows(rows, deckId)
    .map((row) => byId.get(row.link_id))
    .filter((link): link is L => Boolean(link) && isSaved(link as L));
};

/** How many (still existing) links each deck holds. */
export const deckCounts = (rows: readonly DeckLink[], linkIds: ReadonlySet<string>): Map<string, number> => {
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    if (!row.hidden && linkIds.has(row.link_id)) counts.set(row.deck_id, (counts.get(row.deck_id) ?? 0) + 1);
  });
  return counts;
};

/** The decks a link is in. */
export const decksOfLink = (rows: readonly DeckLink[], linkId: string): string[] =>
  [...new Set(rows.filter((row) => row.link_id === linkId && !row.hidden).map((row) => row.deck_id))];

/**
 * Adding links to a deck: they go after its last one, in the order given;
 * ones already in it are skipped (a link is in a deck once).
 */
export const appendToDeck = (
  current: readonly Pick<DeckLink, 'link_id' | 'position'>[],
  linkIds: readonly string[],
): { link_id: string; position: number }[] => {
  const there = new Set(current.map((row) => row.link_id));
  let next = current.reduce((max, row) => Math.max(max, row.position), 0) + 1;
  const out: { link_id: string; position: number }[] = [];
  for (const id of linkIds) {
    if (there.has(id)) continue;
    there.add(id);
    out.push({ link_id: id, position: next++ });
  }
  return out;
};

/** The link ids with one moved from `from` to `to` (both clamped). */
export const moveInDeck = movePin;

/**
 * The writes that make `orderedLinkIds` the deck's order (1…n): only the
 * links whose number changes, so a move between neighbours writes two rows.
 */
export const deckPositionUpdates = (
  orderedLinkIds: readonly string[],
  current: ReadonlyMap<string, PinPosition>,
): { id: string; position: number }[] => pinPositionUpdates(orderedLinkIds, current);

/* ---------- Opening links ---------- */

/** Ask before opening more tabs than this at once. */
export const OPEN_ALL_CONFIRM_OVER = 20;

/** The URL if it's one a browser should open as a tab (http or https), else null. Never javascript:, data: or the like. */
export const openableUrl = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
};

/** A link's title for lists and copies: its title (entities decoded), else its host. */
export const deckLinkTitle = (link: { title?: string | null; url: string }): string =>
  (link.title ? decodeHtmlEntities(link.title).replace(/\s+/g, ' ').trim() : '') || getHostname(link.url);

/** “Copy links”: one URL per line, in order (only ones that can be opened). */
export const linksAsText = (links: readonly { url: string }[]): string =>
  links
    .map((link) => openableUrl(link.url))
    .filter((url): url is string => Boolean(url))
    .join('\n');

const escapeMarkdown = (text: string) => text.replace(/([\\[\]])/g, '\\$1');

/** “Copy as Markdown”: `- [title](url)` per line. */
export const linksAsMarkdown = (links: readonly { url: string; title?: string | null }[]): string =>
  links
    .flatMap((link) => {
      const url = openableUrl(link.url);
      return url ? [`- [${escapeMarkdown(deckLinkTitle(link))}](${url.replace(/\)/g, '%29').replace(/ /g, '%20')})`] : [];
    })
    .join('\n');

/* ---------- Share links ---------- */

/** `mxd_` + 32 random bytes as base64url (43 characters). */
export const DECK_SHARE_TOKEN_RE = /^mxd_[A-Za-z0-9_-]{43}$/;
export const isDeckShareToken = (value: unknown): value is string => typeof value === 'string' && DECK_SHARE_TOKEN_RE.test(value);

export const DECK_SHARE_LIMITS = {
  /** Live shares per deck. */
  perDeck: 5,
  /** Live shares per user. */
  perUser: 50,
  labelMax: 80,
} as const;

/** The expiries offered (days; null never expires). The app defaults to 30. */
export const DECK_SHARE_EXPIRIES: readonly (number | null)[] = [7, 30, 90, null];
export const DEFAULT_DECK_SHARE_EXPIRY = 30;

export type DeckShareState = 'live' | 'expired' | 'revoked';

export const deckShareState = (share: Pick<DeckShare, 'revoked_at' | 'expires_at'>, now = Date.now()): DeckShareState => {
  if (share.revoked_at) return 'revoked';
  if (share.expires_at && Date.parse(share.expires_at) <= now) return 'expired';
  return 'live';
};

/** The public page for a share token. */
export const deckSharePath = (token: string) => `/d/${token}`;

/** What a share link shows anyone who has it, and nothing more. */
export interface PublicDeck {
  name: string;
  links: { title: string; url: string; favicon_url: string | null }[];
}

/**
 * The public JSON for a shared deck: the name and, in order, each link's
 * title (its host when it has none), URL and icon. Only http(s) links; an
 * icon only when it's an http(s) URL too. Explicit fields, so nothing else
 * can leak through.
 */
export const toPublicDeck = (name: string, links: readonly { url: unknown; title?: unknown; favicon_url?: unknown }[]): PublicDeck => ({
  name: typeof name === 'string' && name.trim() ? name.trim().slice(0, DECK_NAME_MAX) : 'Deck',
  links: links.flatMap((link) => {
    const url = openableUrl(link.url);
    if (!url) return [];
    const title = typeof link.title === 'string' ? link.title : null;
    return [{ title: deckLinkTitle({ title, url }), url, favicon_url: openableUrl(link.favicon_url) }];
  }),
});

/** The public JSON as the page reads it: anything malformed becomes an empty deck rather than a crash. */
export const parsePublicDeck = (raw: unknown): PublicDeck | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.name !== 'string' || !Array.isArray(record.links)) return null;
  return toPublicDeck(record.name, record.links as { url: unknown; title?: unknown; favicon_url?: unknown }[]);
};
