/**
 * Background half of a platform resync (docs/extension-sync.md). One run at a
 * time: open (or reuse) a tab on the list, let the tab's driver
 * (utils/syncDriver.ts) read it page by page, send what it reads to
 * memex-api's batch route 25 at a time, stop at the watermark (incremental),
 * the end of the list, a sign-in wall, a rate limit, or Cancel, and tell the
 * HyperGarden tabs listening (utils/appBridge.ts) how it is going.
 */
import { browser, type Browser } from 'wxt/browser';
import type { LastSync, ResumableBackfills, StoppedReason, SyncMode, SyncProgress, SyncSource } from '../../packages/core/src/sync/protocol';
import { BACKFILL_KEY, CURSOR_EXPIRED, NO_SAVED_CURSOR, nextSavedBackfill, parseSavedBackfills, resumableSummary, resumeStart, type SavedBackfills } from '@/sources/sync/backfill';
import { FIRST_PAGE_MS, firstPageMessage, wherePart } from '@/sources/sync/firstPage';
import { createSyncRun, MAX_RUN_ITEMS, type QueuedItem, type SyncRun } from '@/sources/sync/run';
import type { SyncPage } from '@/sources/sync/types';
import { postBatch } from './api';
import { getSettings, isConfigured } from './settings';

/** Messages from a sync tab's driver. */
export type SyncTabMessage =
  | { type: 'sync-hello'; site: SyncSource; url: string }
  | { type: 'sync-page'; site: SyncSource; page: SyncPage; note?: string }
  | { type: 'sync-blocked'; site: SyncSource; reason: Extract<StoppedReason, 'login' | 'rate-limited' | 'no-progress'>; error?: string; expired?: boolean };
export interface SyncTabReply {
  go: boolean;
  /** A resumed backfill: the page to start from (never leaves the extension and its own tab). */
  resumeCursor?: string;
}

const START_URL: Record<SyncSource, string> = {
  x: 'https://x.com/i/history', // where X keeps Bookmarks now (x.com/i/bookmarks leads here)
  pinterest: 'https://www.pinterest.com/',
  youtube: 'https://www.youtube.com/playlist?list=LL',
};
/** Tabs already on the list, reused instead of opening another (reloaded, never closed). */
const REUSE: Record<SyncSource, string[]> = {
  x: ['https://x.com/i/bookmarks*', 'https://twitter.com/i/bookmarks*', 'https://x.com/i/history*', 'https://twitter.com/i/history*'],
  pinterest: [],
  youtube: ['https://www.youtube.com/playlist?list=LL*'],
};
const LAST_KEY = 'syncLast';
/** A run never takes longer than this. */
const RUN_LIMIT_MS = 60 * 60_000;
/** Nothing from the tab for this long: the page stopped giving items. */
const IDLE_MS = 90_000;
/** An extension call this often keeps the service worker awake during a run (Chrome ends an idle one after 30 s). */
const KEEP_ALIVE_MS = 20_000;

interface Active {
  run: SyncRun;
  tabId: number | null;
  openedTab: boolean;
  anchor: { startedAt: string; orderBase: number | null } | undefined;
  sending: Promise<void>;
  finished: boolean;
  idle?: ReturnType<typeof setTimeout>;
  limit?: ReturnType<typeof setTimeout>;
  firstPage?: ReturnType<typeof setTimeout>;
  keepAlive?: ReturnType<typeof setInterval>;
  saidHello: boolean;
  pages: number;
  /** Resume mode: the saved cursor this run starts from. */
  resumeCursor?: string;
  /** The saved cursor was refused on the first resumed page. */
  cursorExpired?: boolean;
}

let active: Active | null = null;
type ProgressListener = (progress: SyncProgress, resumable?: ResumableBackfills) => void;
const listeners = new Set<ProgressListener>();

