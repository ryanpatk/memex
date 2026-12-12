import { useSyncExternalStore } from 'react';
import { OPEN_ALL_CONFIRM_OVER, deckLinkTitle, openableUrl } from '@memex/core';
import { openUrlInBackgroundTab, prefersBackgroundTabs } from './openUrlInBackgroundTab';

/*
 * Open all (docs/open-tabs.md): one shared way to open a set of links as
 * tabs, used by the deck page, filtered Cards (the selection bar and the
 * View panel), ⌘↵ in Go to, and the public share page.
 *
 * In ONE click handler, `window.open(url, '_blank')` is called for every
 * link in order, synchronously, and each call that returns null was blocked.
 * 'noopener' isn't passed as a feature: with it, window.open returns null
 * even when it worked, so blocking couldn't be told apart. Instead the new
 * window's opener is cut straight away. Only http(s) URLs are ever opened.
 *
 * All opened: a toast. Some blocked (most browsers allow one pop-up per
 * click): the launch sheet lists the rest, and Enter (each press a fresh
 * click) opens the next. More than OPEN_ALL_CONFIRM_OVER asks first, in the
 * sheet, whose button is itself a fresh click.
 *
 * On a computer the launch sheet opens each link in a tab behind this one
 * (memex stays in front, so Enter, Enter, Enter works), and the one tab the
 * browser let through is closed again first so the list starts from the
 * top: measured in Chrome (docs/open-tabs.md), a tab opened in front and
 * then left makes the browser forget the tabs that page opened, so every
 * later tab would land right after memex and the deck would end up
 * back to front. On a phone each opens in front, as a phone does.
 */

export interface OpenableLink {
  url: string;
  title?: string | null;
}

export type OpenWindow = (url: string, target: string) => Window | null;

/**
 * Which way round to call window.open so the tabs end up in the deck's order.
 * Measured on 2026-12-12 (docs/open-tabs.md): Chrome puts each tab a page
 * opens in one click after the ones before it, so first to last. Safari on a
 * Mac couldn't be driven here; 'reverse' is kept for a browser that turns out
 * to put each tab next to the page.
 */
export const openOrder = (): 'forward' | 'reverse' => 'forward';

/** One tab, its opener cut. False when the browser blocked it. */
export const openOne = (url: string, open: OpenWindow = (u, t) => window.open(u, t)): boolean => {
  const safe = openableUrl(url);
  if (!safe) return false;
  const opened = open(safe, '_blank');
  if (!opened) return false;
  try {
    opened.opener = null;
  } catch {
    // Already elsewhere: nothing to cut
  }
  return true;
};

export interface OpenAllResult {
  /** The links that can be opened at all (http/https), in order. */
  links: OpenableLink[];
  opened: OpenableLink[];
  blocked: OpenableLink[];
  /** The tabs that opened, to close again if the rest are going through the sheet. */
  windows: Window[];
}

/** One link in a tab behind this one (a computer), from a key press or click. */
export const openBehind = (url: string): boolean => {
  const safe = openableUrl(url);
  if (!safe) return false;
  openUrlInBackgroundTab(safe);
  return true;
};

/**
 * Calls window.open for every openable link, synchronously, in an order that
 * leaves the tabs in `links` order, and says which were blocked (in `links`
 * order). Call it inside the click or key handler.
 */
export const openEvery = (links: readonly OpenableLink[], open?: OpenWindow, order = openOrder()): OpenAllResult => {
  const openable = links.filter((link) => openableUrl(link.url));
  const tried = order === 'reverse' ? [...openable].reverse() : openable;
  const worked = new Set<OpenableLink>();
  const windows: Window[] = [];
  const opener: OpenWindow = (url, target) => {
    const w = (open ?? ((u, t) => window.open(u, t)))(url, target);
    if (w) windows.push(w);
    return w;
  };
  for (const link of tried) if (openOne(link.url, opener)) worked.add(link);
  return { links: openable, opened: openable.filter((link) => worked.has(link)), blocked: openable.filter((link) => !worked.has(link)), windows };
};

