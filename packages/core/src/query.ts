/*
 * The structured search (docs/decks.md → “One search, one rule”): what the
 * Everything bar, ⌘K and a deck's rule all mean by a search. Text typed with
 * operators is parsed into a `SearchQuery`; the same shape is what the URL
 * carries, what `decks.query` stores, and what the one matcher runs.
 *
 *   ramen "slow cooker" -pork site:example.com type:video deck:dinner today
 *
 * - plain words: every one must be found (core `search.ts` rules: any order,
 *   case and accents ignored);
 * - "exact phrase": found as written; -word: not found anywhere;
 * - site:<host>, type:<link|note|task|image|video>, deck:<name>,
 *   source:<x|youtube|pinterest|web>, in:<deck|loose>;
 * - saved-date words: today, yesterday, last week, last month
 *   (or saved:today…).
 *
 * Pure TS. No index, no service: a few thousand cards are matched in well
 * under a frame (`compileQuery` folds each card's text once and keeps it).
 */
import { SOURCE_KEYS } from './capture/input';
import { decodeHtmlEntities } from './entities';
import { isItemType, type ItemType } from './itemTypes';
import { authorHandle, cardDescription, isXPost, linkContentMeta, normalizeHandle } from './linkContent';
import { getHostname, getLinkTitle } from './links';
import { stripMarkdown } from './markdown';
import { foldText } from './search';
import { sourceOf, type SourceKey } from './sources';
import type { StreamItem } from './stream/items';
import { itemSavedAt } from './stream/sort';

/** What `type:` can name beyond the three item types: links that are pictures, videos or posts (a post is still a link). */
export type MediaKind = 'image' | 'video' | 'post';
export const MEDIA_KINDS: readonly MediaKind[] = ['image', 'video', 'post'];
export type SavedRange = 'today' | 'yesterday' | 'week' | 'month';
export const SAVED_RANGES: readonly SavedRange[] = ['today', 'yesterday', 'week', 'month'];
export const SAVED_LABELS: Record<SavedRange, string> = { today: 'Today', yesterday: 'Yesterday', week: 'Last week', month: 'Last month' };
/** `deck`: in at least one deck; `loose`: in none. */
export type DeckMembership = 'deck' | 'loose';

/** The Space filter's value for cards filed nowhere (the same word views.ts uses). */
const UNFILED = 'unfiled';

export interface SearchQuery {
  /** Plain words, as typed. */
  words: string[];
  phrases: string[];
  exclude: string[];
  /** Authors' handles, lower case, without the `@` (`from:@handle`). Any of them. */
  authors: string[];
  /** Hosts, lower case, without `www.`. Any of them. */
  sites: string[];
  /** Item types. With `kinds`: any of either. */
  types: ItemType[];
  kinds: MediaKind[];
  sources: SourceKey[];
  saved: SavedRange | null;
  /** Deck ids or names. Any of them. */
  decks: string[];
  in: DeckMembership | null;
  /** Space ids, or `unfiled`. Kept for the decks made from spaces and old links; no interface writes it. */
  spaces: string[];
  /** Tags stay as they were (UI hidden): ids, and “has none”. */
  tagIds: string[];
  untagged: boolean;
}

export const EMPTY_QUERY: SearchQuery = {
  words: [], phrases: [], exclude: [], authors: [], sites: [], types: [], kinds: [], sources: [], saved: null, decks: [], in: null, spaces: [], tagIds: [], untagged: false,
};

const unique = <T>(values: readonly T[]): T[] => Array.from(new Set(values));
const isSource = (value: string): value is SourceKey => (SOURCE_KEYS as readonly string[]).includes(value);
const isSavedRange = (value: unknown): value is SavedRange => typeof value === 'string' && (SAVED_RANGES as readonly string[]).includes(value);
const isMediaKind = (value: string): value is MediaKind => (MEDIA_KINDS as readonly string[]).includes(value);

/** A host as `site:` means it: no scheme, path or `www.`, lower case. */
export const normalizeSite = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');

/** A card's host as the Site facet shows it. */
export const siteOf = (url: string): string => normalizeSite(getHostname(url));