export const onSyncProgress = (listener: ProgressListener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const broadcast = (progress: SyncProgress, resumable?: ResumableBackfills) => listeners.forEach((l) => l(progress, resumable));

async function savedBackfills(): Promise<SavedBackfills> {
  return parseSavedBackfills((await browser.storage.local.get(BACKFILL_KEY))[BACKFILL_KEY]);
}

/** Backfills that can be resumed, for the app (no cursors). */
export const resumableBackfills = async (): Promise<ResumableBackfills> => resumableSummary(await savedBackfills().catch(() => ({})));

async function setSavedBackfill(source: SyncSource, update: (previous: SavedBackfills[SyncSource]) => SavedBackfills[SyncSource]): Promise<void> {
  const all = await savedBackfills();
  const next = update(all[source]);
  if (next) all[source] = next;
  else delete all[source];
  await browser.storage.local.set({ [BACKFILL_KEY]: all });
}

export const runningSync = (): SyncProgress | null => (active && !active.finished ? active.run.progress('scanning') : null);

export async function lastSyncs(): Promise<Partial<Record<SyncSource, LastSync>>> {
  const stored = (await browser.storage.local.get(LAST_KEY))[LAST_KEY];
  return (stored ?? {}) as Partial<Record<SyncSource, LastSync>>;
}

async function rememberLast(progress: SyncProgress): Promise<void> {
  const all = await lastSyncs();
  all[progress.source] = { at: new Date().toISOString(), inserted: progress.inserted, skipped: progress.skipped, stoppedReason: progress.stoppedReason };
  await browser.storage.local.set({ [LAST_KEY]: all });
}

const PHASE: Record<StoppedReason, SyncProgress['phase']> = {
  end: 'done',
  watermark: 'done',
  cancelled: 'stopped',
  login: 'stopped',
  'rate-limited': 'stopped',
  'no-progress': 'stopped',
  'not-configured': 'stopped',
  busy: 'stopped',
  error: 'error',
};

async function finish(a: Active, reason: StoppedReason, error?: string): Promise<void> {
  if (a.finished) return;
  a.run.stop(reason);
  if (reason === 'end') {
    // What was read before the end still goes.
    await a.sending;
    await flush(a, true);
    if (a.finished) return; // the last batch met the watermark and finished the run
  }
  a.finished = true;
  clearTimeout(a.idle);
  clearTimeout(a.limit);
  clearTimeout(a.firstPage);
  clearInterval(a.keepAlive);
  if (a.openedTab && a.tabId != null) await browser.tabs.remove(a.tabId).catch(() => {});
  // A full or resumed backfill: keep where it got to, or forget it (backfill.ts).
  if (a.run.mode !== 'incremental') {
    const outcome = { mode: a.run.mode, reason, point: a.run.resumePoint(), anchor: a.anchor, expired: a.cursorExpired, now: new Date().toISOString() };
    await setSavedBackfill(a.run.source, (previous) => nextSavedBackfill(previous, outcome)).catch(() => {});
  }
  const progress = a.run.progress(PHASE[reason], error);
  broadcast(progress, await resumableBackfills());
  await rememberLast(progress).catch(() => {});
  if (active === a) active = null;
}

/** (Re)start the wait for a first page. */
function armFirstPage(a: Active): void {
  clearTimeout(a.firstPage);
  a.firstPage = setTimeout(async () => {
    if (a.finished || a.pages > 0) return;
    const tab = a.tabId != null ? await browser.tabs.get(a.tabId).catch(() => null) : null;
    await finish(a, 'no-progress', firstPageMessage(a.run.source, a.saidHello, wherePart(tab?.url)));
  }, FIRST_PAGE_MS);
}

const touch = (a: Active) => {
  clearTimeout(a.idle);
  a.idle = setTimeout(() => void finish(a, 'no-progress'), IDLE_MS);
};

/** Send full batches (or everything left, when `final`), one request at a time. */
function flush(a: Active, final = false): Promise<void> {
  a.sending = a.sending.then(async () => {
    for (let batch = a.run.nextBatch(final); batch.length && !a.finished; batch = a.run.nextBatch(final)) {
      const outcome = await sendWithRetry(a, batch);
      if (!outcome.ok) {
        await finish(a, 'error', outcome.message);
        return;
      }
      a.anchor = outcome.run;
      const reached = a.run.applyResults(outcome.results);
      broadcast(a.run.progress('scanning'));
      if (reached) {
        await finish(a, 'watermark');
        return;
      }
    }
  });
  return a.sending;
}

async function sendWithRetry(a: Active, batch: QueuedItem[]) {
  const settings = await getSettings();
  for (let attempt = 0; ; attempt++) {
    const outcome = await postBatch(settings, batch, a.anchor);
    if (outcome.ok || !outcome.retry || attempt >= 3 || a.finished) return outcome;
    await new Promise((resolve) => setTimeout(resolve, [5_000, 15_000, 30_000][attempt]));
  }
}

async function openTab(source: SyncSource): Promise<{ tabId: number; opened: boolean }> {
  for (const pattern of REUSE[source]) {
    const [tab] = await browser.tabs.query({ url: pattern });
    if (tab?.id != null) {
      await browser.tabs.reload(tab.id);
      return { tabId: tab.id, opened: false };
    }
  }
  const tab = await browser.tabs.create({ url: START_URL[source], active: false });
  return { tabId: tab.id!, opened: true };
}

export async function startSync(source: SyncSource, mode: SyncMode): Promise<void> {
  if (active && !active.finished) {
    // Another run: say so for the one asked for, and leave the running one alone.
    broadcast({ ...createSyncRun(source, mode).progress('stopped'), stoppedReason: 'busy' });
    return;
  }
  const saved = mode === 'resume' ? (await savedBackfills().catch((): SavedBackfills => ({})))[source] : undefined;
  const start = saved ? resumeStart(saved) : undefined;
  const a: Active = {
    run: createSyncRun(source, mode, { positionBase: start?.positionBase ?? 0 }),
    tabId: null,
    openedTab: false,
    anchor: start?.anchor,
    sending: Promise.resolve(),
    finished: false,
    saidHello: false,
    pages: 0,
    ...(start ? { resumeCursor: start.cursor } : {}),
  };
  active = a;
  if (!isConfigured(await getSettings())) {
    await finish(a, 'not-configured');
    return;
  }
  if (mode === 'resume' && !start) {
    await finish(a, 'no-progress', NO_SAVED_CURSOR);
    return;
  }
  // A fresh full backfill starts from the top: forget an older one's place (it saves its own if it stops early).
  if (mode === 'full') await setSavedBackfill(source, () => undefined).catch(() => {});
  broadcast(a.run.progress('opening'));
  try {
    const { tabId, opened } = await openTab(source);
    a.tabId = tabId;
    a.openedTab = opened;
  } catch (err) {
    await finish(a, 'error', `Couldn’t open ${START_URL[source]}: ${String(err).slice(0, 120)}`);
    return;
  }
  touch(a);
  armFirstPage(a);
  a.keepAlive = setInterval(() => void browser.runtime.getPlatformInfo().catch(() => {}), KEEP_ALIVE_MS);
  const carryOn = mode === 'incremental' ? 'sync again to carry on' : 'Resume backfill to carry on';
  a.limit = setTimeout(() => void finish(a, 'no-progress', `Stopped after an hour; ${carryOn}.`), RUN_LIMIT_MS);
}

export function cancelSync(source: SyncSource): void {
  if (active && !active.finished && active.run.source === source) void finish(active, 'cancelled');
}

/** The sync tab was closed, or went somewhere that means you aren't signed in. */
export function watchSyncTabs(): void {
  browser.tabs.onRemoved.addListener((tabId) => {
    if (active && !active.finished && active.tabId === tabId) {
      active.openedTab = false;
      void finish(active, 'cancelled');
    }
  });
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (!active || active.finished || active.tabId !== tabId || !change.url) return;
    const url = new URL(change.url);
    const signIn =
      url.hostname === 'accounts.google.com' ||
      ((url.hostname === 'x.com' || url.hostname === 'twitter.com') && /^\/(i\/flow\/login|login)/.test(url.pathname)) ||
      (url.hostname.endsWith('pinterest.com') && /^\/(login|signup)/.test(url.pathname));
    if (signIn) void finish(active, 'login');
  });
}

