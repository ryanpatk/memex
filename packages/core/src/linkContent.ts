/*
 * Link content (Milestone B1, docs/link-content.md): what a saved link SAYS.
 * memex-scraper reads a post's text (X) or a page's readable text once, in
 * the background, and the link keeps it in four columns: `excerpt`,
 * `content_meta` (small JSON: who wrote it, its pictures, a quoted post,
 * which source answered), `content_status` and `content_fetched_at`.
 *
 * This module is the one place that reads and writes that shape: the
 * forgiving parser for `content_meta`, the caps, what the scraper's answer
 * becomes on a link, and what a card shows (text, author, picture). Pure TS,
 * shared by the web app, memex-api and tests. Fetched text is data from the
 * web: it is only ever shown as plain text.
 */
import { decodeHtmlEntities } from './entities';
import { getHostname, getLinkTitle } from './links';
import type { Link } from './types';

export type ContentStatus = 'pending' | 'done' | 'failed' | 'skipped';
export const CONTENT_STATUSES: readonly ContentStatus[] = ['pending', 'done', 'failed', 'skipped'];
export type ContentKind = 'x-post' | 'page';
export type ContentSource = 'extension' | 'fxtwitter' | 'syndication' | 'oembed' | 'meta' | 'page';
export const CONTENT_SOURCES: readonly ContentSource[] = ['extension', 'fxtwitter', 'syndication', 'oembed', 'meta', 'page'];

export interface ContentAuthor {
  name?: string;
  /** Without the `@`. */
  handle?: string;
  avatar?: string;
}
export interface ContentMedia {
  type: 'photo' | 'video';
  url: string;
  thumb?: string;
}
export interface ContentQuoted {
  text: string;
  author_name?: string;
  author_handle?: string;
  url?: string;
}
export interface LinkContentMeta {
  kind?: ContentKind;
  source?: ContentSource;
  author?: ContentAuthor;
  media?: ContentMedia[];
  quoted?: ContentQuoted;
  thread?: boolean;
  lang?: string;
  /** The source may have cut the text short (oEmbed does for long posts). */
  truncated?: boolean;
  /** The post's own time, ISO. */
  created_at?: string;
  /** Who asked for the read: 'app' · 'api'. */
  fetched_by?: string;
  /** How many reads have been tried (B2's retry uses it). */
  attempts?: number;
}

/** A post's text is kept whole up to this. */
export const POST_EXCERPT_MAX = 4000;
/** A page keeps the start of its readable text. */
export const PAGE_EXCERPT_MAX = 1500;
export const QUOTED_TEXT_MAX = 300;
export const MEDIA_MAX = 4;
/** `content_meta` stays small: about this many bytes of JSON. */
export const CONTENT_META_MAX_BYTES = 2048;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
};
const httpUrl = (value: unknown): string | undefined => {
  const raw = text(value, 2000);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
};

/** A handle as X writes it, without the `@`; undefined when it isn't one. */
export const normalizeHandle = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const handle = raw.trim().replace(/^@/, '');
  return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : undefined;
};

/* ---------- Text ---------- */

/**
 * Fetched text, tidied: spaces collapsed inside a line, at most one blank
 * line between paragraphs, no control characters.
 */
export const tidyText = (raw: string): string =>
  raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * At most `max` characters of tidied text. `atWord` (pages) ends at the last
 * whole word and adds an ellipsis; a post is cut hard.
 */
