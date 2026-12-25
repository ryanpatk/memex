import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAppMessage, SYNC_PROTOCOL, SYNC_SOURCES, type SyncAppMessage, type SyncProgress, type SyncSource } from '@memex/core';
import { cancelExtensionSync, extensionSyncSnapshot, pingExtension, requestExtensionSync, resetExtensionSync, startExtensionSync } from '../../data/extensionSync';
import { INITIAL_SYNC_STATE, reduceSync, rowStatus, type SyncState } from '../../utils/extensionSync';
import { notices } from '../../utils/notices';
import { SyncKey, SyncKeys } from './SyncButtons';

/*
 * The top bar's sync keys. The node test environment has no DOM: the keys are
 * rendered to markup, their presses go through the real store
 * (data/extensionSync.ts), and an invented extension answers on a stand-in
 * window. check-everything.mjs → sync presses the real thing in a browser.
 */
const ORIGIN = 'http://localhost';
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

let sent: SyncAppMessage[];
let said: string[];
let listener: ((event: unknown) => void) | undefined;
let quiet: () => void;
/** What the invented extension does with a message; null is no extension. */
let extension: ((message: SyncAppMessage) => void) | null;

const reply = (message: object) => listener?.({ source: window, origin: ORIGIN, data: { protocol: SYNC_PROTOCOL, direction: 'to-app', ...message } });
const pong = (id: string, more: object = {}) => reply({ type: 'PONG', id, version: '0.4.7', configured: true, running: null, lastSync: {}, ...more });
const progress = (source: SyncSource, more: Partial<SyncProgress> = {}) =>
  reply({ type: 'SYNC_PROGRESS', source, mode: 'incremental', phase: 'scanning', scanned: 0, inserted: 0, skipped: 0, stoppedReason: null, ...more });
const starts = () => sent.filter((m) => m.type === 'START_SYNC');
const connected = (message: SyncAppMessage) => {
  if (message.type === 'PING') pong(message.id);
};

const markup = (state: SyncState = extensionSyncSnapshot(), more: { asking?: SyncSource; done?: SyncSource } = {}) =>
  renderToStaticMarkup(createElement(SyncKeys, { state, onPress: () => {}, ...more }));
