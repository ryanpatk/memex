/**
 * MAIN world, on a sync tab's page (X bookmarks, Pinterest, YouTube's liked
 * playlist). Sees the page's own list answers and hands their text to the
 * isolated-world driver (utils/syncDriver.ts), and can ask for the next page
 * the way the page itself does. It does nothing until the driver enables it,
 * which it only does in a tab the extension opened for a sync; until then it
 * keeps at most a few answers in memory, so the first page isn't missed.
 * No browser.* APIs here.
 */
import { nextPinterestUrl, parsePinterestResponse, PINTEREST_RESOURCE_RE, pinterestUserPinsUrl, isPinterestUsername } from '@/sources/sync/pinterest';
import { isXBookmarksOp, isXBookmarksRequest, isXSniffableOp, parseXBookmarks, withXCursor, X_NOISE_OPS, X_DIRECT_COUNT, X_FALLBACK_COUNT, xBookmarksDirectUrl, xGraphqlOperation, xRequestCursor } from '@/sources/sync/x';
import { parseYouTubeLikes, YT_BROWSE_RE } from '@/sources/sync/youtube';

export const SYNC_PAGE_EVENT = 'hypergarden:sync-page';
export const SYNC_CONTROL_EVENT = 'hypergarden:sync-control';

export type SyncSite = 'x' | 'pinterest' | 'youtube';

/**
 * MAIN → isolated. `body` is the answer's text; `status` its HTTP status.
 * Kind `ops` carries no page: its body is a JSON array of the X GraphQL
 * requests the page has made (GraphQL operation names from the path or a
 * POST body, other `/i/api/` paths as `api:/…` with ids stripped; at most 12), so a run
 * that sees no Bookmarks answer can say what it did see. Kind `diag` is a
 * short note (an HTTP status the walker's own request got), shown if the run
 * then stalls. Kind `expired`: a resumed backfill's saved cursor was refused
 * on its first page.
 */
export interface SyncPageEvent {
  type: typeof SYNC_PAGE_EVENT;
  site: SyncSite;
  kind: 'answer' | 'initial' | 'ops' | 'diag' | 'expired';
  status: number;
  body: string;
}

/** isolated → MAIN. */
export type SyncControlEvent =
  | { type: typeof SYNC_CONTROL_EVENT; action: 'enable'; username?: string; resumeCursor?: string }
  | { type: typeof SYNC_CONTROL_EVENT; action: 'next'; cursor: string };