const SAVED_WORDS: Record<string, SavedRange> = {
  today: 'today',
  yesterday: 'yesterday',
  week: 'week',
  month: 'month',
  'last-week': 'week',
  'last-month': 'month',
  lastweek: 'week',
  lastmonth: 'month',
  'last week': 'week',
  'last month': 'month',
  'this-week': 'week',
  'this-month': 'month',
};

const TYPE_WORDS: Record<string, ItemType | MediaKind> = {
  link: 'link', links: 'link', note: 'note', notes: 'note', task: 'task', tasks: 'task', todo: 'task',
  image: 'image', images: 'image', picture: 'image', pictures: 'image', video: 'video', videos: 'video',
  post: 'post', posts: 'post', tweet: 'post', tweets: 'post',
};

const OPERATORS = ['site', 'type', 'deck', 'saved', 'in', 'is', 'source', 'from', 'space'] as const;
type Operator = (typeof OPERATORS)[number];
const isOperator = (value: string): value is Operator => (OPERATORS as readonly string[]).includes(value);

/** `-`? `operator:`? then a quoted or bare value. */
const TOKEN = /(-?)(?:([a-z]+):)?(?:"([^"]*)"?|(\S+))/gi;

const withValue = (query: SearchQuery, operator: Operator, value: string): boolean => {
  const lower = value.trim().toLowerCase();
  if (!lower) return false;
  switch (operator) {
    case 'site': {
      const site = normalizeSite(lower);
      if (!site) return false;
      query.sites.push(site);
      return true;
    }
    case 'type': {
      const type = TYPE_WORDS[lower];
      if (!type) return false;
      if (isMediaKind(type)) query.kinds.push(type);
      else query.types.push(type);
      return true;
    }
    case 'deck':
      query.decks.push(value.trim());
      return true;
    case 'saved': {
      const range = SAVED_WORDS[lower];
      if (!range) return false;
      query.saved = range;
      return true;
    }
    case 'in':
    case 'is':
      if (lower === 'loose') query.in = 'loose';
      else if (lower === 'deck' || lower === 'decks' || lower === 'a-deck') query.in = 'deck';
      else return false;
      return true;
    case 'source':
    case 'from': {
      // `from:x` is still the source; `from:@lee` (or any other word) is who wrote it
      const source = lower === 'twitter' ? 'x' : lower;
      if (isSource(source)) {
        query.sources.push(source);
        return true;
      }
      if (operator === 'source') return false;
      const handle = normalizeHandle(lower);
      if (!handle) return false;
      query.authors.push(handle);
      return true;
    }
    case 'space':
      query.spaces.push(value.trim());
      return true;
  }
};

/**
 * Text with operators → a query. Anything that isn't a known operator with a
 * value it understands is a plain word (so `https://…` and `re:view` search
 * as written). Bare `today`, `yesterday`, `last week` and `last month` are
 * the saved date; quote them to search for the words.
 */
export const parseQueryText = (text: string): SearchQuery => {
  const query: SearchQuery = { ...EMPTY_QUERY, words: [], phrases: [], exclude: [], authors: [], sites: [], types: [], kinds: [], sources: [], decks: [], spaces: [], tagIds: [] };
  const tokens: { minus: boolean; operator: string | undefined; quoted: string | undefined; bare: string | undefined; raw: string }[] = [];
  for (const match of text.matchAll(TOKEN)) {
    tokens.push({ minus: match[1] === '-', operator: match[2]?.toLowerCase(), quoted: match[3], bare: match[4], raw: match[0] });
  }
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const value = token.quoted ?? token.bare ?? '';
    if (token.operator && isOperator(token.operator) && !token.minus) {
      if (withValue(query, token.operator, value)) continue;
      query.words.push(token.raw);
      continue;
    }
    if (token.operator) {
      // Not an operator: the whole thing is a word (a URL, `c++:`…)
      if (token.minus && token.raw.length > 1) query.exclude.push(token.raw.slice(1));
      else query.words.push(token.raw);
      continue;
    }
    if (token.quoted !== undefined) {
      const phrase = token.quoted.replace(/\s+/g, ' ').trim();
      if (!phrase) continue;
      if (token.minus) query.exclude.push(phrase);
      else query.phrases.push(phrase);
      continue;
    }
    if (token.minus) {
      // A lone “-” is nothing; “-word” leaves it out
      if (value) query.exclude.push(value);
      continue;
    }
    const lower = value.toLowerCase();
    const next = tokens[i + 1];
    if (lower === 'last' && next && !next.minus && !next.operator && next.quoted === undefined && SAVED_WORDS[`last ${next.bare?.toLowerCase()}`]) {
      query.saved = SAVED_WORDS[`last ${next.bare?.toLowerCase()}`];
      i += 1;
      continue;
    }
    if (lower === 'today' || lower === 'yesterday') {
      query.saved = SAVED_WORDS[lower];
      continue;
    }
    // A lone “-”, or an operator still being typed (“site:”), isn't a word yet
    if (value === '-' || (value.endsWith(':') && isOperator(lower.slice(0, -1)))) continue;
    query.words.push(value);
  }
  return dedupe(query);
};

