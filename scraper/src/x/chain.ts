/**
 * The X chain: ask each source in turn for a post's text and stop at the
 * first that answers. 3 s a step, 8 s for the whole chain, one attempt each,
 * and nothing here throws.
 */
import { decodeEntities } from '../entities';
import { cap, str, tidyPost } from '../text';
import { POST_EXCERPT_MAX } from '../types';
import type { ContentSource, Env, Known, ScrapedData } from '../types';
import { canonicalPostUrl, normalizeHandle } from './ref';
import type { XRef } from './ref';
import { SOURCES } from './sources';
import type { XContext, XPost, XSource } from './sources';

export const DEFAULT_X_CHAIN = 'fxtwitter,syndication,oembed,meta';
export const STEP_TIMEOUT_MS = 3000;
export const CHAIN_BUDGET_MS = 8000;
const MAX_HOPS = 2;

/** The sources `X_CHAIN` names, in its order. Unknown names are ignored; `off`, `none` or an empty value is no source. */
export function chainFrom(env: Env, sources: Record<string, XSource> = SOURCES): XSource[] {
  const raw = env.X_CHAIN === undefined ? DEFAULT_X_CHAIN : env.X_CHAIN;
  const seen = new Set<string>();
  const chain: XSource[] = [];
  for (const name of raw.split(',').map((part) => part.trim().toLowerCase())) {
    if (!name || name === 'off' || name === 'none' || seen.has(name)) continue;
    seen.add(name);
    if (Object.prototype.hasOwnProperty.call(sources, name)) chain.push(sources[name]);
  }
  return chain;
}

export interface ChainOptions {
  fetch?: typeof fetch;
  now?: () => number;
  stepTimeoutMs?: number;
  budgetMs?: number;
  sources?: Record<string, XSource>;
}

/** One guarded GET: https only, a fixed set of hosts, redirects only among them, a timeout, never a throw. */
export const guardedGet = (fetcher: typeof fetch, timeoutMs: () => number): XContext['get'] =>
  async (url, hosts, headers) => {
    try {
      let next = new URL(url);
      for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
        if (next.protocol !== 'https:' || !hosts.includes(next.hostname.toLowerCase())) return null;
        // A Worker's fetch has no cookie jar and sends no credentials; none are set here either.
        const ms = timeoutMs();
        if (ms <= 0) return null;
        const response = await fetcher(next.href, { method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(ms) });
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('Location');
          void response.body?.cancel().catch(() => undefined);
          if (!location) return null;
          next = new URL(location, next);
          continue;
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          return null;
        }
        return response;
      }
      return null;
    } catch {
      return null;
    }
  };

export interface ChainResult {
  post: XPost;
  source: ContentSource;
}

/** The first source that answers, or null. */
export async function runChain(ref: XRef, env: Env, options: ChainOptions = {}): Promise<ChainResult | null> {
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? CHAIN_BUDGET_MS);
  const step = options.stepTimeoutMs ?? STEP_TIMEOUT_MS;
  const fetcher = options.fetch ?? fetch;
  for (const source of chainFrom(env, options.sources)) {
    const left = deadline - now();
    if (left <= 0) break;
    const stepEnds = now() + Math.min(step, left);
    const ctx: XContext = { ref, env, get: guardedGet(fetcher, () => stepEnds - now()) };
    try {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const post = await Promise.race([
        source.resolve(ctx),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), Math.max(0, stepEnds - now()));
        }),
      ]).finally(() => { if (timer !== null) clearTimeout(timer); });
      if (post && (post.text || post.media?.length)) return { post, source: source.name };
    } catch {
      /* this source failed: the next one is asked */
    }
  }
  return null;
}

const postTitle = (name: string | undefined, handle: string | undefined): string =>
  name && handle ? `${name} (@${handle}) on X` : handle ? `@${handle} on X` : name ? `${name} on X` : 'Post on X';

const X_ICON = 'https://www.google.com/s2/favicons?domain=x.com&sz=64';

/**
 * A saved X post, as the scraper answers it. With `known.text` (the extension
 * read it off the page) that is the text; the chain still runs once, best
 * effort, for the author, pictures and quoted post, and its text is used
 * instead only when it is longer and starts with the known text (the page
 * showed a shortened post). Null when nothing is known and no source answers.
 */
export async function scrapeXPost(target: URL, ref: XRef, env: Env, known: Known | undefined, options: ChainOptions = {}): Promise<ScrapedData | null> {
  const knownText = typeof known?.text === 'string' ? cap(tidyPost(decodeEntities(known.text)), POST_EXCERPT_MAX) : '';
  const found = await runChain(ref, env, options);
  if (!found && !knownText) return null;

  const post = found?.post;
  let text = knownText || post?.text || '';
  let source: ContentSource = knownText ? 'extension' : (found as ChainResult).source;
  let truncated = knownText ? false : Boolean(post?.truncated);
  if (knownText && post?.text && post.text.length > knownText.length && post.text.startsWith(knownText)) {
    text = post.text;
    source = (found as ChainResult).source;
    truncated = Boolean(post.truncated);
  }

  const knownName = typeof known?.author_name === 'string' ? str(decodeEntities(known.author_name), 100) : undefined;
  const name = post?.author?.name ?? knownName;
  const handle = post?.author?.handle ?? normalizeHandle(known?.author_handle) ?? ref.handle ?? undefined;
  const author = name || handle || post?.author?.avatar ? { ...(name ? { name } : {}), ...(handle ? { handle } : {}), ...(post?.author?.avatar ? { avatar: post.author.avatar } : {}) } : undefined;

  const data: ScrapedData = {
    title: postTitle(name, handle),
    description: text || undefined,
    image: post?.media?.[0]?.url,
    logo: post?.logo ?? X_ICON,
    url: handle ? canonicalPostUrl(ref, handle) : target.href,
    scrapedAt: new Date().toISOString(),
    excerpt: text,
    kind: 'x-post',
    source,
  };
  if (author) data.author = author;
  if (post?.media?.length) data.media = post.media;
  if (post?.quoted) data.quoted = post.quoted;
  if (post?.thread) data.thread = true;
  if (post?.lang) data.lang = post.lang;
  if (truncated) data.truncated = true;
  if (post?.created_at) data.created_at = post.created_at;
  return data;
}