/** A sync tab's driver. Only the run's own tab gets `go: true`. */
export async function handleSyncTabMessage(message: SyncTabMessage, sender: Browser.runtime.MessageSender): Promise<SyncTabReply> {
  const a = active;
  const mine = !!a && !a.finished && sender.tab?.id != null && sender.tab.id === a.tabId && a.run.source === message.site;
  if (!a || !mine) return { go: false };
  touch(a);
  if (message.type === 'sync-hello') {
    a.saidHello = true;
    // A new page load (Pinterest goes on to your pins) gets the full wait again.
    if (a.pages === 0) armFirstPage(a);
    broadcast(a.run.progress('scanning'));
    return a.resumeCursor ? { go: true, resumeCursor: a.resumeCursor } : { go: true };
  }
  if (message.type === 'sync-blocked') {
    if (message.expired === true && a.resumeCursor) {
      a.cursorExpired = true;
      await finish(a, 'no-progress', CURSOR_EXPIRED);
      return { go: false };
    }
    await finish(a, message.reason, typeof message.error === 'string' && message.error ? message.error.slice(0, 300) : undefined);
    return { go: false };
  }
  a.pages += 1;
  clearTimeout(a.firstPage);
  a.run.addPage(message.page);
  broadcast(a.run.progress('scanning'));
  if (a.run.capped && !message.page.end) {
    // The most one run walks: send what was read, then stop where a resume can carry on.
    const more = a.run.mode === 'incremental' ? 'sync again' : 'Resume backfill';
    void flush(a, true).then(() => finish(a, 'no-progress', `Stopped after ${MAX_RUN_ITEMS.toLocaleString('en-US')} items; ${more} to carry on.`));
    return { go: false };
  }
  if (a.run.listEnded || message.page.end) {
    // A note on why the list looked finished (YouTube's shape) goes to the Sync sheet.
    const note = typeof message.note === 'string' && message.note ? message.note.slice(0, 200) : undefined;
    void flush(a).then(() => finish(a, 'end', note));
    return { go: false };
  }
  void flush(a);
  return { go: !a.finished };
}
