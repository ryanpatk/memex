/**
 * Isolated world, on X's bookmarks, Pinterest and YouTube's liked playlist.
 * In a tab the extension opened for a sync (the background says so; in any
 * other tab this does nothing), it turns on the MAIN-world listener
 * (utils/syncListen.ts), parses each page of the list, hands it to the
 * background (utils/syncWalker.ts), and asks for the next page at a human
 * pace: 2.5 to 4.5 seconds apart, with jitter. If no first page comes in
 * 18 seconds (a nudge at 8), it stops with a reason you can act on.
 */
import { browser } from 'wxt/browser';
import { isPinterestPinsPath, isPinterestUsername, parsePinterestInitial, parsePinterestResponse, pinterestSettingsUser, pinterestViewer } from '@/sources/sync/pinterest';
import { fitMessage, tabLabel } from '@/sources/sync/firstPage';
import type { SyncPage } from '@/sources/sync/types';
import { parseXBookmarks } from '@/sources/sync/x';
import { parseYouTubeLikes, youtubeShape } from '@/sources/sync/youtube';
import { SYNC_CONTROL_EVENT, SYNC_PAGE_EVENT, type SyncControlEvent, type SyncPageEvent, type SyncSite } from './syncListen';
import type { SyncTabMessage, SyncTabReply } from './syncWalker';

const STALL_MS = 20_000;
const MAX_STALLS = 3;
/** Before the first page: scroll at 8 s, give up at 18 s. */
const FIRST_NUDGE_MS = 8_000;
const FIRST_GIVE_UP_MS = 18_000;
/** On X's History page, look for its Bookmarks tab after this long without a page. */
const X_TAB_MS = 2_000;
const LOGIN_POLL_MS = 1_000;
const SETTINGS_URL = '/resource/UserSettingsResource/get/?source_url=/&data=%7B%22options%22%3A%7B%7D%2C%22context%22%3A%7B%7D%7D';