const key = (source: SyncSource, html = markup()) => html.match(new RegExp(`<button[^>]*data-source="${source}"[^>]*>`))?.[0] ?? '';

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  said = [];
  extension = connected;
  const fake = {
    location: { origin: ORIGIN },
    addEventListener: (_: string, fn: (event: unknown) => void) => { listener = fn; },
    removeEventListener: () => { listener = undefined; },
    postMessage: (data: unknown) => {
      const message = parseAppMessage(data);
      if (!message) throw new Error('not a hypergarden-sync-v1 message');
      sent.push(message);
      extension?.(message);
    },
  };
  vi.stubGlobal('window', fake);
  resetExtensionSync();
  quiet = notices.subscribe((message) => said.push(message));
});
afterEach(() => {
  resetExtensionSync();
  quiet();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the sync keys', () => {
  it('are three named buttons in a named group, each with its own mark hidden from screen readers', () => {
    const html = markup();
    expect(html).toContain('role="group" aria-label="Sync"');
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.match(/<svg[^>]*aria-hidden="true"/g)).toHaveLength(3);
    expect(new Set(html.match(/ d="[^"]+"/g)).size).toBe(3);
    for (const [source, name] of [['x', 'Sync X bookmarks'], ['pinterest', 'Sync Pinterest pins'], ['youtube', 'Sync YouTube likes']] as const) {
      expect(key(source)).toContain(`aria-label="${name}" title="${name}"`);
      expect(key(source)).toContain('type="button"');
      expect(key(source)).not.toMatch(/aria-busy|disabled/);
    }
  });

  it('say which one is syncing, hold the others, and tick when done', () => {
    pingExtension();
    progress('pinterest', { scanned: 40 });
    expect(key('pinterest')).toMatch(/data-status="syncing" aria-label="Syncing Pinterest pins…".*aria-busy="true" aria-disabled="true"/);
    expect(key('x')).toMatch(/data-status="waiting" aria-label="Sync X bookmarks \(after Pinterest pins\)".*aria-disabled="true"/);
    expect(key('x')).not.toContain('aria-busy');
    // Still focusable, so a press can say why
    expect(markup()).not.toMatch(/ disabled=/);
    progress('pinterest', { phase: 'done', stoppedReason: 'watermark', scanned: 40, skipped: 40 });
    expect(key('pinterest', markup(undefined, { done: 'pinterest' }))).toContain('aria-label="Pinterest pins synced"');
    expect(key('pinterest')).toContain('data-status="idle"');
  });

  it('show as busy while the extension is being looked for', () => {
    expect(key('x', markup(INITIAL_SYNC_STATE, { asking: 'x' }))).toContain('aria-busy="true"');
    expect(key('youtube', markup(INITIAL_SYNC_STATE, { asking: 'x' }))).toContain('aria-disabled="true"');
  });

  it('each hand their own platform to the press', () => {
    const onPress = vi.fn();
    for (const source of SYNC_SOURCES) {
      const button = SyncKey({ source, status: 'idle', label: '', onPress }) as ReactElement<{ onClick: () => void }>;
      button.props.onClick();
    }
    expect(onPress.mock.calls.map(([source]) => source)).toEqual(['x', 'pinterest', 'youtube']);
  });

  it('are in the top bar beside the light/dark key, and not on a phone', () => {
    const bar = read('./CardsTopBar.tsx');
    expect(bar).toMatch(/\{!phone && <SyncButtons onSetUp=\{\(\) => setSettings\('sync'\)\} \/>\}\s*<ThemeButton \/>/);
    expect(bar).toContain('const phone = usePhone();');
    expect(read('../../utils/phone.ts')).toContain(`PHONE_QUERY = '(max-width: 760px)'`);
  });
});

describe('a press', () => {
  it.each(SYNC_SOURCES)('starts an incremental sync of %s, and a toast says how it ended', async (source) => {
    pingExtension();
    expect(await requestExtensionSync(source)).toBe('started');
    expect(starts()).toMatchObject([{ source, mode: 'incremental' }]);
    // On screen before the extension says a word
    expect(key(source)).toContain('aria-busy="true"');
    progress(source, { phase: 'opening' });
    expect(said).toEqual([]);
    progress(source, { phase: 'done', stoppedReason: 'watermark', scanned: 24, inserted: 4, skipped: 20 });
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/ synced · Added 4 · Already saved 20$/);
  });

  it('waits for the extension to answer first when it hasn’t yet', async () => {
    expect(extensionSyncSnapshot().presence).toBe('detecting');
    expect(await requestExtensionSync('x')).toBe('started');
    expect(sent.map((m) => m.type)).toEqual(['PING', 'START_SYNC']);
  });

  it('never starts a second run: it says what is going', async () => {
    pingExtension();
    await requestExtensionSync('x');
    expect(await requestExtensionSync('x')).toBe('busy');
    expect(await requestExtensionSync('youtube')).toBe('busy');
    expect(starts()).toHaveLength(1);
    expect(said[0]).toMatch(/^X bookmarks: Starting…/);
    expect(said[1]).toBe('X bookmarks are syncing. YouTube likes can sync when that’s done.');
  });

  it('with no extension asks for setup rather than doing nothing', async () => {
    extension = null;
    const answer = requestExtensionSync('x');
    await vi.advanceTimersByTimeAsync(1500);
    expect(await answer).toBe('setup');
    expect(starts()).toHaveLength(0);
  });

  it('with no access token in the extension asks for setup too', async () => {
    extension = (message) => { if (message.type === 'PING') pong(message.id, { configured: false }); };
    expect(await requestExtensionSync('pinterest')).toBe('setup');
    expect(starts()).toHaveLength(0);
  });

  it('an extension that went away since is found out, said, and nothing stays stuck', async () => {
    pingExtension();
    extension = null;
    expect(await requestExtensionSync('x')).toBe('started');
    await vi.advanceTimersByTimeAsync(4000);
    expect(said).toEqual(['X bookmarks didn’t sync: the extension stopped answering. Reload this page, then try again.']);
    expect(extensionSyncSnapshot()).toMatchObject({ presence: 'absent', runs: {} });
  });

  it('a slow extension that has the run when asked keeps it', async () => {
    pingExtension();
    extension = null;
    await requestExtensionSync('x');
    // An answer from before the run was asked for doesn’t end it
    pong('older');
    expect(key('x')).toContain('aria-busy="true"');
    extension = (message) => {
      if (message.type === 'PING') pong(message.id, { running: { source: 'x', mode: 'incremental', phase: 'opening', scanned: 0, inserted: 0, skipped: 0, stoppedReason: null } });
    };
    await vi.advanceTimersByTimeAsync(10_000);
    expect(key('x')).toContain('aria-busy="true"');
    expect(said).toEqual([]);
  });

  it('a run that fails says why', async () => {
    pingExtension();
    await requestExtensionSync('x');
    progress('x', { phase: 'stopped', stoppedReason: 'login' });
    expect(said).toEqual(['X bookmarks: Sign in on the site in this browser, then sync again.']);
  });
});