interface Template {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

const MAX_BUFFER = 6;
const MAX_BODY = 8 * 1024 * 1024;
const MAX_OPS = 12;
const SITE_NAME: Record<SyncSite, string> = { x: 'X', pinterest: 'Pinterest', youtube: 'YouTube browse' };
/** How long X gets to ask for your bookmarks itself before we ask directly, and the one retry while its sign-in header is still unseen. */
const X_DIRECT_MS = 2500;
/** A resumed backfill asks for its page sooner: the page's own first page is of no use to it. */
const RESUME_DIRECT_MS = 1500;
const X_DIRECT_RETRY_MS = 5000;
/** How long Pinterest gets to ask for your pins itself before we ask directly. */
const PINTEREST_DIRECT_MS = 2000;
const X_OP_RE = /\/graphql\/[^/]+\/([A-Za-z0-9_]{1,80})(?:\?|$)/;

/**
 * X: what a request was, for diagnostics, with nothing personal in it: the
 * GraphQL operation (path or POST body), or an `/i/api/` path with any
 * segment holding 4+ digits (ids) replaced by `:id`.
 */
export function xRequestLabel(path: string, body?: unknown): string | null {
  const fromPath = X_OP_RE.exec(path)?.[1];
  if (fromPath) return fromPath;
  if (/\/graphql\/?$/.test(path)) return xGraphqlOperation(body);
  if (!path.startsWith('/i/api/')) return null;
  const rest = path
    .slice('/i/api'.length)
    .split('/')
    .map((segment) => (/\d{4,}/.test(segment) ? ':id' : segment.replace(/[^A-Za-z0-9_.:-]/g, '')))
    .join('/');
  return `api:${rest}`.slice(0, 48);
}

function siteOf(): SyncSite | null {
  const host = location.hostname;
  if (host === 'x.com' || host === 'twitter.com') return 'x';
  if (host.endsWith('pinterest.com')) return 'pinterest';
  if (host === 'www.youtube.com' || host === 'm.youtube.com') return 'youtube';
  return null;
}

/**
 * Could this be one of the list requests we read? For YouTube the body
 * decides too (`isYouTubeContinuation`): the playlist page makes other browse
 * calls (guide, menus, shelves) that aren't the list.
 */
function isListRequest(site: SyncSite, url: string): boolean {
  let path: string;
  try {
    path = new URL(url, location.href).pathname;
  } catch {
    return false;
  }
  if (site === 'x') return isXCandidate(path);
  if (site === 'pinterest') return isPinterestList(path);
  return YT_BROWSE_RE.test(path) && new URLSearchParams(location.search).get('list') === 'LL';
}

/** X: a request that might be the list (any GraphQL call, or an `/i/api/` path about bookmarks); its body decides (`isXList`). */
const isXCandidate = (path: string) => /\/graphql(?:\/|$)/.test(path) || (path.startsWith('/i/api/') && /bookmark/i.test(path));

/** X: the list, by its GraphQL operation (path or POST body), or a REST-style `/i/api/…bookmark…` read on the bookmarks/history page. */
function isXList(url: string, body: unknown): boolean {
  if (isXBookmarksRequest(url, body)) return true;
  const path = pathOf(url);
  return path.startsWith('/i/api/') && !/\/graphql/.test(path) && isXBookmarksOp(path) && /^\/i\/(?:history|bookmarks)/.test(location.pathname);
}

/**
 * X: did this answer turn out to be the bookmarks list (a timeline or
 * connection)? `strict`: only if it holds posts (for an answer to a query
 * not named for bookmarks, read only to see).
 */
function isXAnswer(text: string, strict = false): boolean {
  try {
    const page = parseXBookmarks(JSON.parse(text));
    return strict ? page.items.length > 0 : page.items.length > 0 || !!page.cursor || page.end;
  } catch {
    return false;
  }
}

/** X on /i/history: another GraphQL call (not noise, not a write) whose answer is read just to see if it holds bookmarks. */
const isXSniff = (url: string, body: unknown) =>
  location.pathname.startsWith('/i/history') && /\/graphql(?:\/|$)/.test(pathOf(url)) && isXSniffableOp(xRequestLabel(pathOf(url), body));

/** Is this request, with its body, one of the list requests we read? */
function isList(site: SyncSite, url: string, body: unknown): boolean {
  if (site === 'x') return isXList(url, body);
  if (site === 'youtube') return isYouTubeContinuation(body);
  return true; // Pinterest: the path already decided
}

/** Only your saved pins: board previews and other feeds on the page aren't the list. */
const isPinterestList = (path: string) => PINTEREST_RESOURCE_RE.test(path) && /UserPinsResource/.test(path);

/** A YouTube browse call that continues a list (never a `browseId` page load). */
const isYouTubeContinuation = (body: unknown): body is string => {
  if (typeof body !== 'string' || !body.includes('"continuation"')) return false;
  try {
    return typeof (JSON.parse(body) as { continuation?: unknown }).continuation === 'string';
  } catch {
    return false;
  }
};

const pathOf = (url: string): string => {
  try {
    return new URL(url, location.href).pathname;
  } catch {
    return '';
  }
};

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
  /** A replayed request failed (not a 429): from then on, scroll and let the page ask. */
  let replayFailed = false;
  let sawUserPins = false;
  const buffer: SyncPageEvent[] = [];
  const asked = new Set<string>();
  const ops: string[] = [];
  /** A resumed backfill: only our own requests' answers count (the page's own start at the top). */
  let resuming = false;
  /** The first resumed page hasn't been judged yet (a refused or empty one means the cursor expired). */
  let resumeCheck = false;
  /** X: the sign-in header the page's own GraphQL calls carry, kept in memory for the direct ask (never logged or stored). */
  let xAuth: string | null = null;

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
  const diag = (note: string) => emit({ type: SYNC_PAGE_EVENT, site, kind: 'diag', status: 0, body: note.slice(0, 200) });
  /** An answer to a request the page made itself: not read while resuming. */
  const pageAnswer = (status: number, body: string) => {
    if (!resuming) answer(status, body);
  };
  /** The first resumed page: true (and the driver told) if it shows the saved cursor no longer works. */
  const resumeRefused = (status: number, text: string | null): boolean => {
    if (!resumeCheck) return false;
    resumeCheck = false;
    const refused = status === 400 || status === 404 || status === 422 || (status >= 200 && status < 300 && text != null && isEmptyPage(site, text));
    if (refused) emit({ type: SYNC_PAGE_EVENT, site, kind: 'expired', status, body: '' });
    return refused;
  };