const dedupe = (query: SearchQuery): SearchQuery => ({
  ...query,
  words: query.words,
  phrases: unique(query.phrases),
  exclude: unique(query.exclude),
  authors: unique(query.authors),
  sites: unique(query.sites),
  types: unique(query.types),
  kinds: unique(query.kinds),
  sources: unique(query.sources),
  decks: unique(query.decks),
  spaces: unique(query.spaces),
  tagIds: unique(query.tagIds),
});

/** Whether text still being typed ends inside a quote (so a space doesn't finish anything yet). */
export const hasOpenQuote = (text: string): boolean => (text.match(/"/g)?.length ?? 0) % 2 === 1;

const quoteIfNeeded = (value: string) => (/\s/.test(value) ? `"${value}"` : value);

/** Only the text of a query (words, phrases, exclusions), as you'd type it. */
export const formatQueryWords = (query: Pick<SearchQuery, 'words' | 'phrases' | 'exclude'>): string =>
  [...query.phrases.map((phrase) => `"${phrase}"`), ...query.exclude.map((word) => `-${quoteIfNeeded(word)}`), ...query.words].join(' ');

/** A query as you'd type it; `deckName` turns a deck id into its name. */
export const formatQueryText = (query: SearchQuery, names: { deck?: (id: string) => string | undefined } = {}): string =>
  [
    ...query.authors.map((handle) => `from:@${handle}`),
    ...query.sites.map((site) => `site:${site}`),
    ...query.types.map((type) => `type:${type}`),
    ...query.kinds.map((kind) => `type:${kind}`),
    ...query.sources.map((source) => `source:${source}`),
    ...(query.saved ? [`saved:${query.saved}`] : []),
    ...query.decks.map((deck) => `deck:${quoteIfNeeded(names.deck?.(deck) ?? deck)}`),
    ...(query.in ? [`in:${query.in}`] : []),
    ...query.spaces.map((space) => `space:${space}`),
    formatQueryWords(query),
  ]
    .filter(Boolean)
    .join(' ');

/** Both queries at once: lists joined, the second's single values winning. */
export const mergeQueries = (a: SearchQuery, b: SearchQuery): SearchQuery =>
  dedupe({
    words: [...a.words, ...b.words],
    phrases: [...a.phrases, ...b.phrases],
    exclude: [...a.exclude, ...b.exclude],
    authors: [...a.authors, ...b.authors],
    sites: [...a.sites, ...b.sites],
    types: [...a.types, ...b.types],
    kinds: [...a.kinds, ...b.kinds],
    sources: [...a.sources, ...b.sources],
    saved: b.saved ?? a.saved,
    decks: [...a.decks, ...b.decks],
    in: b.in ?? a.in,
    spaces: [...a.spaces, ...b.spaces],
    tagIds: [...a.tagIds, ...b.tagIds],
    untagged: a.untagged || b.untagged,
  });

/** Everything but the plain words: what stacks as chips. */
export const withoutWords = (query: SearchQuery): SearchQuery => ({ ...query, words: [] });

/** Whether a query has anything a chip would show. */
export const hasOperators = (query: SearchQuery): boolean => !isEmptyQuery(withoutWords(query));

export const isEmptyQuery = (query: SearchQuery): boolean =>
  query.words.length === 0 &&
  query.phrases.length === 0 &&
  query.exclude.length === 0 &&
  query.authors.length === 0 &&
  query.sites.length === 0 &&
  query.types.length === 0 &&
  query.kinds.length === 0 &&
  query.sources.length === 0 &&
  !query.saved &&
  query.decks.length === 0 &&
  !query.in &&
  query.spaces.length === 0 &&
  query.tagIds.length === 0 &&
  !query.untagged;

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

export const sameQuery = (a: SearchQuery, b: SearchQuery): boolean =>
  sameList(a.words.map(foldText), b.words.map(foldText)) &&
  sameList(a.phrases.map(foldText), b.phrases.map(foldText)) &&
  sameList(a.exclude.map(foldText), b.exclude.map(foldText)) &&
  sameList(a.authors, b.authors) &&
  sameList(a.sites, b.sites) &&
  sameList(a.types, b.types) &&
  sameList(a.kinds, b.kinds) &&
  sameList(a.sources, b.sources) &&
  a.saved === b.saved &&
  sameList(a.decks, b.decks) &&
  a.in === b.in &&
  sameList(a.spaces, b.spaces) &&
  sameList(a.tagIds, b.tagIds) &&
  a.untagged === b.untagged;

/* ---------- Chips ---------- */

export type ChipKind = 'phrase' | 'exclude' | 'author' | 'site' | 'type' | 'kind' | 'source' | 'saved' | 'deck' | 'in' | 'space' | 'tag' | 'untagged';

export interface QueryChip {
  /** Stable while the query is: `site:example.com`. */
  id: string;
  kind: ChipKind;
  value: string;
  label: string;
}

const TYPE_LABELS: Record<ItemType | MediaKind, string> = { link: 'Links', note: 'Notes', task: 'Tasks', image: 'Images', video: 'Videos', post: 'Posts' };
const SOURCE_LABELS: Record<SourceKey, string> = { x: 'X', youtube: 'YouTube', pinterest: 'Pinterest', web: 'Other sites' };
export const sourceLabel = (source: SourceKey): string => SOURCE_LABELS[source];
export const typeLabel = (type: ItemType | MediaKind): string => TYPE_LABELS[type];

export interface QueryNames {
  deck?: (idOrName: string) => string | undefined;
  space?: (id: string) => string | undefined;
  tag?: (id: string) => string | undefined;
}

/** A query's operators as chips, in the order they read. Plain words aren't chips: they stay in the field. */
export const queryChips = (query: SearchQuery, names: QueryNames = {}): QueryChip[] => {
  const chip = (kind: ChipKind, value: string, label: string): QueryChip => ({ id: `${kind}:${value}`, kind, value, label });
  return [
    ...query.types.map((type) => chip('type', type, TYPE_LABELS[type])),
    ...query.kinds.map((kind) => chip('kind', kind, TYPE_LABELS[kind])),
    ...query.authors.map((handle) => chip('author', handle, `From @${handle}`)),
    ...query.sites.map((site) => chip('site', site, site)),
    ...query.sources.map((source) => chip('source', source, `From ${SOURCE_LABELS[source]}`)),
    ...(query.saved ? [chip('saved', query.saved, `Saved ${SAVED_LABELS[query.saved].toLowerCase()}`)] : []),
    ...query.decks.map((deck) => chip('deck', deck, `Deck: ${names.deck?.(deck) ?? deck}`)),
    ...(query.in ? [chip('in', query.in, query.in === 'loose' ? 'No deck' : 'In a deck')] : []),
    ...query.spaces.map((space) => chip('space', space, space === UNFILED ? 'Not in a space' : `Space: ${names.space?.(space) ?? 'gone'}`)),
    ...query.tagIds.map((tag) => chip('tag', tag, `Tag: ${names.tag?.(tag) ?? 'gone'}`)),
    ...(query.untagged ? [chip('untagged', '1', 'Untagged')] : []),
    ...query.phrases.map((phrase) => chip('phrase', phrase, `“${phrase}”`)),
    ...query.exclude.map((word) => chip('exclude', word, `Not ${word}`)),
  ];
};

const without = <T>(values: readonly T[], value: unknown): T[] => values.filter((entry) => entry !== value);

/** The query with one chip taken off. */
export const removeChip = (query: SearchQuery, chip: Pick<QueryChip, 'kind' | 'value'>): SearchQuery => {
  switch (chip.kind) {
    case 'phrase': return { ...query, phrases: without(query.phrases, chip.value) };
    case 'exclude': return { ...query, exclude: without(query.exclude, chip.value) };
    case 'author': return { ...query, authors: without(query.authors, chip.value) };
    case 'site': return { ...query, sites: without(query.sites, chip.value) };
    case 'type': return { ...query, types: without(query.types, chip.value) };
    case 'kind': return { ...query, kinds: without(query.kinds, chip.value) };
    case 'source': return { ...query, sources: without(query.sources, chip.value) };
    case 'saved': return { ...query, saved: null };
    case 'deck': return { ...query, decks: without(query.decks, chip.value) };
    case 'in': return { ...query, in: null };
    case 'space': return { ...query, spaces: without(query.spaces, chip.value) };
    case 'tag': return { ...query, tagIds: without(query.tagIds, chip.value) };
    case 'untagged': return { ...query, untagged: false };
  }
};

/* ---------- The URL ---------- */

/** The raw URL values, keyed by meaning; the app maps them to its parameter names. */
export interface QueryParams {
  q: string | null;
  type: string | null;
  source: string | null;
  space: string | null;
  tags: string | null;
  untagged: string | null;
  site: string | null;
  /** Authors' handles (`from:@handle`), comma-separated, without the `@`. */
  from?: string | null;
  saved: string | null;
  deck: string | null;
  in: string | null;
}

const list = (value: string | null): string[] => (value ? value.split(',').map((entry) => entry.trim()).filter(Boolean) : []);

/** The URL → a query. `q` may itself hold operators (a link someone typed); they count too. */
export const parseQueryParams = (params: QueryParams): SearchQuery => {
  const typed = parseQueryText(params.q ?? '');
  const types = list(params.type);
  return mergeQueries(typed, {
    ...EMPTY_QUERY,
    types: types.filter(isItemType),
    kinds: types.filter(isMediaKind),
    sources: list(params.source).filter(isSource),
    spaces: list(params.space),
    tagIds: list(params.tags),
    untagged: params.untagged === '1',
    sites: list(params.site).map(normalizeSite).filter(Boolean),
    authors: list(params.from ?? null).map((handle) => normalizeHandle(handle)?.toLowerCase()).filter((handle): handle is string => Boolean(handle)),
    saved: isSavedRange(params.saved) ? params.saved : null,
    decks: list(params.deck),
    in: params.in === 'deck' || params.in === 'loose' ? params.in : null,
  });
};

/** A query → URL values; null drops the parameter. */
export const formatQueryParams = (query: SearchQuery): QueryParams => {
  const join = (values: readonly string[]) => (values.length ? values.join(',') : null);
  return {
    q: formatQueryWords(query) || null,
    type: join([...query.types, ...query.kinds]),
    source: join(query.sources),
    space: join(query.spaces),
    tags: join(query.tagIds),
    untagged: query.untagged ? '1' : null,
    site: join(query.sites),
    from: join(query.authors),
    saved: query.saved,
    // A deck's name can hold a comma; ids never do
    deck: join(query.decks.map((deck) => deck.replace(/,/g, ' '))),
    in: query.in,
  };
};

/* ---------- Stored (decks.query) ---------- */

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '') : []);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A stored rule, read forgivingly (vault rule: unknown or broken fields fall
 * back to nothing). The `filters` part is the shape saved views use.
 * Returns null for no rule at all, or one that says nothing.
 */
