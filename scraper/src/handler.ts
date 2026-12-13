/** The request handler and the two scrape paths. index.ts is only the Worker's entry. */
import { decodeEntities } from './entities';
import { metaGetter, pageExcerpt, pickIcon, readPage, resolveUrl } from './page';
import type { ReadOptions } from './page';
import { isAvatarUrl, oneLine } from './text';
import type { Env, Known, ScrapedData } from './types';
import { scrapeXPost } from './x/chain';
import type { ChainOptions } from './x/chain';
import { xPostRef } from './x/ref';

const FETCH_TIMEOUT_MS = 8000;

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

const PRIVATE_HOST_PATTERN =
  /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|\[f[cd])/i;

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowed.includes('*')) {
    headers['Access-Control-Allow-Origin'] = '*';
  } else if (allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function json(body: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors },
  });
}

export function normalizeTargetUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withProtocol);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (PRIVATE_HOST_PATTERN.test(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

const YOUTUBE_HOST = /(^|\.)youtube\.com$|(^|\.)youtu\.be$/i;

export interface ScrapeOptions extends ChainOptions {
  /** For the measurements: how much readable text to collect. */
  read?: ReadOptions;
}

/**
 * oEmbed fallback for YouTube: their watch pages intermittently 429 requests
 * from Workers egress IPs, but the public oEmbed endpoint is built for
 * server-to-server use and stays reliable.
 */
async function scrapeYouTubeOEmbed(target: URL, fetcher: typeof fetch): Promise<ScrapedData | null> {
  const res = await fetcher(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(target.href)}&format=json`,
    { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  if (!res.ok) return null;

  const data = (await res.json()) as {
    title?: string;
    author_name?: string;
    thumbnail_url?: string;
  };
  if (!data.title) return null;

  const title = decodeEntities(data.title);
  const authorName = data.author_name ? decodeEntities(data.author_name) : undefined;

  return {
    title,
    description: authorName ? `YouTube · ${authorName}` : undefined,
    image: data.thumbnail_url,
    logo: 'https://www.google.com/s2/favicons?domain=youtube.com&sz=64',
    url: target.href,
    scrapedAt: new Date().toISOString(),
    excerpt: '',
    kind: 'page',
  };
}

async function fetchPage(target: URL, fetcher: typeof fetch): Promise<Response> {
  const attempt = () =>
    fetcher(target.href, {
      headers: BROWSER_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

  let response = await attempt();
  // Shared egress IPs get intermittently rate-limited; one retry usually
  // leaves through a different IP and succeeds.
  if (response.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    response = await attempt();
  }
  return response;
}

/** An ordinary page's answer from its (already fetched) response. Exported for the measurements. */
export async function scrapePageResponse(response: Response, targetHref: string, options: ScrapeOptions = {}): Promise<ScrapedData & { title?: string }> {
  const finalUrl = response.url || targetHref;
  const page = await readPage(response, options.read);
  const get = metaGetter(page.meta);

  const title = get('og:title', 'twitter:title') || page.titleText.trim() || undefined;
  const description = get('og:description', 'twitter:description', 'description');
  const rawImage = get('og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src');
  const picked = resolveUrl(rawImage ? decodeEntities(rawImage) : undefined, finalUrl);
  // An X avatar is a person's picture, never the page's.
  const image = picked && !isAvatarUrl(picked) ? picked : undefined;
  const hostname = new URL(finalUrl).hostname;
  const logo =
    pickIcon(page.icons, finalUrl) ??
    `https://www.google.com/s2/favicons?domain=${hostname}&sz=64`;

  // What the page says: its readable text, else what it says about itself.
  const fallback = page.jsonLdDescription || (description ? oneLine(decodeEntities(description)) : '');
  const excerpt = pageExcerpt(page.text || fallback);

  const data: ScrapedData = {
    title: title ? decodeEntities(title) : undefined,
    description: description ? decodeEntities(description) : undefined,
    image,
    logo,
    url: finalUrl,
    scrapedAt: new Date().toISOString(),
    excerpt,
    kind: 'page',
  };
  if (excerpt) data.source = page.text ? 'page' : 'meta';
  return data;
}

async function scrapePage(target: URL, options: ScrapeOptions): Promise<ScrapedData> {
  const fetcher = options.fetch ?? fetch;
  const response = await fetchPage(target, fetcher);

  // Strict 200 only: anti-bot interstitials (e.g. Dribbble) answer 202 with an
  // empty shell page — treat anything else as a failed scrape, not thin data.
  if (response.status !== 200) {
    if (YOUTUBE_HOST.test(target.hostname)) {
      const fallback = await scrapeYouTubeOEmbed(target, fetcher);
      if (fallback) return fallback;
    }
    throw new Error(`Upstream responded ${response.status}`);
  }

  const contentType = response.headers.get('Content-Type') || '';
  if (!contentType.includes('html')) {
    throw new Error(`Not an HTML page (${contentType || 'unknown content type'})`);
  }

  const data = await scrapePageResponse(response, target.href, options);

  // YouTube sometimes answers datacenter IPs with a 200 consent-wall shell
  // (title "- YouTube", generic description) instead of the video page.
  // Validate content, not just status, and recover via oEmbed.
  if (YOUTUBE_HOST.test(target.hostname) && (!data.title || data.title === '- YouTube' || data.title === 'YouTube')) {
    const fallback = await scrapeYouTubeOEmbed(target, fetcher);
    if (fallback) return fallback;
  }
  return data;
}

/** One link in, what it is and says out. Throws when nothing could be read. */
export async function scrape(target: URL, env: Env, known?: Known, options: ScrapeOptions = {}): Promise<ScrapedData> {
  const ref = xPostRef(target);
  if (ref) {
    // An X post never goes down the ordinary page path: the chain's `meta`
    // source is that path, with its own switch.
    const data = await scrapeXPost(target, ref, env, known, options);
    if (!data) throw new Error('No source answered for this post');
    return data;
  }
  return scrapePage(target, options);
}

const text = (raw: unknown, max: number): string | undefined => (typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, max) : undefined);

/** `known` from a POST body: three optional strings, anything else dropped. */
export function parseKnown(raw: unknown): Known | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const from = raw as Record<string, unknown>;
  const known: Known = {};
  const knownText = text(from.text, 8000);
  const name = text(from.author_name, 100);
  const handle = text(from.author_handle, 32);
  if (knownText) known.text = knownText;
  if (name) known.author_name = name;
  if (handle) known.author_handle = handle;
  return Object.keys(known).length ? known : undefined;
}

export async function handle(request: Request, env: Env, options: ScrapeOptions = {}): Promise<Response> {
  const cors = corsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const requestUrl = new URL(request.url);
  if (requestUrl.pathname !== '/api/scrape') {
    return json({ success: false, error: 'Not found' }, 404, cors);
  }

  let rawTarget = requestUrl.searchParams.get('url') ?? '';
  let known: Known | undefined;
  if (request.method === 'POST') {
    try {
      const body = (await request.json()) as { url?: unknown; known?: unknown };
      if (!rawTarget && typeof body.url === 'string') rawTarget = body.url;
      known = parseKnown(body.known);
    } catch {
      // fall through to validation error
    }
  }

  const target = normalizeTargetUrl(rawTarget);
  if (!target) {
    return json({ success: false, error: 'Invalid or missing url' }, 400, cors);
  }

  try {
    const data = await scrape(target, env, known, options);
    return new Response(JSON.stringify({ success: true, data }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        // A GET answer may sit in the caller's own cache for a day, as before. A POST carries what the caller knows and is never cached.
        'Cache-Control': request.method === 'POST' ? 'no-store' : 'public, max-age=86400',
        ...cors,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Scrape failed';
    return json({ success: false, error: message }, 502, cors);
  }
}
