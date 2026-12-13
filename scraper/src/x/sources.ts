/**
 * Where an X post's text can come from. Each source is one small object
 * behind one interface; the chain (chain.ts) tries them in the order the
 * `X_CHAIN` var gives and stops at the first that answers.
 *
 * To add the official X API later: write one more `XSource` here (it would
 * read its bearer token from a Worker secret and ask
 * `GET https://api.x.com/2/tweets/:id`), register it in `SOURCES` as `xapi`,
 * and put `xapi` first in `X_CHAIN`. Nothing else changes. It is not built.
 *
 * Rules every source keeps: one request, no retry; only its own fixed host;
 * no cookies or credentials; anything unexpected is `null`, never a throw;
 * and no engagement numbers (likes, reposts, views) are ever read.
 */
import { decodeEntities } from '../entities';
import { metaGetter, readPage } from '../page';
import { cap, httpsUrl, isAvatarUrl, isRecord, str, tidyPost, upgradeAvatarUrl } from '../text';
import { MEDIA_MAX, POST_EXCERPT_MAX, QUOTED_TEXT_MAX } from '../types';
import type { ContentAuthor, ContentMedia, ContentQuoted, ContentSource, Env } from '../types';
import { canonicalPostUrl, normalizeHandle, syndicationToken } from './ref';
import type { XRef } from './ref';

export interface XPost {
  text: string;
  author?: ContentAuthor;
  media?: ContentMedia[];
  quoted?: ContentQuoted;
  thread?: boolean;
  lang?: string;
  truncated?: boolean;
  created_at?: string;
  /** Only the meta source knows the page's own icon. */
  logo?: string;
}

export interface XContext {
  ref: XRef;
  env: Env;
  /**
   * One GET with the step's timeout. Redirects are not followed unless they
   * stay on `hosts`. Resolves null on any failure or a non-2xx answer.
   */
  get(url: string, hosts: readonly string[], headers?: Record<string, string>): Promise<Response | null>;
}

export interface XSource {
  name: ContentSource;
  resolve(ctx: XContext): Promise<XPost | null>;
}

export const JSON_HEADERS: Record<string, string> = {
  'User-Agent': 'memex-scraper/1.0 (+https://github.com/ryanpatk/memex; link preview for one saved post)',
  Accept: 'application/json',
};

const PAGE_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