export const parseStoredQuery = (raw: unknown): SearchQuery | null => {
  if (!isRecord(raw)) return null;
  const filters = isRecord(raw.filters) ? raw.filters : {};
  const query = dedupe({
    words: strings(raw.words),
    phrases: strings(raw.phrases),
    exclude: strings(raw.exclude),
    sites: strings(raw.sites).map(normalizeSite).filter(Boolean),
    authors: strings(raw.authors).map((handle) => normalizeHandle(handle)?.toLowerCase()).filter((handle): handle is string => Boolean(handle)),
    types: strings(filters.types).filter(isItemType),
    kinds: strings(raw.kinds).filter(isMediaKind),
    sources: strings(filters.sources).filter(isSource),
    saved: isSavedRange(raw.saved) ? raw.saved : null,
    decks: strings(raw.decks),
    in: raw.in === 'deck' || raw.in === 'loose' ? raw.in : null,
    spaces: strings(filters.spaces),
    tagIds: strings(filters.tagIds),
    untagged: filters.untagged === true,
  });
  return isEmptyQuery(query) ? null : query;
};

/** The JSON kept in `decks.query`: only what's set. */
export const serializeQuery = (query: SearchQuery): Record<string, unknown> => {
  const filters: Record<string, unknown> = {};
  if (query.types.length) filters.types = [...query.types];
  if (query.sources.length) filters.sources = [...query.sources];
  if (query.spaces.length) filters.spaces = [...query.spaces];
  if (query.tagIds.length) filters.tagIds = [...query.tagIds];
  if (query.untagged) filters.untagged = true;
  return {
    ...(Object.keys(filters).length ? { filters } : {}),
    ...(query.words.length ? { words: [...query.words] } : {}),
    ...(query.phrases.length ? { phrases: [...query.phrases] } : {}),
    ...(query.exclude.length ? { exclude: [...query.exclude] } : {}),
    ...(query.sites.length ? { sites: [...query.sites] } : {}),
    ...(query.authors.length ? { authors: [...query.authors] } : {}),
    ...(query.kinds.length ? { kinds: [...query.kinds] } : {}),
    ...(query.saved ? { saved: query.saved } : {}),
    ...(query.decks.length ? { decks: [...query.decks] } : {}),
    ...(query.in ? { in: query.in } : {}),
  };
};

