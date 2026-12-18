/**
 * MAIN world, on a sync tab's page (X bookmarks, Pinterest, YouTube's liked
 * playlist). Sees the page's own list answers and hands their text to the
 * isolated-world driver (utils/syncDriver.ts), and can ask for the next page
 * the way the page itself does. It does nothing until the driver enables it,
 * which it only does in a tab the extension opened for a sync; until then it
 * keeps at most a few answers in memory, so the first page isn't missed.
 * No browser.* APIs here.
 */
import { nextPinterestUrl, PINTEREST_RESOURCE_RE } from '@/sources/sync/pinterest';
import { nextXBookmarksUrl, X_BOOKMARKS_RE } from '@/sources/sync/x';
import { YT_BROWSE_RE } from '@/sources/sync/youtube';

export const SYNC_PAGE_EVENT = 'hypergarden:sync-page';
export const SYNC_CONTROL_EVENT = 'hypergarden:sync-control';

export type SyncSite = 'x' | 'pinterest' | 'youtube';

/** MAIN → isolated. `body` is the answer's text; `status` its HTTP status. */
export interface SyncPageEvent {
  type: typeof SYNC_PAGE_EVENT;
  site: SyncSite;
  kind: 'answer' | 'initial';
  status: number;
  body: string;
}

/** isolated → MAIN. */
export type SyncControlEvent =
  | { type: typeof SYNC_CONTROL_EVENT; action: 'enable' }
  | { type: typeof SYNC_CONTROL_EVENT; action: 'next'; cursor: string };