  /** X: note which requests the page makes (labels only, no ids or content). */
  const noteOp = (url: string, body?: unknown) => {
    if (site !== 'x' || ops.length >= MAX_OPS) return;
    const name = xRequestLabel(pathOf(url), body);
    if (!name || ops.includes(name) || X_NOISE_OPS.has(name)) return;
    ops.push(name);
    if (enabled) window.postMessage({ type: SYNC_PAGE_EVENT, site, kind: 'ops', status: 200, body: JSON.stringify(ops) } satisfies SyncPageEvent, location.origin);
  };

  /** The page asked for a page of the list: remember how, and which cursor. */
  const remember = (t: Template) => {
    if (site === 'pinterest' && /UserPinsResource/.test(pathOf(t.url))) sawUserPins = true;
    template = t;
    const cursor = cursorOf(site, t);
    if (cursor) asked.add(cursor);
  };

  const origFetch = window.fetch;
  window.fetch = function hgFetch(this: Window, input: RequestInfo | URL, init?: RequestInit) {
    const request = input instanceof Request ? input : null;
    const url = request ? request.url : String(input);
    const promise = origFetch.call(this, input, init);
    const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase();
    if (site === 'x' && !(request && init?.body == null && method === 'POST')) noteOp(url, init?.body);
    if (isListRequest(site, url)) {
      const full = new URL(url, location.href).toString();
      const headers = headersOf(init, request);
      if (site === 'x' && headers.authorization && /\/graphql/.test(pathOf(full))) xAuth = headers.authorization;
      const take = (body: string | undefined) => {
        if (site === 'x') noteOp(full, body);
        const listed = isList(site, full, body);
        const sniff = site === 'x' && !listed && isXSniff(full, body);
        if (!listed && !sniff) return;
        const t: Template = { url: full, method, headers, body };
        // X: keep the request only once its answer proves to be the list (other queries share /graphql).
        if (site !== 'x') remember(t);
        promise
          .then((res) =>
            res
              .clone()
              .text()
              .then((text) => {
                const proven = site === 'x' && res.ok && isXAnswer(text, sniff);
                if (proven) remember(t);
                if (sniff && !proven) return;
                pageAnswer(res.status, text);
              }),
          )
          .catch(() => {});
      };
      // A Request carries its own body: read a copy (YouTube's continuation, X's operationName).
      if (site !== 'pinterest' && request && init?.body == null && method === 'POST') request.clone().text().then(take, () => {});
      else take(typeof init?.body === 'string' ? init.body : undefined);
    } else if (site === 'x' && request && init?.body == null && method === 'POST') {
      noteOp(url);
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
    if (site === 'x' && String(method).toUpperCase() !== 'POST') noteOp(full);
    if (isListRequest(site, full)) meta.set(this, { url: full, method: String(method).toUpperCase(), headers: {} });
    return (origOpen as (...args: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof proto.open;
  proto.setRequestHeader = function hgHeader(this: XMLHttpRequest, name: string, value: string) {
    const m = meta.get(this);
    if (m) m.headers[name.toLowerCase()] = value;
    if (m && site === 'x' && name.toLowerCase() === 'authorization' && /\/graphql/.test(pathOf(m.url))) xAuth = value;
    return origSetHeader.call(this, name, value);
  };
  proto.send = function hgSend(this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = meta.get(this);
    const text = typeof body === 'string' ? body : undefined;
    if (m && site === 'x' && m.method === 'POST') noteOp(m.url, text);
    const listed = !!m && isList(site, m.url, text);
    const sniff = !!m && site === 'x' && !listed && isXSniff(m.url, text);
    if (m && !listed && !sniff) meta.delete(this);
    else if (m) {
      const t: Template = { ...m, body: text };
      if (site !== 'x') remember(t);
      this.addEventListener('load', () => {
        let out: string | null = null;
        if (this.responseType === '' || this.responseType === 'text') out = this.responseText;
        else if (this.responseType === 'json') out = JSON.stringify(this.response);
        if (out == null) return;
        const proven = site === 'x' && this.status >= 200 && this.status < 300 && isXAnswer(out, sniff);
        if (proven) remember(t);
        if (sniff && !proven) return;
        pageAnswer(this.status, out);
      }, { once: true });
    }
    return origSend.call(this, body);
  };

  /**
   * Ask for the page after `cursor` the way the page itself did, unless it
   * already has. False means "scroll instead": no template, or the replay was
   * refused. A refusal (other than 429) is never reported as a sign-in
   * problem; the page's own requests, made as you scroll, are the judge.
   */
  const next = async (cursor: string): Promise<boolean> => {
    if (asked.has(cursor)) return true;
    if (replayFailed) return false;
    const t = template ?? (site === 'youtube' ? youtubeTemplate() : null);
    if (!t) return false;
    const request = nextRequest(site, t, cursor);
    if (!request) return false;
    asked.add(cursor);
    try {
      const headers = { ...request.headers };
      // X signs each request; a replayed transaction id is refused.
      if (site === 'x') delete headers['x-client-transaction-id'];
      if (site === 'youtube' && !headers.authorization) Object.assign(headers, await youtubeAuth());
      const res = await origFetch(request.url, { method: request.method, headers, body: request.body, credentials: 'include' });
      if (!res.ok && resumeRefused(res.status, null)) return true;
      if (!res.ok && res.status !== 429) {
        replayFailed = true;
        asked.delete(cursor);
        diag(`${SITE_NAME[site]} next page request returned HTTP ${res.status}`);
        return false;
      }
      const text = await res.text();
      if (res.ok && resumeRefused(res.status, text)) return true;
      if (site === 'youtube' && res.ok && isEmptyYouTubePage(text)) {
        // A 200 with no videos and no token after page 1 is more likely a bad replay than the end: scroll instead.
        replayFailed = true;
        asked.delete(cursor);
        diag(`YouTube next page browse returned 200 with 0 videos and no continuation`);
        return false;
      }
      answer(res.status, text);
    } catch {
      asked.delete(cursor);
      return false;
    }
    return true;
  };

  /**
   * Pinterest: if the page hasn't asked for your pins within ~2 s, ask
   * directly (and keep it as the template). Resuming: ask at once for the
   * page at the saved cursor.
   */
  const askPinterestDirectly = (username: string, resumeCursor?: string) => {
    window.setTimeout(() => {
      if (sawUserPins && !resumeCursor) return;
      const url = pinterestUserPinsUrl(location.origin, username, resumeCursor);
      const headers: Record<string, string> = {
        accept: 'application/json, text/javascript, */*, q=0.01',
        'x-requested-with': 'XMLHttpRequest',
        'x-pinterest-appstate': 'active',
        'x-pinterest-source-url': `/${username}/_pins/`,
        'x-pinterest-pws-handler': 'www/[username]/_pins.js',
      };
      const csrf = cookie('csrftoken');
      if (csrf) headers['x-csrftoken'] = csrf;
      sawUserPins = true;
      const direct: Template = { url, method: 'GET', headers };
      origFetch(url, { method: 'GET', headers, credentials: 'include' })
        .then(async (res) => {
          if (!res.ok && resumeRefused(res.status, null)) return;
          if (!res.ok && res.status !== 429) {
            // Not a sign-in verdict: let the page's own requests (and scrolling) carry on.
            diag(`Pinterest UserPinsResource returned HTTP ${res.status}`);
            return;
          }
          const text = await res.text();
          if (res.ok && resumeRefused(res.status, text)) return;
          if (res.ok && (!template || resuming)) template = direct;
          answer(res.status, text);
        })
        .catch(() => diag('Pinterest UserPinsResource request failed'));
    }, resumeCursor ? RESUME_DIRECT_MS : PINTEREST_DIRECT_MS);
  };

  /**
   * X: if the page hasn't asked for your bookmarks within ~2.5 s, ask
   * directly (X's own Bookmarks query, with the sign-in header the page's
   * other calls carry and the ct0 CSRF cookie), and page on from it. A
   * refusal is a note, never a sign-in stop. 100 a page; if X refuses 100
   * (400 or 422), once more with 20, which then pages on. Resuming: ask for
   * the page at the saved cursor, whatever the page asked for itself.
   */
  const askXDirectly = (attempt = 1, resumeCursor?: string, count = X_DIRECT_COUNT) => {
    if (template && !resumeCursor) return; // the page asked itself
    const ct0 = cookie('ct0');
    if (!xAuth || !ct0) {
      if (attempt === 1) {
        window.setTimeout(() => askXDirectly(2, resumeCursor, count), X_DIRECT_RETRY_MS - X_DIRECT_MS);
        return;
      }
      diag(`X direct Bookmarks skipped: ${!xAuth ? 'no sign-in header seen' : 'no ct0 cookie'}`);
      return;
    }
    const url = xBookmarksDirectUrl(location.origin, resumeCursor, count);
    const headers: Record<string, string> = {
      authorization: xAuth,
      'x-csrf-token': ct0,
      'x-twitter-auth-type': 'OAuth2Session',
      'x-twitter-active-user': 'yes',
      'content-type': 'application/json',
    };
    origFetch(url, { method: 'GET', credentials: 'include', headers })
      .then(async (res) => {
        if ((res.status === 400 || res.status === 422) && count !== X_FALLBACK_COUNT) {
          diag(`X direct Bookmarks refused count ${count} (HTTP ${res.status}); asking for ${X_FALLBACK_COUNT}`);
          askXDirectly(attempt, resumeCursor, X_FALLBACK_COUNT);
          return;
        }
        if (!res.ok && resumeRefused(res.status, null)) return;
        if (!res.ok && res.status !== 429) {
          diag(`X direct Bookmarks returned HTTP ${res.status}`);
          return;
        }
        const text = await res.text();
        if (res.ok && resumeRefused(res.status, text)) return;
        // The request that worked (its count included) is the one later pages build on.
        if (res.ok && (!template || resuming)) template = { url, method: 'GET', headers };
        answer(res.status, text);
      })
      .catch(() => diag('X direct Bookmarks request failed'));
  };

  window.addEventListener('message', (event: MessageEvent<SyncControlEvent>) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (data?.type !== SYNC_CONTROL_EVENT) return;
    if (data.action === 'enable' && !enabled) {
      enabled = true;
      const resumeCursor = typeof data.resumeCursor === 'string' && data.resumeCursor && data.resumeCursor.length < 4096 ? data.resumeCursor : undefined;
      resuming = !!resumeCursor;
      resumeCheck = resuming;
      // Resuming: the page's own first page (in its HTML or already asked for) is the top of the list, not where we left off.
      const initial = resuming ? null : initialData(site);
      if (initial) window.postMessage({ type: SYNC_PAGE_EVENT, site, kind: 'initial', status: 200, body: initial } satisfies SyncPageEvent, location.origin);
      for (const held of buffer.splice(0)) if (!resuming || held.kind !== 'answer') window.postMessage(held, location.origin);
      if (ops.length) window.postMessage({ type: SYNC_PAGE_EVENT, site, kind: 'ops', status: 200, body: JSON.stringify(ops) } satisfies SyncPageEvent, location.origin);
      if (site === 'pinterest' && isPinterestUsername(data.username)) askPinterestDirectly(data.username, resumeCursor);
      if (site === 'x') window.setTimeout(() => askXDirectly(1, resumeCursor), resumeCursor ? RESUME_DIRECT_MS : X_DIRECT_MS);
      if (site === 'youtube' && resumeCursor) {
        window.setTimeout(() => {
          void next(resumeCursor).then((ok) => {
            if (!ok) diag('YouTube resume: couldn’t build the browse request');
          });
        }, RESUME_DIRECT_MS);
      }
    }
    if (data.action === 'next' && enabled && typeof data.cursor === 'string' && data.cursor.length < 4096) {
      void next(data.cursor).then((ok) => {
        // The page will ask for it itself when it scrolls.
        if (!ok) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
      });
    }
  });
}

/** An answer with no items and no cursor (for judging a resumed backfill's first page). */
function isEmptyPage(site: SyncSite, text: string): boolean {
  try {
    const json = JSON.parse(text) as unknown;
    const page = site === 'x' ? parseXBookmarks(json) : site === 'pinterest' ? parsePinterestResponse(json) : parseYouTubeLikes(json);
    return page.items.length === 0 && !page.cursor;
  } catch {
    return false;
  }
}

function isEmptyYouTubePage(text: string): boolean {
  try {
    const page = parseYouTubeLikes(JSON.parse(text));
    return page.items.length === 0 && !page.cursor;
  } catch {
    return false;
  }
}

function cursorOf(site: SyncSite, t: Template): string | null {
  try {
    if (site === 'x') return xRequestCursor(t);
    if (site === 'pinterest') return (JSON.parse(new URL(t.url).searchParams.get('data') ?? '{}') as { options?: { bookmarks?: string[] } }).options?.bookmarks?.[0] ?? null;
    return t.body ? ((JSON.parse(t.body) as { continuation?: string }).continuation ?? null) : null;
  } catch {
    return null;
  }
}

function nextRequest(site: SyncSite, t: Template, cursor: string): Template | null {
  if (site === 'x') {
    // Only a request whose answer was read as the list is ever kept, so any name pages.
    const next = withXCursor(t, cursor);
    return next ? { ...t, url: next.url, body: next.body } : null;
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

/** YouTube's own continuation request, when the page hasn't made one yet, built from its `ytcfg`. */
function youtubeTemplate(): Template | null {
  const cfg = (window as { ytcfg?: { get?: (key: string) => unknown } }).ytcfg;
  const get = (key: string) => cfg?.get?.(key);
  const raw = get('INNERTUBE_CONTEXT');
  if (!raw || typeof raw !== 'object') return null;
  let context: unknown;
  try {
    context = JSON.parse(JSON.stringify(raw)); // a clean copy, never the page's live object
  } catch {
    return null;
  }
  const client = get('INNERTUBE_CONTEXT_CLIENT_NAME');
  const version = get('INNERTUBE_CLIENT_VERSION');
  const key = get('INNERTUBE_API_KEY');
  const visitor = get('VISITOR_DATA');
  const pageId = get('DELEGATED_SESSION_ID');
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-goog-authuser': String(get('SESSION_INDEX') ?? '0'),
  };
  if (client != null) headers['x-youtube-client-name'] = String(client);
  if (version != null) headers['x-youtube-client-version'] = String(version);
  if (typeof visitor === 'string' && visitor) headers['x-goog-visitor-id'] = visitor;
  if (typeof pageId === 'string' && pageId) headers['x-goog-pageid'] = pageId;
  if (get('LOGGED_IN')) headers['x-youtube-bootstrap-logged-in'] = 'true';
  const query = new URLSearchParams({ prettyPrint: 'false' });
  if (typeof key === 'string' && key) query.set('key', key);
  return { url: `${location.origin}/youtubei/v1/browse?${query}`, method: 'POST', headers, body: JSON.stringify({ context }) };
}

const cookie = (name: string) => document.cookie.match(new RegExp(`(?:^|;\\s*)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=([^;]+)`))?.[1] ?? null;

async function sapisidHash(time: number, value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${time} ${value} ${location.origin}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The signed-in header YouTube's own requests carry: SAPISIDHASH (SAPISID, or
 * __Secure-3PAPISID when that's all there is), plus SAPISID1PHASH and
 * SAPISID3PHASH from the first- and third-party cookies when present.
 */
async function youtubeAuth(): Promise<Record<string, string>> {
  const sapisid = cookie('SAPISID');
  const p1 = cookie('__Secure-1PAPISID');
  const p3 = cookie('__Secure-3PAPISID');
  const main = sapisid ?? p3 ?? p1;
  if (!main) return {};
  const time = Math.floor(Date.now() / 1000);
  const parts = [`SAPISIDHASH ${time}_${await sapisidHash(time, main)}`];
  if (p1) parts.push(`SAPISID1PHASH ${time}_${await sapisidHash(time, p1)}`);
  if (p3) parts.push(`SAPISID3PHASH ${time}_${await sapisidHash(time, p3)}`);
  return { authorization: parts.join(' '), 'x-origin': location.origin };
}