export const capExcerpt = (raw: unknown, max: number, atWord = false): string => {
  if (typeof raw !== 'string') return '';
  const tidy = tidyText(decodeHtmlEntities(raw));
  if (tidy.length <= max) return tidy;
  if (!atWord) return tidy.slice(0, max);
  const cut = tidy.slice(0, max);
  const space = cut.search(/\s\S*$/);
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/* ---------- X ---------- */

const X_HOSTS = new Set(['x.com', 'twitter.com', 'mobile.twitter.com', 'mobile.x.com']);

/*
 * The grid asks these for every card on every layout (20,000+ at scale), so
 * each answers from a plain string test when it can and remembers the rest:
 * `new URL(…)` costs microseconds, and thousands of them per frame drop frames.
 */

/** A bounded string → answer memo (oldest out first). The answer depends on the string alone. */
export const memoByString = <T>(limit: number, compute: (value: string) => T) => {
  const cache = new Map<string, T>();
  return (value: string): T => {
    const hit = cache.get(value);
    if (hit !== undefined || cache.has(value)) return hit as T;
    const answer = compute(value);
    if (cache.size >= limit) cache.delete(cache.keys().next().value as string);
    cache.set(value, answer);
    return answer;
  };
};
const MEMO_LIMIT = 50_000;

/**
 * No X host can be in a string without one of these: the parser could only
 * find one through `%` escapes, non-ASCII look-alikes, or the tabs and line
 * breaks it drops (anything outside printable ASCII).
 */
const MAYBE_X_HOST = /x\.com|twitter\.com|%|[^ -~]/i;

const parseXPostRef = (rawUrl: string): { handle: string | null; id: string } | null => {
  if (!MAYBE_X_HOST.test(rawUrl)) return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!X_HOSTS.has(url.hostname.toLowerCase().replace(/^www\./, ''))) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'i') {
    const id = parts[1] === 'web' && parts[2] === 'status' ? parts[3] : parts[1] === 'status' ? parts[2] : undefined;
    return id && /^\d{1,20}$/.test(id) ? Object.freeze({ handle: null, id }) : null;
  }
  if (parts.length < 3 || (parts[1] !== 'status' && parts[1] !== 'statuses')) return null;
  const handle = normalizeHandle(parts[0]);
  return handle && /^\d{1,20}$/.test(parts[2]) ? Object.freeze({ handle, id: parts[2] }) : null;
};
const xPostRefOf = memoByString(MEMO_LIMIT, parseXPostRef);

/** An X post's address in parts; null for anything else. `handle` is null for `/i/web/status/<id>`. (Shared, frozen answers.) */
export const xPostRef = (rawUrl: string | null | undefined): { handle: string | null; id: string } | null =>
  rawUrl ? xPostRefOf(rawUrl) : null;

/** Only a string naming X's image host (or hiding a host behind escapes) can be an avatar. */
const MAYBE_TWIMG = /twimg|%|[^ -~]/i;

const parseAvatarUrl = (rawUrl: string): boolean => {
  if (!MAYBE_TWIMG.test(rawUrl)) return false;
  try {
    const url = new URL(rawUrl);
    return url.hostname.toLowerCase() === 'pbs.twimg.com' && /^\/(profile_images|default_profile_images)\//.test(url.pathname);
  } catch {
    return false;
  }
};
const isAvatarUrlOf = memoByString(MEMO_LIMIT, parseAvatarUrl);

/**
 * A profile picture on X's image host (any size: `_normal`, `_bigger`,
 * `_400x400`, none). On a post with no photo, X's `og:image` is this, so it
 * must never be a card's picture.
 */
export const isAvatarUrl = (rawUrl: string | null | undefined): boolean => (rawUrl ? isAvatarUrlOf(rawUrl) : false);

/** The 400 px form of an avatar that came as `_normal`, `_bigger` or `_mini`. */
export const upgradeAvatarUrl = (url: string): string => (isAvatarUrl(url) ? url.replace(/_(normal|bigger|mini)(\.[a-z0-9]+)?$/i, '_400x400$2') : url);

/* ---------- content_meta ---------- */

const parseAuthor = (raw: unknown): ContentAuthor | undefined => {
  if (!isRecord(raw)) return undefined;
  const author: ContentAuthor = {};
  const name = text(typeof raw.name === 'string' ? decodeHtmlEntities(raw.name) : raw.name, 100);
  const handle = normalizeHandle(raw.handle);
  const avatar = httpUrl(raw.avatar);
  if (name) author.name = name;
  if (handle) author.handle = handle;
  if (avatar) author.avatar = avatar;
  return Object.keys(author).length ? author : undefined;
};