interface Template {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

const MAX_BUFFER = 6;
const MAX_BODY = 8 * 1024 * 1024;

function siteOf(): SyncSite | null {
  const host = location.hostname;
  if (host === 'x.com' || host === 'twitter.com') return 'x';
  if (host.endsWith('pinterest.com')) return 'pinterest';
  if (host === 'www.youtube.com' || host === 'm.youtube.com') return 'youtube';
  return null;
}

/** Is this one of the list answers we read? */
function isListRequest(site: SyncSite, url: string): boolean {
  let path: string;
  try {
    path = new URL(url, location.href).pathname;
  } catch {
    return false;
  }
  if (site === 'x') return X_BOOKMARKS_RE.test(path);
  if (site === 'pinterest') return PINTEREST_RESOURCE_RE.test(path) && /(?:UserPins|BoardFeed|BoardSectionPins)Resource/.test(path);
  return YT_BROWSE_RE.test(path) && new URLSearchParams(location.search).get('list') === 'LL';
}

const headersOf = (init?: RequestInit, request?: Request | null): Record<string, string> => {
  const out: Record<string, string> = {};
  new Headers(request?.headers ?? undefined).forEach((v, k) => (out[k] = v));
  new Headers(init?.headers ?? undefined).forEach((v, k) => (out[k] = v));
  return out;
};

export function listenForSync(): void {
  const site = siteOf();
  if (!site || (window as { __hgSyncListening?: boolean }).__hgSyncListening) return;
  (window as { __hgSyncListening?: boolean }).__hgSyncListening = true;

  let enabled = false;
  let template: Template | null = null;
  const buffer: SyncPageEvent[] = [];
  const asked = new Set<string>();

  const emit = (event: SyncPageEvent) => {
    if (!enabled) {
      buffer.push(event);
      if (buffer.length > MAX_BUFFER) buffer.shift();
      return;
    }
    window.postMessage(event, location.origin);
  };
  const answer = (status: number, body: string) => {
    if (body.length <= MAX_BODY) emit({ type: SYNC_PAGE_EVENT, site, kind: 'answer', status, body });
  };

  /** The page asked for a page of the list: remember how, and which cursor. */
  const remember = (t: Template) => {
    template = t;
    const cursor = cursorOf(site, t);
    if (cursor) asked.add(cursor);
  };

  const origFetch = window.fetch;
  window.fetch = function hgFetch(this: Window, input: RequestInfo | URL, init?: RequestInit) {
    const request = input instanceof Request ? input : null;
    const url = request ? request.url : String(input);
    const promise = origFetch.call(this, input, init);
    if (isListRequest(site, url)) {
      const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase();
      remember({ url: new URL(url, location.href).toString(), method, headers: headersOf(init, request), body: typeof init?.body === 'string' ? init.body : undefined });
      promise.then((res) => res.clone().text().then((text) => answer(res.status, text))).catch(() => {});
    }
    return promise;
  };

  const proto = XMLHttpRequest.prototype;
  const origOpen = proto.open;
  const origSend = proto.send;
  const origSetHeader = proto.setRequestHeader;
  const meta = new WeakMap<XMLHttpRequest, Template>();
  proto.open = function hgOpen(this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    const full = new URL(String(url), location.href).toString();
    if (isListRequest(site, full)) meta.set(this, { url: full, method: String(method).toUpperCase(), headers: {} });
    return (origOpen as (...args: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof proto.open;
  proto.setRequestHeader = function hgHeader(this: XMLHttpRequest, name: string, value: string) {
    const m = meta.get(this);
    if (m) m.headers[name.toLowerCase()] = value;
    return origSetHeader.call(this, name, value);
  };
  proto.send = function hgSend(this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = meta.get(this);
    if (m) {
      remember({ ...m, body: typeof body === 'string' ? body : undefined });
      this.addEventListener('load', () => {
        if (this.responseType === '' || this.responseType === 'text') answer(this.status, this.responseText);
        else if (this.responseType === 'json') answer(this.status, JSON.stringify(this.response));
      }, { once: true });
    }
    return origSend.call(this, body);
  };

  /** Ask for the page after `cursor` the way the page itself did, unless it already has. */
  const next = async (cursor: string): Promise<boolean> => {
    if (asked.has(cursor)) return true;
    const t = template ?? (site === 'youtube' ? youtubeTemplate() : null);
    if (!t) return false;
    const request = nextRequest(site, t, cursor);
    if (!request) return false;
    asked.add(cursor);
    try {
      const headers = { ...request.headers };
      if (site === 'youtube' && !headers.authorization) Object.assign(headers, await youtubeAuth());
      const res = await origFetch(request.url, { method: request.method, headers, body: request.body, credentials: 'include' });
      answer(res.status, await res.text());
    } catch {
      asked.delete(cursor);
      return false;
    }
    return true;
  };

  window.addEventListener('message', (event: MessageEvent<SyncControlEvent>) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (data?.type !== SYNC_CONTROL_EVENT) return;
    if (data.action === 'enable' && !enabled) {
      enabled = true;
      const initial = initialData(site);
      if (initial) window.postMessage({ type: SYNC_PAGE_EVENT, site, kind: 'initial', status: 200, body: initial } satisfies SyncPageEvent, location.origin);
      for (const held of buffer.splice(0)) window.postMessage(held, location.origin);
    }
    if (data.action === 'next' && enabled && typeof data.cursor === 'string' && data.cursor.length < 4096) {
      void next(data.cursor).then((ok) => {
        // The page will ask for it itself when it scrolls.
        if (!ok) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
      });
    }
  });
}

function cursorOf(site: SyncSite, t: Template): string | null {
  try {
    if (site === 'x') return (JSON.parse(new URL(t.url).searchParams.get('variables') ?? '{}') as { cursor?: string }).cursor ?? null;
    if (site === 'pinterest') return (JSON.parse(new URL(t.url).searchParams.get('data') ?? '{}') as { options?: { bookmarks?: string[] } }).options?.bookmarks?.[0] ?? null;
    return t.body ? ((JSON.parse(t.body) as { continuation?: string }).continuation ?? null) : null;
  } catch {
    return null;
  }
}

function nextRequest(site: SyncSite, t: Template, cursor: string): Template | null {
  if (site === 'x') {
    const url = nextXBookmarksUrl(t.url, cursor);
    return url ? { ...t, url, body: undefined } : null;
  }
  if (site === 'pinterest') {
    const url = nextPinterestUrl(t.url, cursor);
    return url ? { ...t, url, body: undefined } : null;
  }
  try {
    const body = JSON.parse(t.body ?? '{}') as Record<string, unknown>;
    delete body.browseId;
    return { ...t, method: 'POST', body: JSON.stringify({ ...body, continuation: cursor }) };
  } catch {
    return null;
  }
}

/** The first page the server put in the HTML, where a platform does that. */
function initialData(site: SyncSite): string | null {
  try {
    if (site === 'youtube') {
      const data = (window as { ytInitialData?: unknown }).ytInitialData;
      return data && new URLSearchParams(location.search).get('list') === 'LL' ? JSON.stringify(data) : null;
    }
    if (site === 'pinterest') {
      const script = document.querySelector('script#__PWS_INITIAL_PROPS__, script#__PWS_DATA__');
      return script?.textContent && script.textContent.length < MAX_BODY ? script.textContent : null;
    }
  } catch {
    // nothing to read
  }
  return null;
}

/** YouTube's own continuation request, when the page hasn't made one yet. */
function youtubeTemplate(): Template | null {
  const cfg = (window as { ytcfg?: { get?: (key: string) => unknown } }).ytcfg;
  const context = cfg?.get?.('INNERTUBE_CONTEXT');
  if (!context) return null;
  const client = cfg?.get?.('INNERTUBE_CONTEXT_CLIENT_NAME');
  const version = cfg?.get?.('INNERTUBE_CLIENT_VERSION');
  return {
    url: `${location.origin}/youtubei/v1/browse?prettyPrint=false`,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(client != null ? { 'x-youtube-client-name': String(client) } : {}),
      ...(version != null ? { 'x-youtube-client-version': String(version) } : {}),
    },
    body: JSON.stringify({ context }),
  };
}

/** The signed-in header YouTube's own requests carry (SAPISIDHASH of the SAPISID cookie). */
async function youtubeAuth(): Promise<Record<string, string>> {
  const sapisid = document.cookie.match(/(?:^|;\s*)(?:__Secure-3PAPISID|SAPISID)=([^;]+)/)?.[1];
  if (!sapisid) return {};
  const time = Math.floor(Date.now() / 1000);
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${time} ${sapisid} ${location.origin}`));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { authorization: `SAPISIDHASH ${time}_${hex}`, 'x-origin': location.origin, 'x-goog-authuser': '0' };
}