const readJson = async (response: Response | null): Promise<Record<string, unknown> | null> => {
  if (!response) return null;
  try {
    const parsed: unknown = await response.json();
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const isoDate = (raw: unknown): string | undefined => {
  const ms = typeof raw === 'number' ? raw * 1000 : typeof raw === 'string' ? Date.parse(raw) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};

const author = (name: unknown, handle: unknown, avatar: unknown): ContentAuthor | undefined => {
  const out: ContentAuthor = {};
  const cleanName = str(name, 100);
  const cleanHandle = normalizeHandle(handle);
  const avatarUrl = httpsUrl(avatar);
  if (cleanName) out.name = cleanName;
  if (cleanHandle) out.handle = cleanHandle;
  if (avatarUrl && isAvatarUrl(avatarUrl)) out.avatar = upgradeAvatarUrl(avatarUrl);
  return Object.keys(out).length ? out : undefined;
};

/** A picture of the post's own: never an avatar. */
const picture = (raw: unknown): string | undefined => {
  const url = httpsUrl(raw);
  return url && !isAvatarUrl(url) ? url : undefined;
};

const pushMedia = (list: ContentMedia[], type: 'photo' | 'video', raw: unknown): void => {
  const url = picture(raw);
  if (url && list.length < MEDIA_MAX && !list.some((one) => one.url === url)) list.push(type === 'video' ? { type, url, thumb: url } : { type, url });
};

const decodeStr = (raw: unknown, max: number): string | undefined =>
  typeof raw === 'string' ? str(decodeEntities(raw), max) : undefined;

const postText = (raw: string): string => cap(tidyPost(raw), POST_EXCERPT_MAX);
const quotedText = (raw: string): string => cap(tidyPost(raw), QUOTED_TEXT_MAX);

/* ---------- fxtwitter (FxEmbed's status API, docs.fxembed.com/api) ---------- */

export const DEFAULT_FXTWITTER_BASE = 'https://api.fxtwitter.com';

/** The var must be a plain https origin; anything else falls back to the default. */
export const fxtwitterBase = (env: Env): URL => {
  try {
    const url = new URL((env.FXTWITTER_BASE ?? '').trim() || DEFAULT_FXTWITTER_BASE);
    if (url.protocol === 'https:' && !url.username && !url.password) return new URL(url.origin);
  } catch {
    /* fall through */
  }
  return new URL(DEFAULT_FXTWITTER_BASE);
};

const fxMedia = (raw: unknown): ContentMedia[] | undefined => {
  if (!isRecord(raw)) return undefined;
  const list: ContentMedia[] = [];
  const all = Array.isArray(raw.all) ? raw.all : [...(Array.isArray(raw.photos) ? raw.photos : []), ...(Array.isArray(raw.videos) ? raw.videos : [])];
  for (const one of all) {
    if (!isRecord(one)) continue;
    if (one.type === 'photo') pushMedia(list, 'photo', one.url);
    else if (one.type === 'video' || one.type === 'gif') pushMedia(list, 'video', one.thumbnail_url);
  }
  return list.length ? list : undefined;
};

export const fxtwitter: XSource = {
  name: 'fxtwitter',
  async resolve({ ref, env, get }) {
    const base = fxtwitterBase(env);
    const body = await readJson(await get(`${base.origin}/${ref.handle ?? 'i'}/status/${ref.id}`, [base.hostname], JSON_HEADERS));
    const tweet = body && isRecord(body.tweet) ? body.tweet : null;
    if (!tweet || typeof tweet.text !== 'string') return null;
    const text = postText(decodeEntities(tweet.text));
    const who = isRecord(tweet.author) ? tweet.author : {};
    const media = fxMedia(tweet.media);
    if (!text && !media) return null;
    const post: XPost = { text };
    const by = author(decodeStr(who.name, 100), who.screen_name, who.avatar_url);
    if (by) post.author = by;
    if (media) post.media = media;
    const quote = isRecord(tweet.quote) ? tweet.quote : null;
    const decodedQuote = quote && typeof quote.text === 'string' ? quotedText(decodeEntities(quote.text)) : '';
    if (quote && decodedQuote) {
      const quoteBy = isRecord(quote.author) ? quote.author : {};
      const quoteHandle = normalizeHandle(quoteBy.screen_name);
      const quoteName = decodeStr(quoteBy.name, 100);
      const quoteUrl = httpsUrl(quote.url);
      post.quoted = {
        text: decodedQuote,
        ...(quoteName ? { author_name: quoteName } : {}),
        ...(quoteHandle ? { author_handle: quoteHandle } : {}),
        ...(quoteUrl ? { url: quoteUrl } : {}),
      };
    }
    const replyingTo = normalizeHandle(tweet.replying_to);
    if (replyingTo && by?.handle && replyingTo.toLowerCase() === by.handle.toLowerCase()) post.thread = true;
    const lang = str(tweet.lang, 12);
    if (lang) post.lang = lang;
    const created = isoDate(tweet.created_timestamp) ?? isoDate(tweet.created_at);
    if (created) post.created_at = created;
    return post;
  },
};

/* ---------- X's own embed data (what react-tweet reads) ---------- */

interface Span {
  from: number;
  to: number;
  with: string;
}

/**
 * The text as a reader sees it: the post's own media link removed, other
 * short links written out in full, a reply's leading @mentions dropped.
 * X's indices count code points of the escaped text, so entities are decoded
 * last.
 */
export const syndicationText = (tweet: Record<string, unknown>): string => {
  if (typeof tweet.text !== 'string') return '';
  const points = Array.from(tweet.text);
  const spans: Span[] = [];
  const entities = isRecord(tweet.entities) ? tweet.entities : {};
  const indices = (one: unknown): [number, number] | null => {
    if (!isRecord(one) || !Array.isArray(one.indices)) return null;
    const [from, to] = one.indices as unknown[];
    return typeof from === 'number' && typeof to === 'number' && from >= 0 && to > from && to <= points.length ? [from, to] : null;
  };
  for (const one of Array.isArray(entities.media) ? entities.media : []) {
    const at = indices(one);
    if (at) spans.push({ from: at[0], to: at[1], with: '' });
  }
  for (const one of Array.isArray(entities.urls) ? entities.urls : []) {
    const at = indices(one);
    const expanded = isRecord(one) ? httpsUrl(one.expanded_url) : undefined;
    if (at && expanded) spans.push({ from: at[0], to: at[1], with: expanded });
  }
  const range = Array.isArray(tweet.display_text_range) ? (tweet.display_text_range as unknown[]) : [];
  if (typeof range[0] === 'number' && range[0] > 0 && range[0] < points.length) spans.push({ from: 0, to: range[0], with: '' });
  spans.sort((a, b) => b.from - a.from);
  let floor = points.length;
  for (const span of spans) {
    if (span.to > floor) continue; // overlapping: keep the later one
    points.splice(span.from, span.to - span.from, span.with);
    floor = span.from;
  }
  return decodeEntities(points.join(''));
};

const syndicationMedia = (tweet: Record<string, unknown>): ContentMedia[] | undefined => {
  const list: ContentMedia[] = [];
  for (const one of Array.isArray(tweet.mediaDetails) ? tweet.mediaDetails : []) {
    if (!isRecord(one)) continue;
    pushMedia(list, one.type === 'photo' ? 'photo' : 'video', one.media_url_https);
  }
  for (const one of Array.isArray(tweet.photos) ? tweet.photos : []) if (isRecord(one)) pushMedia(list, 'photo', one.url);
  if (isRecord(tweet.video)) pushMedia(list, 'video', tweet.video.poster);
  return list.length ? list : undefined;
};

export const syndication: XSource = {
  name: 'syndication',
  async resolve({ ref, get }) {
    const tweet = await readJson(
      await get(`https://cdn.syndication.twimg.com/tweet-result?id=${ref.id}&token=${syndicationToken(ref.id)}`, ['cdn.syndication.twimg.com'], JSON_HEADERS),
    );
    if (!tweet || tweet.__typename === 'TweetTombstone' || typeof tweet.text !== 'string') return null;
    const text = postText(syndicationText(tweet));
    const media = syndicationMedia(tweet);
    if (!text && !media) return null;
    const post: XPost = { text };
    const user = isRecord(tweet.user) ? tweet.user : {};
    const by = author(decodeStr(user.name, 100), user.screen_name, user.profile_image_url_https);
    if (by) post.author = by;
    if (media) post.media = media;
    const quote = isRecord(tweet.quoted_tweet) ? tweet.quoted_tweet : null;
    if (quote) {
      const body = quotedText(syndicationText(quote));
      const quoteUser = isRecord(quote.user) ? quote.user : {};
      const quoteHandle = normalizeHandle(quoteUser.screen_name);
      const quoteName = decodeStr(quoteUser.name, 100);
      const quoteId = typeof quote.id_str === 'string' && /^\d{1,20}$/.test(quote.id_str) ? quote.id_str : undefined;
      if (body) {
        post.quoted = {
          text: body,
          ...(quoteName ? { author_name: quoteName } : {}),
          ...(quoteHandle ? { author_handle: quoteHandle } : {}),
          ...(quoteId ? { url: `https://x.com/${quoteHandle ?? 'i'}/status/${quoteId}` } : {}),
        };
      }
    }
    const replyTo = normalizeHandle(tweet.in_reply_to_screen_name);
    if (replyTo && by?.handle && replyTo.toLowerCase() === by.handle.toLowerCase()) post.thread = true;
    // A long post comes back cut to its first 280 or so characters.
    if (isRecord(tweet.note_tweet)) post.truncated = true;
    const lang = str(tweet.lang, 12);
    if (lang) post.lang = lang;
    const created = isoDate(tweet.created_at);
    if (created) post.created_at = created;
    return post;
  },
};

/* ---------- the official oEmbed (publish.twitter.com) ---------- */

export interface EmbedRead {
  text: string;
  /** The text after the paragraph: “— Name (@handle) May 5, 2014”. */
  tail: string;
  lang?: string;
}

/**
 * Reads the embed's <blockquote> with HTMLRewriter: the first paragraph's
 * text, <br> as line breaks, link text kept, the post's own picture link
 * (pic.twitter.com/…) dropped.
 */
export async function readEmbedHtml(html: string): Promise<EmbedRead> {
  let paragraphs = 0;
  let inFirst = false;
  let inPicLink = false;
  let linkText = '';
  let text = '';
  let tail = '';
  let lang: string | undefined;
  const rewriter = new HTMLRewriter()
    .on('blockquote', {
      text(chunk) {
        if (paragraphs > 0 && !inFirst) tail += chunk.text;
      },
    })
    .on('blockquote > p', {
      element(el) {
        paragraphs += 1;
        if (paragraphs !== 1) return;
        inFirst = true;
        lang = el.getAttribute('lang') ?? undefined;
        el.onEndTag(() => {
          inFirst = false;
        });
      },
      text(chunk) {
        if (inFirst && !inPicLink) text += chunk.text;
        else if (inFirst) linkText += chunk.text;
      },
    })
    .on('blockquote > p br', {
      element() {
        if (inFirst) text += '\n';
      },
    })
    .on('blockquote > p a', {
      element(el) {
        if (!inFirst) return;
        // Buffer the link's text: a link to the post's own picture is left out.
        inPicLink = true;
        linkText = '';
        el.onEndTag(() => {
          inPicLink = false;
          if (!/^\s*pic\.(twitter|x)\.com\//i.test(linkText)) text += linkText;
          linkText = '';
        });
      },
    });
  await rewriter.transform(new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).arrayBuffer();
  return { text: decodeEntities(text), tail: decodeEntities(tail), lang: lang && lang !== 'und' ? lang : undefined };
}

export const OEMBED_HOSTS = ['publish.twitter.com', 'publish.x.com'] as const;

export const oembed: XSource = {
  name: 'oembed',
  async resolve({ ref, get }) {
    const url = `https://publish.twitter.com/oembed?url=${encodeURIComponent(canonicalPostUrl(ref))}&omit_script=1&dnt=true`;
    const body = await readJson(await get(url, OEMBED_HOSTS, JSON_HEADERS));
    if (!body || typeof body.html !== 'string' || body.html.length > 100_000) return null;
    const read = await readEmbedHtml(body.html);
    const text = postText(read.text);
    if (!text) return null;
    const tailHandle = /\(@([A-Za-z0-9_]{1,15})\)/.exec(read.tail)?.[1];
    const tailName = /^\s*[—–-]\s*(.+?)\s*\(@[A-Za-z0-9_]{1,15}\)/.exec(read.tail)?.[1];
    let urlHandle: string | undefined;
    try {
      urlHandle = typeof body.author_url === 'string' ? new URL(body.author_url).pathname.split('/').filter(Boolean)[0] : undefined;
    } catch {
      /* not an address */
    }
    // The embed shortens long posts and says nothing about it.
    const post: XPost = { text, truncated: true };
    const by = author(decodeStr(body.author_name, 100) ?? tailName, tailHandle ?? urlHandle ?? ref.handle, undefined);
    if (by) post.author = by;
    if (read.lang) post.lang = str(read.lang, 12);
    return post;
  },
};

/* ---------- the page's own meta tags (what the scraper always did) ---------- */

export const X_PAGE_HOSTS = ['x.com', 'twitter.com', 'www.x.com', 'www.twitter.com', 'mobile.twitter.com', 'mobile.x.com'] as const;

export const meta: XSource = {
  name: 'meta',
  async resolve({ ref, get }) {
    const response = await get(canonicalPostUrl(ref), X_PAGE_HOSTS, PAGE_HEADERS);
    if (!response || !(response.headers.get('Content-Type') ?? '').includes('html')) return null;
    const page = await readPage(response, { textCap: 0 });
    const get_ = metaGetter(page.meta);
    const description = get_('og:description', 'twitter:description', 'description');
    if (!description) return null;
    // X wraps the post in curly quotes: “text”
    const text = postText(decodeEntities(description).replace(/^\s*[“"]([\s\S]*)[”"]\s*$/, '$1'));
    if (!text) return null;
    const post: XPost = { text };
    const title = decodeEntities(get_('og:title', 'twitter:title') ?? page.titleText);
    const named = /^\s*(.*?)\s*\(@([A-Za-z0-9_]{1,15})\)/.exec(title);
    const image = httpsUrl(decodeEntities(get_('og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src') ?? ''));
    // X's og:image for a post with no picture is the author's avatar: it is the author's, never the post's.
    const by = author(named?.[1] ?? str(title.replace(/\s+on (X|Twitter)\s*:?[\s\S]*$/i, ''), 100), named?.[2] ?? ref.handle, image && isAvatarUrl(image) ? image : undefined);
    if (by) post.author = by;
    if (image && !isAvatarUrl(image)) post.media = [{ type: 'photo', url: image }];
    return post;
  },
};

export const SOURCES: Record<string, XSource> = { fxtwitter, syndication, oembed, meta };