const parseMedia = (raw: unknown): ContentMedia[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const media: ContentMedia[] = [];
  for (const one of raw) {
    if (media.length >= MEDIA_MAX) break;
    if (!isRecord(one)) continue;
    const url = httpUrl(one.url);
    if (!url || isAvatarUrl(url)) continue;
    const thumb = httpUrl(one.thumb);
    media.push({ type: one.type === 'video' ? 'video' : 'photo', url, ...(thumb && !isAvatarUrl(thumb) ? { thumb } : {}) });
  }
  return media.length ? media : undefined;
};

const parseQuoted = (raw: unknown): ContentQuoted | undefined => {
  if (!isRecord(raw)) return undefined;
  const quotedText = capExcerpt(raw.text, QUOTED_TEXT_MAX);
  if (!quotedText) return undefined;
  const name = text(typeof raw.author_name === 'string' ? decodeHtmlEntities(raw.author_name) : raw.author_name, 100);
  const handle = normalizeHandle(raw.author_handle);
  const url = httpUrl(raw.url);
  return { text: quotedText, ...(name ? { author_name: name } : {}), ...(handle ? { author_handle: handle } : {}), ...(url ? { url } : {}) };
};

/**
 * `content_meta` as stored (or as a scraper sent it) → the shape this module
 * promises. Forgiving: anything that isn't an object is null, unknown keys
 * are dropped, bad values are left out. Engagement numbers never survive.
 */
export const parseContentMeta = (raw: unknown): LinkContentMeta | null => {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!isRecord(value)) return null;
  const meta: LinkContentMeta = {};
  if (value.kind === 'x-post' || value.kind === 'page') meta.kind = value.kind;
  if (typeof value.source === 'string' && (CONTENT_SOURCES as readonly string[]).includes(value.source)) meta.source = value.source as ContentSource;
  const author = parseAuthor(value.author);
  if (author) meta.author = author;
  const media = parseMedia(value.media);
  if (media) meta.media = media;
  const quoted = parseQuoted(value.quoted);
  if (quoted) meta.quoted = quoted;
  if (value.thread === true) meta.thread = true;
  const lang = text(value.lang, 12);
  if (lang) meta.lang = lang;
  if (value.truncated === true) meta.truncated = true;
  const created = text(value.created_at, 40);
  if (created && !Number.isNaN(Date.parse(created))) meta.created_at = new Date(created).toISOString();
  const fetchedBy = text(value.fetched_by, 20);
  if (fetchedBy) meta.fetched_by = fetchedBy;
  if (typeof value.attempts === 'number' && Number.isInteger(value.attempts) && value.attempts >= 0) meta.attempts = Math.min(value.attempts, 99);
  return meta;
};

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Under the size cap, giving up the least important parts first (quoted text, then pictures past the first). */
export const fitContentMeta = (meta: LinkContentMeta): LinkContentMeta => {
  let fitted = meta;
  if (bytes(fitted) > CONTENT_META_MAX_BYTES && fitted.media && fitted.media.length > 1) fitted = { ...fitted, media: fitted.media.slice(0, 1) };
  if (bytes(fitted) > CONTENT_META_MAX_BYTES && fitted.quoted) fitted = { ...fitted, quoted: { ...fitted.quoted, text: fitted.quoted.text.slice(0, 120) } };
  if (bytes(fitted) > CONTENT_META_MAX_BYTES) {
    const rest = { ...fitted };
    delete rest.quoted;
    delete rest.media;
    fitted = rest;
  }
  return fitted;
};

/* ---------- The scraper's answer ---------- */

/** memex-scraper's `data` (scraper/README.md). The first six fields are the old contract. */
export interface ScrapedContent {
  title?: string;
  description?: string;
  image?: string;
  logo?: string | null;
  url?: string;
  scrapedAt?: string;
  excerpt?: string;
  kind?: ContentKind;
  source?: ContentSource;
  author?: ContentAuthor;
  media?: ContentMedia[];
  quoted?: ContentQuoted;
  thread?: boolean;
  lang?: string;
  truncated?: boolean;
  created_at?: string;
}

