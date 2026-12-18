/**
 * Isolated world, on X's bookmarks, Pinterest and YouTube's liked playlist.
 * In a tab the extension opened for a sync (the background says so; in any
 * other tab this does nothing), it turns on the MAIN-world listener
 * (utils/syncListen.ts), parses each page of the list, hands it to the
 * background (utils/syncWalker.ts), and asks for the next page at a human
 * pace: 2.5 to 4.5 seconds apart, with jitter.
 */
import { browser } from 'wxt/browser';
import { parsePinterestInitial, parsePinterestResponse, pinterestViewer } from '@/sources/sync/pinterest';
import type { SyncPage } from '@/sources/sync/types';
import { parseXBookmarks } from '@/sources/sync/x';
import { parseYouTubeLikes } from '@/sources/sync/youtube';
import { SYNC_CONTROL_EVENT, SYNC_PAGE_EVENT, type SyncControlEvent, type SyncPageEvent, type SyncSite } from './syncListen';
import type { SyncTabMessage, SyncTabReply } from './syncWalker';

const STALL_MS = 20_000;
const MAX_STALLS = 3;
const pace = () => 2500 + Math.random() * 2000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const send = (message: SyncTabMessage) => browser.runtime.sendMessage(message) as Promise<SyncTabReply | undefined>;
const control = (event: SyncControlEvent) => window.postMessage(event, location.origin);

function parse(site: SyncSite, event: SyncPageEvent, username: string | null): SyncPage {
  const json = JSON.parse(event.body) as unknown;
  if (site === 'x') return parseXBookmarks(json);
  if (site === 'youtube') return parseYouTubeLikes(json);
  return event.kind === 'initial' ? parsePinterestInitial(json, { username }) : parsePinterestResponse(json, { username });
}

/** Your Pinterest username: the page's own JSON first, then the header's profile link. */
function pinterestUser(): string | null {
  try {
    const script = document.querySelector('script#__PWS_INITIAL_PROPS__, script#__PWS_DATA__');
    const fromJson = script?.textContent ? pinterestViewer(JSON.parse(script.textContent)) : null;
    if (fromJson) return fromJson;
  } catch {
    // fall through to the header
  }
  const href = document.querySelector<HTMLAnchorElement>('[data-test-id="header-profile"] a[href], a[data-test-id="header-profile"]')?.getAttribute('href');
  const name = href?.match(/^\/([A-Za-z0-9_.-]{1,60})\/?$/)?.[1];
  return name ?? null;
}

export async function driveSync(site: SyncSite): Promise<void> {
  let hello: SyncTabReply | undefined;
  try {
    hello = await send({ type: 'sync-hello', site, url: location.href });
  } catch {
    return; // extension reloaded under the page
  }
  if (!hello?.go) return;

  let username: string | null = null;
  if (site === 'pinterest') {
    // Find who you are (the page may still be drawing), then go to your saved pins.
    for (let i = 0; i < 20 && !username; i++) {
      username = pinterestUser();
      if (!username) await wait(500);
    }
    if (!username || /^\/(login|signup)/.test(location.pathname)) {
      void send({ type: 'sync-blocked', site, reason: 'login' });
      return;
    }
    const target = `/${username}/pins/`;
    if (location.pathname !== target) {
      location.assign(target);
      return;
    }
  }

  let stalls = 0;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let lastCursor: string | null = null;
  let stopped = false;

  const arm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (stopped) return;
      stalls += 1;
      if (stalls >= MAX_STALLS) {
        stopped = true;
        void send({ type: 'sync-blocked', site, reason: 'no-progress' });
        return;
      }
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
    if (data.status === 429) {
      stopped = true;
      void send({ type: 'sync-blocked', site, reason: 'rate-limited' });
      return;
    }
    if (data.status === 401 || data.status === 403) {
      stopped = true;
      void send({ type: 'sync-blocked', site, reason: 'login' });
      return;
    }
    if (data.status < 200 || data.status >= 300) return;
    let page: SyncPage;
    try {
      page = parse(site, data, username);
    } catch {
      return; // not JSON, or not the list
    }
    if (!page.items.length && !page.end && !page.cursor) return;
    stalls = 0;
    clearTimeout(watchdog);
    const reply = await send({ type: 'sync-page', site, page }).catch(() => undefined);
    if (!reply?.go) {
      stopped = true;
      return;
    }
    if (page.end || !page.cursor) return; // the background finishes the run
    lastCursor = page.cursor;
    await wait(pace());
    if (stopped) return;
    control({ type: SYNC_CONTROL_EVENT, action: 'next', cursor: page.cursor });
    arm();
  });

  control({ type: SYNC_CONTROL_EVENT, action: 'enable' });
  arm();
}