const FIRST_PAGE_HELP: Record<SyncSite, string> = {
  x: 'X sent no bookmarks. Open x.com/i/history, check they show, then Sync again.',
  pinterest: 'Pinterest didn’t load your saved pins. Open pinterest.com, check you’re signed in, then click Sync again.',
  youtube: 'YouTube didn’t load your liked videos. Open youtube.com/playlist?list=LL, check it shows them, then click Sync again.',
};
const pace = () => 2500 + Math.random() * 2000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Breadcrumbs for DevTools on the sync tab (no item data, no URLs beyond the page's path). */
const log = (...args: unknown[]) => console.debug('[HyperGarden sync]', ...args);

const send = (message: SyncTabMessage) => browser.runtime.sendMessage(message) as Promise<SyncTabReply | undefined>;
const control = (event: SyncControlEvent) => window.postMessage(event, location.origin);

function parse(site: SyncSite, event: SyncPageEvent, username: string | null): SyncPage {
  const json = JSON.parse(event.body) as unknown;
  if (site === 'x') return parseXBookmarks(json);
  if (site === 'youtube') return parseYouTubeLikes(json);
  return event.kind === 'initial' ? parsePinterestInitial(json, { username }) : parsePinterestResponse(json, { username });
}

/**
 * YouTube: when a run is about to end suspiciously (page 1 with videos but no
 * token, or a later page with none), a short note on the answer's shape
 * (keys only, never titles, ids or tokens) for the Sync sheet.
 */
function youtubeEndNote(event: SyncPageEvent, page: SyncPage, before: number): string | undefined {
  let shape = '';
  try {
    shape = youtubeShape(JSON.parse(event.body));
  } catch {
    shape = 'not JSON';
  }
  if (before === 0 && page.items.length > 0) return `YouTube page 1 had ${page.items.length} videos and no continuation token (${shape}).`.slice(0, 300);
  if (before > 0 && page.items.length === 0) return `YouTube page ${before + 1} (HTTP ${event.status}) had 0 videos and no continuation token (${shape}).`.slice(0, 300);
  return undefined;
}

/** Your Pinterest username from the page: its own JSON first, then the header's profile link. */
function pinterestUserOnPage(): string | null {
  try {
    const script = document.querySelector('script#__PWS_INITIAL_PROPS__, script#__PWS_DATA__');
    const fromJson = script?.textContent ? pinterestViewer(JSON.parse(script.textContent)) : null;
    if (fromJson) return fromJson;
  } catch {
    // fall through to the header
  }
  const links = document.querySelectorAll<HTMLAnchorElement>(
    '[data-test-id="header-profile"] a[href], a[data-test-id="header-profile"], [data-test-id="header-avatar"] a[href], a[data-test-id="profile-link"], a[aria-label*="profile" i][href^="/"]',
  );
  for (const link of links) {
    const name = link.getAttribute('href')?.match(/^\/([A-Za-z0-9_.-]{1,60})\/?(?:_saved\/?|_created\/?)?$/)?.[1];
    if (isPinterestUsername(name)) return name;
  }
  return null;
}

/** Last resort: ask Pinterest who you are (your own settings, same origin, your cookies). */
async function pinterestUserFromSettings(): Promise<string | null> {
  try {
    const res = await fetch(SETTINGS_URL, { credentials: 'include', headers: { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' } });
    return res.ok ? pinterestSettingsUser(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * X's History page hosts Bookmarks as a tab: click it once if it isn't
 * selected.
 */
function openXBookmarksTab(): 'clicked' | 'selected' | 'absent' {
  // Tabs first, then any link or button (the side menu's Bookmarks comes last).
  const candidates = [...document.querySelectorAll<HTMLElement>('[role="tab"]'), ...document.querySelectorAll<HTMLElement>('a, button')];
  for (const el of candidates) {
    // Not \b: X draws a tab's label twice ("BookmarksBookmarks").
    if (!/^Bookmarks/i.test(el.textContent?.trim() ?? '')) continue;
    const tab = el.closest<HTMLElement>('[role="tab"]') ?? el;
    if (tab.getAttribute('aria-selected') === 'true' || tab.getAttribute('aria-current') === 'page') return 'selected';
    tab.click();
    return 'clicked';
  }
  return 'absent';
}

/** The page's tab labels (at most 6), the selected one marked with `*`, for a stop message. */
function tabLabels(): string[] {
  const labels: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('[role="tab"]')) {
    const label = tabLabel(el.textContent ?? '');
    const shown = el.getAttribute('aria-selected') === 'true' ? `${label}*` : label;
    if (label && !labels.includes(shown)) labels.push(shown);
    if (labels.length >= 6) break;
  }
  return labels;
}


/** X shows a sign-in wall instead of your bookmarks. */
const xLoginWall = () =>
  location.pathname.startsWith('/i/flow/login') || !!document.querySelector('a[href*="/i/flow/login"], input[autocomplete="username"]');

export async function driveSync(site: SyncSite): Promise<void> {
  let hello: SyncTabReply | undefined;
  try {
    hello = await send({ type: 'sync-hello', site, url: location.href });
  } catch {
    return; // extension reloaded under the page
  }
  log('hello', site, location.hostname + location.pathname, hello?.go ? 'go' : 'not this run’s tab');
  if (!hello?.go) return;

  let username: string | null = null;
  if (site === 'pinterest') {
    if (/^\/(login|signup)/.test(location.pathname)) {
      void send({ type: 'sync-blocked', site, reason: 'login' });
      return;
    }
    // Find who you are (the page may still be drawing), then go to your saved pins.
    for (let i = 0; i < 10 && !username; i++) {
      username = pinterestUserOnPage();
      if (!username) await wait(500);
    }
    username ??= await pinterestUserFromSettings();
    if (!username) {
      void send({ type: 'sync-blocked', site, reason: 'login', error: 'Couldn’t tell which Pinterest account is signed in. Open pinterest.com, sign in, then click Sync again.' });
      return;
    }
    if (!isPinterestPinsPath(location.pathname, username)) {
      log('going to your saved pins');
      location.assign(`/${username}/_pins/`);
      return;
    }
  }

  if (site === 'x' && xLoginWall()) {
    void send({ type: 'sync-blocked', site, reason: 'login' });
    return;
  }

  let stalls = 0;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let lastCursor: string | null = null;
  let stopped = false;
  let pages = 0;
  let ops: string[] = [];
  let lastDiag: string | null = null;
  /** What we saw, appended to a stop's message: X's tabs (selected marked *), posts drawn, the last note, the requests made (sidebar noise left out). */
  const seenLine = () => {
    const tabs = site === 'x' ? tabLabels() : [];
    const tweets = site === 'x' ? document.querySelectorAll('article[data-testid="tweet"]').length : null;
    return [
      tabs.length ? `Tabs: ${tabs.join(', ')}.` : '',
      tweets != null ? `domTweets=${tweets}.` : '',
      lastDiag ? `${lastDiag}.` : '',
      site === 'x' && ops.length ? `Asked: ${ops.join(', ')}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  };

  const block = (reason: 'login' | 'rate-limited' | 'no-progress', error?: string) => {
    if (stopped) return;
    stopped = true;
    clearTimeout(watchdog);
    log('blocked', reason, error ?? '');
    void send({ type: 'sync-blocked', site, reason, ...(error ? { error: fitMessage(error) } : {}) });
  };

  // Before the first page: watch for X's sign-in wall, scroll once at 8 s, give up at 18 s.
  const started = Date.now();
  let nudged = false;
  let clickedTab = false;
  const firstPage = setInterval(() => {
    if (stopped || pages > 0) return clearInterval(firstPage);
    if (site === 'x' && xLoginWall()) {
      clearInterval(firstPage);
      return block('login');
    }
    const waited = Date.now() - started;
    // Until 10 s (the page may still be drawing), then leave it to the nudge and the give-up.
    if (site === 'x' && !clickedTab && waited >= X_TAB_MS && waited < 10_000 && location.pathname.startsWith('/i/history')) {
      const result = openXBookmarksTab();
      if (result !== 'absent') {
        clickedTab = true;
        log('history page: Bookmarks tab', result);
      }
    }
    if (!nudged && waited >= FIRST_NUDGE_MS) {
      nudged = true;
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    }
    if (waited >= FIRST_GIVE_UP_MS) {
      clearInterval(firstPage);
      const seen = seenLine();
      block('no-progress', seen ? `${FIRST_PAGE_HELP[site]} ${seen}` : FIRST_PAGE_HELP[site]);
    }
  }, LOGIN_POLL_MS);

  const arm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (stopped) return;
      stalls += 1;
      if (stalls >= MAX_STALLS) return block('no-progress', seenLine() || undefined);
      // Nudge: scroll as a person would, and ask again.
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
      if (lastCursor) control({ type: SYNC_CONTROL_EVENT, action: 'next', cursor: lastCursor });
      arm();
    }, STALL_MS);
  };

  window.addEventListener('message', async (event: MessageEvent<SyncPageEvent>) => {
    if (stopped || event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (data?.type !== SYNC_PAGE_EVENT || data.site !== site || typeof data.body !== 'string') return;
    if (data.kind === 'ops') {
      try {
        const names = JSON.parse(data.body) as unknown;
        if (Array.isArray(names)) ops = names.filter((n): n is string => typeof n === 'string').slice(0, 12);
      } catch {
        // ignore
      }
      return;
    }
    if (data.kind === 'expired') {
      // A resumed backfill's saved cursor no longer works: the background forgets it and says so.
      stopped = true;
      clearTimeout(watchdog);
      log('blocked', 'saved cursor expired');
      void send({ type: 'sync-blocked', site, reason: 'no-progress', expired: true });
      return;
    }
    if (data.kind === 'diag') {
      lastDiag = data.body.slice(0, 200);
      log('note', lastDiag);
      return;
    }
    if (data.status === 429) return block('rate-limited');
    if (data.status === 401 || data.status === 403) return block('login');
    if (data.status < 200 || data.status >= 300) return;
    let page: SyncPage;
    try {
      page = parse(site, data, username);
    } catch {
      return; // not JSON, or not the list
    }
    if (!page.items.length && !page.end && !page.cursor) return;
    const note = site === 'youtube' && (page.end || !page.cursor) ? youtubeEndNote(data, page, pages) : undefined;
    pages += 1;
    stalls = 0;
    log('page', pages, `${page.items.length} items`, page.end ? 'end' : page.cursor ? 'more' : 'no cursor');
    clearTimeout(watchdog);
    if (note) log('note', note);
    const reply = await send({ type: 'sync-page', site, page, ...(note ? { note } : {}) }).catch(() => undefined);
    if (!reply?.go) {
      stopped = true;
      return;
    }
    if (page.end || !page.cursor) return; // the background finishes the run
    lastCursor = page.cursor;
    await wait(pace());
    if (stopped) return;
    log('next page');
    control({ type: SYNC_CONTROL_EVENT, action: 'next', cursor: page.cursor });
    arm();
  });

  log('enable', site);
  const resumeCursor = typeof hello.resumeCursor === 'string' ? hello.resumeCursor : undefined;
  if (resumeCursor) log('resuming a backfill');
  control({ type: SYNC_CONTROL_EVENT, action: 'enable', ...(username ? { username } : {}), ...(resumeCursor ? { resumeCursor } : {}) });
  arm();
}