export interface LinkContentPatch {
  excerpt: string | null;
  content_meta: LinkContentMeta | null;
  content_status: ContentStatus;
  content_fetched_at: string;
}

/**
 * What a read of the page becomes on the link. `scraped` null (or empty)
 * means the read failed: status `failed`, nothing else lost (`previous` keeps
 * the excerpt and meta a link already had). A page with nothing to read is
 * `skipped`. `attempts` goes up by one each time.
 */
export const contentFromScrape = (
  scraped: ScrapedContent | null | undefined,
  options: { now: string; fetchedBy?: string; previous?: { excerpt?: string | null; content_meta?: unknown } } = { now: new Date().toISOString() },
): LinkContentPatch => {
  const before = parseContentMeta(options.previous?.content_meta) ?? {};
  const attempts = (before.attempts ?? 0) + 1;
  const keptExcerpt = options.previous?.excerpt?.trim() ? (options.previous.excerpt as string) : null;
  const answered = scraped && (scraped.url || scraped.title || scraped.excerpt || scraped.description || scraped.kind);
  if (!answered) {
    return {
      excerpt: keptExcerpt,
      content_meta: fitContentMeta({ ...before, attempts, ...(options.fetchedBy ? { fetched_by: options.fetchedBy } : {}) }),
      content_status: keptExcerpt ? 'done' : 'failed',
      content_fetched_at: options.now,
    };
  }
  const kind: ContentKind = scraped.kind === 'x-post' ? 'x-post' : 'page';
  const excerpt = kind === 'x-post' ? capExcerpt(scraped.excerpt, POST_EXCERPT_MAX) : capExcerpt(scraped.excerpt, PAGE_EXCERPT_MAX, true);
  const parsed = parseContentMeta({ ...scraped, kind }) ?? {};
  const meta = fitContentMeta({ ...parsed, kind, attempts, ...(options.fetchedBy ? { fetched_by: options.fetchedBy } : {}) });
  return {
    excerpt: excerpt || keptExcerpt,
    content_meta: meta,
    content_status: excerpt || keptExcerpt ? 'done' : 'skipped',
    content_fetched_at: options.now,
  };
};

/**
 * The title, description, icon and picture a read may fill: only the ones
 * the link doesn't have yet. Nothing a person typed is ever replaced, and an
 * avatar is never a picture.
 */
export const fillFromScrape = (
  link: Pick<Link, 'title' | 'description' | 'favicon_url' | 'preview_image_url'>,
  scraped: ScrapedContent | null | undefined,
): Partial<Pick<Link, 'title' | 'description' | 'favicon_url' | 'preview_image_url'>> => {
  if (!scraped) return {};
  const fill: Partial<Pick<Link, 'title' | 'description' | 'favicon_url' | 'preview_image_url'>> = {};
  const title = text(typeof scraped.title === 'string' ? decodeHtmlEntities(scraped.title) : scraped.title, 500);
  const description = text(typeof scraped.description === 'string' ? decodeHtmlEntities(scraped.description) : scraped.description, 2000);
  if (!link.title?.trim() && title) fill.title = title;
  if (!link.description?.trim() && description) fill.description = description;
  if (!link.favicon_url && scraped.logo) fill.favicon_url = scraped.logo;
  if (!link.preview_image_url && scraped.image && !isAvatarUrl(scraped.image)) fill.preview_image_url = scraped.image;
  return fill;
};

/* ---------- What a card shows ---------- */

type CardLink = Pick<Link, 'url' | 'title' | 'description' | 'preview_image_url' | 'source'> & {
  excerpt?: string | null;
  content_meta?: unknown;
};

const metaCache = new WeakMap<object, LinkContentMeta | null>();
/** A link's `content_meta`, parsed once per row object. */
export const linkContentMeta = (link: { content_meta?: unknown }): LinkContentMeta | null => {
  const raw = link.content_meta;
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') return parseContentMeta(raw);
  const cached = metaCache.get(raw as object);
  if (cached !== undefined) return cached;
  const parsed = parseContentMeta(raw);
  metaCache.set(raw as object, parsed);
  return parsed;
};