/* ---------- Plain words for a rule ---------- */

/** A rule in a few plain words, for a deck's header: “ramen” · example.com · videos. */
export const describeQuery = (query: SearchQuery, names: QueryNames = {}): string => {
  const parts: string[] = [];
  const text = [...query.phrases, ...query.words].join(' ');
  if (text) parts.push(`“${text}”`);
  query.exclude.forEach((word) => parts.push(`not ${word}`));
  query.authors.forEach((handle) => parts.push(`from @${handle}`));
  query.sites.forEach((site) => parts.push(site));
  [...query.types, ...query.kinds].forEach((type) => parts.push(TYPE_LABELS[type].toLowerCase()));
  query.sources.forEach((source) => parts.push(`from ${SOURCE_LABELS[source]}`));
  if (query.saved) parts.push(`saved ${SAVED_LABELS[query.saved].toLowerCase()}`);
  query.decks.forEach((deck) => parts.push(`the deck “${names.deck?.(deck) ?? deck}”`));
  if (query.in) parts.push(query.in === 'loose' ? 'cards in no deck' : 'cards in a deck');
  query.spaces.forEach((space) => parts.push(space === UNFILED ? 'cards in no space' : `the space “${names.space?.(space) ?? 'gone'}”`));
  query.tagIds.forEach((tag) => parts.push(`tagged ${names.tag?.(tag) ?? 'gone'}`));
  if (query.untagged) parts.push('untagged');
  return parts.join(' · ');
};