describe('the keys and Settings → Sync', () => {
  it('read one store: a run started in Settings shows on the keys, and blocks them', async () => {
    pingExtension();
    expect(startExtensionSync('youtube', 'full')).toBe(true);
    expect(rowStatus(extensionSyncSnapshot(), 'youtube')).toBe('syncing');
    expect(key('youtube')).toContain('data-status="syncing"');
    expect(await requestExtensionSync('x')).toBe('busy');
    expect(starts()).toMatchObject([{ source: 'youtube', mode: 'full' }]);
    // Its own row says how it ended; no toast for a run the keys didn't start
    said = [];
    progress('youtube', { mode: 'full', phase: 'done', stoppedReason: 'end', scanned: 3, inserted: 3 });
    expect(said).toEqual([]);
    expect(key('youtube')).toContain('data-status="idle"');
  });

  it('a run started from the keys shows in Settings, which can’t start another but can cancel it', async () => {
    pingExtension();
    await requestExtensionSync('x');
    expect(SYNC_SOURCES.map((source) => rowStatus(extensionSyncSnapshot(), source))).toEqual(['syncing', 'waiting', 'waiting']);
    expect(startExtensionSync('pinterest', 'incremental')).toBe(false);
    cancelExtensionSync('x');
    expect(sent[sent.length - 1]).toMatchObject({ type: 'CANCEL_SYNC', source: 'x' });
    progress('x', { phase: 'stopped', stoppedReason: 'cancelled' });
    expect(said).toEqual(['X bookmarks: Cancelled.']);
    expect(rowStatus(extensionSyncSnapshot(), 'pinterest')).toBe('ready');
  });

  it('a busy refusal ends a run that was only asked for, never the one that is going', () => {
    let state = reduceSync(INITIAL_SYNC_STATE, { type: 'start', source: 'x', mode: 'incremental' });
    const busy = { protocol: SYNC_PROTOCOL, direction: 'to-app', type: 'SYNC_PROGRESS', source: 'x', mode: 'incremental', phase: 'stopped', scanned: 0, inserted: 0, skipped: 0, stoppedReason: 'busy' } as const;
    expect(reduceSync(state, { type: 'message', message: busy }).runs.x?.phase).toBe('stopped');
    state = reduceSync(state, { type: 'message', message: { ...busy, phase: 'scanning', stoppedReason: null } });
    expect(reduceSync(state, { type: 'message', message: busy }).runs.x?.phase).toBe('scanning');
  });
});