/*
 * Per row: a row is never changed in place (a change makes a new object), so
 * an answer kept against the row object stays right, and goes when the row
 * does. The grid asks these for every card on every layout.
 */
const isPostMemo = new WeakMap<object, boolean>();
const cardTextMemo = new WeakMap<object, string>();

/** An X post: read as one, saved from X, or an X status address. */
export const isXPost = (link: Pick<CardLink, 'url' | 'source' | 'content_meta'>): boolean => {
  const known = isPostMemo.get(link);
  if (known !== undefined) return known;
  const kind = linkContentMeta(link)?.kind;
  const answer =
    kind === 'x-post' ||
    Boolean(xPostRef(link.url)) ||
    ((link.source === 'x' || link.source === 'x:bookmark') && kind !== 'page' && /(^|\.)(x|twitter)\.com$/.test(getHostname(link.url)));
  isPostMemo.set(link, answer);
  return answer;
};

/**
 * The text a card leads with: the excerpt; for an X post saved before B1,
 * the description it already has (that is where the post text went). Decoded
 * to plain text at read time so older stored rows render cleanly immediately.
 */
export const cardText = (link: CardLink): string => {
  const known = cardTextMemo.get(link);
  if (known !== undefined) return known;
  const excerpt = link.excerpt?.trim();
  const answer = excerpt ? decodeHtmlEntities(excerpt) : isXPost(link) ? decodeHtmlEntities(link.description?.trim() ?? '') : '';
  cardTextMemo.set(link, answer);
  return answer;
};

/** A link's description, decoded to plain text for display and search. */
export const cardDescription = (link: Pick<Link, 'description'>): string =>
  decodeHtmlEntities(link.description?.trim() ?? '');

/** Who wrote it: from `content_meta`, else the handle in an X address. */
export const cardAuthor = (link: CardLink): ContentAuthor | null => {
  const author = linkContentMeta(link)?.author;
  if (author && (author.name || author.handle)) return author;
  const handle = xPostRef(link.url)?.handle;
  return handle ? { handle } : null;
};

/** The author's handle, lower case, for `from:`. */
export const authorHandle = (link: CardLink): string | null => cardAuthor(link)?.handle?.toLowerCase() ?? null;

/** The card's picture: the preview image, unless that is somebody's avatar. (isAvatarUrl remembers each URL.) */
export const cardPicture = (link: Pick<CardLink, 'preview_image_url'>): string | null =>
  link.preview_image_url && !isAvatarUrl(link.preview_image_url) ? link.preview_image_url : null;

/** The avatar to show beside the author: from `content_meta`, else an old row's avatar preview image. */
export const cardAvatar = (link: CardLink): string | null =>
  linkContentMeta(link)?.author?.avatar ?? (isAvatarUrl(link.preview_image_url) ? upgradeAvatarUrl(link.preview_image_url as string) : null);

export const POST_TITLE_MAX = 80;

/** An X post's title is its first words (the stored “Name (@handle) on X” says nothing); null when there's no text. */
export const postTitle = (link: CardLink): string | null => {
  if (!isXPost(link)) return null;
  const line = cardText(link).replace(/\s+/g, ' ').trim();
  if (!line) return null;
  if (line.length <= POST_TITLE_MAX) return line;
  const cut = line.slice(0, POST_TITLE_MAX);
  const space = cut.lastIndexOf(' ');
  return `${(space > 50 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/** The small line under the text in the open card: where the text came from. */
export const contentSourceLabel = (link: { content_meta?: unknown }): string | null => {
  switch (linkContentMeta(link)?.source) {
    case 'extension': return 'Text from the extension';
    case 'fxtwitter': return 'Text from fxtwitter';
    case 'syndication': return 'Text from X’s embed';
    case 'oembed': return 'Text from X’s embed (may be shortened)';
    case 'meta': return 'Text from the page’s description';
    case 'page': return 'Text from the page';
    default: return null;
  }
};

/** What a card is called on screen: a post's first words, else the link's title (the stored title is unchanged). */
export const linkCardTitle = (link: CardLink): string => postTitle(link) ?? getLinkTitle(link);