/** A name to offer for a deck made from a search: its words, else its site, else nothing. */
export const suggestDeckName = (query: SearchQuery, names: QueryNames = {}): string | null => {
  const text = [...query.phrases, ...query.words].join(' ').trim();
  const pick = text || (query.authors[0] && `@${query.authors[0]}`) || query.sites[0] || (query.decks[0] && (names.deck?.(query.decks[0]) ?? query.decks[0])) || [...query.types, ...query.kinds].map((type) => TYPE_LABELS[type])[0] || '';
  return pick ? pick.charAt(0).toUpperCase() + pick.slice(1) : null;
};

/* ---------- Matching ---------- */

const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|tiktok\.com|dailymotion\.com|loom\.com)$/;
const IMAGE_HOSTS = /(^|\.)(pinterest\.[a-z.]+|pin\.it|imgur\.com|flickr\.com|unsplash\.com|dribbble\.com|are\.na)$/;
const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i;
const VIDEO_PATH = /\.(mp4|mov|webm|m4v)(\?|#|$)/i;

/** Whether a link is a picture or a video, going by where it's from and how its address ends. */
export const mediaKindOf = (link: { url: string; source?: string | null }): MediaKind | null => {
  const host = siteOf(link.url);
  const source = sourceOf(link).key;
  if (source === 'youtube' || VIDEO_HOSTS.test(host) || VIDEO_PATH.test(link.url)) return 'video';
  if (source === 'pinterest' || IMAGE_HOSTS.test(host) || IMAGE_PATH.test(link.url)) return 'image';
  return null;
};

const DAY = 86_400_000;

/** The time span a saved-date word means, as [from, to) in ms. Days are the device's. */
export const savedRangeBounds = (range: SavedRange, now: number): [number, number] => {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const today = midnight.getTime();
  if (range === 'today') return [today, Infinity];
  if (range === 'yesterday') {
    const before = new Date(today);
    before.setDate(before.getDate() - 1);
    return [before.getTime(), today];
  }
  return [today - (range === 'week' ? 6 : 29) * DAY, Infinity];
};

const linkHaystack = (link: Extract<StreamItem, { type: 'link' }>['link']): string => {
  const meta = linkContentMeta(link);
  return [
    getLinkTitle(link),
    link.excerpt ? decodeHtmlEntities(link.excerpt) : '',
    meta?.author?.name ?? '',
    meta?.author?.handle ? `@${meta.author.handle}` : '',
    getHostname(link.url),
    link.url,
    cardDescription(link),
    meta?.quoted?.text ?? '',
  ].join('\n');
};

/** All of a card's text, folded, one field per line (so a phrase never spans two fields). Worked out once per card. */
const haystacks = new WeakMap<object, string>();
export const itemHaystack = (item: StreamItem): string => {
  const row = item.type === 'link' ? item.link : item.type === 'note' ? item.note : item.task;
  let text = haystacks.get(row);
  if (text === undefined) {
    text = foldText(
      item.type === 'link'
        ? linkHaystack(item.link)
        : item.type === 'note'
          ? [item.note.title ?? '', stripMarkdown(item.note.body ?? '')].join('\n')
          : [item.task.title, item.task.detail ?? ''].join('\n'),
    );
    haystacks.set(row, text);
  }
  return text;
};

/** What matching needs to know beyond the card itself. */
export interface QueryContext {
  /** Space ids the item is filed in. */
  spacesOf?: (key: string) => readonly string[];
  /** Deck ids the item is in right now (rule, added, not hidden): what “in a deck” and “loose” ask. */
  decksOf?: (key: string) => readonly string[];
  /** A `deck:` value (id or name) → deck ids. */
  resolveDeck?: (idOrName: string) => readonly string[];
  /** Whether a deck shows the item right now: what `deck:` asks. Without it, `decksOf` answers. */
  deckHas?: (deckId: string, key: string) => boolean;
  /** For the saved-date words; defaults to now. */
  now?: number;
}

const NONE: readonly string[] = [];

/** `site:nyt` finds nytimes.com; `site:example.com` finds it and its subdomains. */
const siteMatches = (host: string, site: string) =>
  site.includes('.') ? host === site || host.endsWith(`.${site}`) : host.split('.').some((label) => label.includes(site));

/**
 * A query as one test, built once and run on every card. (Build it once per
 * keystroke, not once per card.)
 */
export const compileQuery = (query: SearchQuery, context: QueryContext = {}): ((item: StreamItem) => boolean) => {
  if (isEmptyQuery(query)) return () => true;
  const words = query.words.flatMap((word) => foldText(word).split(/\s+/)).filter(Boolean);
  const phrases = query.phrases.map(foldText);
  const exclude = query.exclude.map(foldText).filter(Boolean);
  const needsText = words.length > 0 || phrases.length > 0 || exclude.length > 0;
  const anyType = query.types.length > 0 || query.kinds.length > 0;
  const bounds = query.saved ? savedRangeBounds(query.saved, context.now ?? Date.now()) : null;
  const spacesOf = context.spacesOf ?? (() => NONE);
  const decksOf = context.decksOf ?? (() => NONE);
  const deckIds = query.decks.length ? [...new Set(query.decks.flatMap((deck) => [...(context.resolveDeck?.(deck) ?? [])]))] : null;
  const deckHas = context.deckHas ?? ((deckId: string, key: string) => decksOf(key).includes(deckId));

  return (item) => {
    if (anyType) {
      const byType = query.types.includes(item.type);
      const byKind =
        !byType &&
        query.kinds.length > 0 &&
        item.type === 'link' &&
        query.kinds.some((kind) => (kind === 'post' ? isXPost(item.link) : mediaKindOf(item.link) === kind));
      if (!byType && !byKind) return false;
    }
    if (query.sources.length && !(item.type === 'link' && query.sources.includes(sourceOf(item.link).key))) return false;
    if (query.authors.length) {
      if (item.type !== 'link') return false;
      const handle = authorHandle(item.link);
      if (!handle || !query.authors.includes(handle)) return false;
    }
    if (query.sites.length) {
      if (item.type !== 'link') return false;
      const host = siteOf(item.link.url);
      if (!query.sites.some((site) => siteMatches(host, site))) return false;
    }
    if (bounds) {
      const at = Date.parse(itemSavedAt(item));
      if (!(at >= bounds[0] && at < bounds[1])) return false;
    }
    if (query.spaces.length) {
      const filed = spacesOf(item.key);
      if (!query.spaces.some((space) => (space === UNFILED ? filed.length === 0 : filed.includes(space)))) return false;
    }
    if (query.tagIds.length || query.untagged) {
      const has = query.tagIds.some((id) => item.tags.some((tag) => tag.id === id));
      if (!has && !(query.untagged && item.tags.length === 0)) return false;
    }
    if (deckIds && !deckIds.some((id) => deckHas(id, item.key))) return false;
    if (query.in) {
      const decks = decksOf(item.key);
      if (query.in === 'deck' && decks.length === 0) return false;
      if (query.in === 'loose' && decks.length > 0) return false;
    }
    if (needsText) {
      const text = itemHaystack(item);
      for (const word of words) if (!text.includes(word)) return false;
      for (const phrase of phrases) if (!text.includes(phrase)) return false;
      for (const word of exclude) if (text.includes(word)) return false;
    }
    return true;
  };
};

/** One card against one query. For a list, `compileQuery` once and filter. */
export const matchesQuery = (item: StreamItem, query: SearchQuery, context: QueryContext = {}): boolean => compileQuery(query, context)(item);

/**
 * The same query for jots (the Timeline, and the grid's woven-in jots). A jot
 * is only its text, a time and maybe a space: it never matches a query that
 * asks for a type, a site, a source, a deck or a tag, and passes the rest.
 */
export const compileJotQuery = (
  query: SearchQuery,
  context: Pick<QueryContext, 'now'> = {},
): ((jot: { body: string; created_at: string; profile_id?: string | null }) => boolean) => {
  if (isEmptyQuery(query)) return () => true;
  if (query.types.length || query.kinds.length || query.authors.length || query.sources.length || query.sites.length || query.decks.length || query.in || query.tagIds.length || query.untagged) {
    return () => false;
  }
  const words = query.words.flatMap((word) => foldText(word).split(/\s+/)).filter(Boolean);
  const phrases = query.phrases.map(foldText);
  const exclude = query.exclude.map(foldText).filter(Boolean);
  const needsText = words.length > 0 || phrases.length > 0 || exclude.length > 0;
  const bounds = query.saved ? savedRangeBounds(query.saved, context.now ?? Date.now()) : null;
  return (jot) => {
    if (bounds) {
      const at = Date.parse(jot.created_at);
      if (!(at >= bounds[0] && at < bounds[1])) return false;
    }
    if (query.spaces.length && !query.spaces.some((space) => (space === UNFILED ? !jot.profile_id : jot.profile_id === space))) return false;
    if (needsText) {
      const text = foldText(jot.body);
      for (const word of words) if (!text.includes(word)) return false;
      for (const phrase of phrases) if (!text.includes(phrase)) return false;
      for (const word of exclude) if (text.includes(word)) return false;
    }
    return true;
  };
};

/* ---------- Facets ---------- */

/** The sites with the most cards, most first: what the Site chip offers. */
export const topSites = (items: readonly StreamItem[], limit = 12): { site: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.type !== 'link') continue;
    const site = siteOf(item.link.url);
    if (site) counts.set(site, (counts.get(site) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([site, count]) => ({ site, count }))
    .sort((a, b) => b.count - a.count || a.site.localeCompare(b.site))
    .slice(0, limit);
};