/* ---------- The launch sheet's state ---------- */

export type LaunchState =
  | { phase: 'idle' }
  | { phase: 'confirm'; name: string; links: OpenableLink[]; onOpened?: () => void }
  | {
      phase: 'launch';
      name: string;
      links: OpenableLink[];
      opened: number;
      remaining: OpenableLink[];
      done: OpenableLink[];
      /** Each opens behind memex (a computer); else in front (a phone). */
      behind: boolean;
    };

let state: LaunchState = { phase: 'idle' };
const listeners = new Set<() => void>();
const set = (next: LaunchState) => {
  state = next;
  listeners.forEach((listener) => listener());
};

export const launchStore = {
  get: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  close: () => set({ phase: 'idle' }),
  set,
};

export const useLaunchState = () => useSyncExternalStore(launchStore.subscribe, launchStore.get, launchStore.get);

/** What to say when everything opened (the page's own toast). */
export type Say = (message: string) => void;

export interface OpenAllOptions {
  /** The deck's or view's name, for the sheet. */
  name: string;
  say: Say;
  /** Something opened (a deck's last_opened_at). */
  onOpened?: () => void;
  open?: OpenWindow;
  /** The user already confirmed (the sheet's own button). */
  confirmed?: boolean;
  /** The launch sheet opens tabs behind memex (default: on a computer). */
  behind?: boolean;
}

const tabs = (n: number) => `${n} tab${n === 1 ? '' : 's'}`;

/** Open every link now, or ask first when there are more than OPEN_ALL_CONFIRM_OVER. Call it inside the click or key handler. */
export const openAll = (links: readonly OpenableLink[], { name, say, onOpened, open, confirmed = false, behind = prefersBackgroundTabs() }: OpenAllOptions) => {
  const openable = links.filter((link) => openableUrl(link.url));
  if (!openable.length) {
    say('Nothing here can be opened as a tab.');
    return;
  }
  if (openable.length > OPEN_ALL_CONFIRM_OVER && !confirmed) {
    set({ phase: 'confirm', name, links: openable, onOpened });
    return;
  }
  const result = openEvery(openable, open);
  if (result.opened.length) onOpened?.();
  if (!result.blocked.length) {
    set({ phase: 'idle' });
    say(`Opened ${tabs(result.opened.length)}.`);
    return;
  }
  if (behind) {
    // Start the list from the top, behind memex, so the tabs end up in order
    result.windows.forEach((w) => {
      try {
        w.close();
      } catch {
        // Gone already
      }
    });
    set({ phase: 'launch', name, links: openable, opened: 0, remaining: openable, done: [], behind });
    return;
  }
  set({ phase: 'launch', name, links: openable, opened: result.opened.length, remaining: result.blocked, done: result.opened, behind });
};

/** The launch sheet's Enter, tap or Skip: the next link opened (or skipped) and taken off the list. */
export const launchNext = (link: OpenableLink, { skip = false, open }: { skip?: boolean; open?: OpenWindow } = {}): boolean => {
  if (state.phase !== 'launch') return false;
  const worked = skip ? false : state.behind ? openBehind(link.url) : openOne(link.url, open);
  if (!skip && !worked) return false;
  set({
    ...state,
    opened: state.opened + (worked ? 1 : 0),
    remaining: state.remaining.filter((other) => other !== link),
    done: worked ? [...state.done, link] : state.done,
  });
  return worked;
};

export const launchTitle = (link: OpenableLink) => deckLinkTitle({ url: link.url, title: link.title ?? null });

/* ---------- The one-time tip ---------- */

const TIP_KEY = 'memex.openAll.tipDismissed';

export const tipDismissed = (): boolean => {
  try {
    return localStorage.getItem(TIP_KEY) === '1';
  } catch {
    return false;
  }
};

export const dismissTip = () => {
  try {
    localStorage.setItem(TIP_KEY, '1');
  } catch {
    // Storage unavailable (a private window): it'll show again next time
  }
};
