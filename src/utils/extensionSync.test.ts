import { describe, expect, it } from 'vitest';
import { SYNC_PROTOCOL, type SyncExtensionMessage, type SyncProgress } from '@memex/core';
import { countsLine, INITIAL_SYNC_STATE, reasonLine, reduceSync, resumeAriaLabel, resumeLabel, rowStatus, stoppedLine, type SyncState } from './extensionSync';

const pong = (configured: boolean, running: SyncProgress | null = null): SyncExtensionMessage => ({
  protocol: SYNC_PROTOCOL,
  direction: 'to-app',
  type: 'PONG',
  id: 'a',
  version: '0.4.0',
  configured,
  running,
  lastSync: {},
});
const progress = (fields: Partial<SyncProgress>): SyncExtensionMessage => ({
  protocol: SYNC_PROTOCOL,
  direction: 'to-app',
  type: 'SYNC_PROGRESS',
  source: 'x',
  mode: 'incremental',
  phase: 'scanning',
  scanned: 0,
  inserted: 0,
  skipped: 0,
  stoppedReason: null,
  ...fields,
});
const run = (events: Parameters<typeof reduceSync>[1][], from: SyncState = INITIAL_SYNC_STATE) => events.reduce(reduceSync, from);

describe('Sync sheet states', () => {
  it('extension absent (or a phone): every platform disabled', () => {
    const state = run([{ type: 'ping' }, { type: 'timeout' }]);
    expect(state.presence).toBe('absent');
    expect(rowStatus(state, 'x')).toBe('disabled');
    expect(rowStatus(INITIAL_SYNC_STATE, 'youtube')).toBe('disabled'); // still asking
  });

  it('installed without an access token: asks for one', () => {
    const state = run([{ type: 'ping' }, { type: 'message', message: pong(false) }, { type: 'timeout' }]);
    expect(state.presence).toBe('unconfigured');
    expect(rowStatus(state, 'pinterest')).toBe('needs-token');
  });

  it('connected: ready; syncing one platform makes the others wait', () => {
    let state = run([{ type: 'ping' }, { type: 'message', message: pong(true) }]);
    expect(rowStatus(state, 'x')).toBe('ready');
    state = reduceSync(state, { type: 'message', message: progress({ scanned: 40, inserted: 12, skipped: 28 }) });
    expect(rowStatus(state, 'x')).toBe('syncing');
    expect(rowStatus(state, 'youtube')).toBe('waiting');
    expect(countsLine(state.runs.x!)).toBe('Scanned 40 · Added 12 · Already saved 28');
  });

  it('a finished run frees the others and becomes the last sync', () => {
    const state = run([
      { type: 'message', message: pong(true) },
      { type: 'message', message: progress({ scanned: 60 }) },
      { type: 'message', message: progress({ phase: 'done', stoppedReason: 'watermark', scanned: 60, inserted: 3, skipped: 57 }) },
    ]);
    expect(rowStatus(state, 'youtube')).toBe('ready');
    expect(state.last.x).toMatchObject({ inserted: 3, skipped: 57, stoppedReason: 'watermark' });
    expect(reasonLine('watermark')).toMatch(/Caught up/);
  });

  it('a specific message from the extension replaces the generic reason; an error follows it', () => {
    expect(reasonLine('no-progress', 'Open x.com/i/bookmarks in a tab, then click Sync again.')).toBe('Open x.com/i/bookmarks in a tab, then click Sync again.');
    expect(reasonLine('no-progress')).toMatch(/stopped loading/);
    expect(reasonLine('error', 'HTTP 500')).toBe('Something went wrong. HTTP 500');
    expect(reasonLine(null, 'x')).toBe('');
  });

  it('a run the extension forgot (it restarted) no longer blocks', () => {
    const state = run([{ type: 'message', message: pong(true) }, { type: 'message', message: progress({}) }, { type: 'message', message: pong(true, null) }]);
    expect(rowStatus(state, 'pinterest')).toBe('ready');
  });

  it('a sync refused for want of a token flips to asking for one', () => {
    const state = run([{ type: 'message', message: pong(true) }, { type: 'message', message: progress({ phase: 'stopped', stoppedReason: 'not-configured' }) }]);
    expect(state.presence).toBe('unconfigured');
  });

  it('a stopped run shows the extension’s message, even on end, and an empty end says so', () => {
    const base = { mode: 'full', scanned: 0, inserted: 0, skipped: 0 } as const;
    expect(stoppedLine({ ...base, source: 'x', phase: 'scanning', stoppedReason: null })).toBeNull();
    expect(stoppedLine({ ...base, source: 'x', phase: 'done', stoppedReason: 'end' })).toMatch(/^X sent no bookmarks\./);
    expect(stoppedLine({ ...base, source: 'pinterest', phase: 'done', stoppedReason: 'end', error: 'Invented note.' })).toMatch(/^Invented note\. Pinterest sent no saved pins/);
    expect(stoppedLine({ ...base, source: 'youtube', phase: 'done', stoppedReason: 'end', scanned: 300, inserted: 300 })).toBeNull();
    expect(stoppedLine({ ...base, source: 'youtube', phase: 'done', stoppedReason: 'watermark', scanned: 40, skipped: 40 })).toBeNull();
    expect(stoppedLine({ ...base, source: 'youtube', phase: 'done', stoppedReason: 'end', scanned: 3, inserted: 3, error: 'Invented note.' })).toBe(`Invented note. ${countsLine({ scanned: 3, inserted: 3, skipped: 0 })}`);
    expect(stoppedLine({ ...base, source: 'x', phase: 'stopped', stoppedReason: 'no-progress', error: 'The X tab never connected.' })).toBe('The X tab never connected.');
    expect(stoppedLine({ ...base, source: 'x', phase: 'stopped', stoppedReason: 'login' })).toMatch(/Sign in/);
  });
});

describe('resumable backfills on the Sync sheet', () => {
  const saved = { savedAt: '2026-12-18T20:00:00.000Z', scanned: 15493 };

  it('come from PONG, and a run’s final progress updates them at once', () => {
    let state = run([{ type: 'message', message: { ...(pong(true) as Extract<SyncExtensionMessage, { type: 'PONG' }>), resumable: { x: saved } } }]);
    expect(state.resumable).toEqual({ x: saved });
    // A progress message that doesn't say leaves them alone.
    state = reduceSync(state, { type: 'message', message: progress({ mode: 'resume' }) });
    expect(state.resumable).toEqual({ x: saved });
    // The resumed run reached the end: the extension forgot it, and so does the sheet.
    state = reduceSync(state, { type: 'message', message: { ...(progress({ mode: 'resume', phase: 'done', stoppedReason: 'end', scanned: 300 }) as Extract<SyncExtensionMessage, { type: 'SYNC_PROGRESS' }>), resumable: {} } });
    expect(state.resumable).toEqual({});
    // A full backfill stopped early: now it can be resumed.
    const later = { savedAt: '2026-12-18T21:00:00.000Z', scanned: 4000 };
    state = reduceSync(state, { type: 'message', message: { ...(progress({ source: 'pinterest', mode: 'full', phase: 'stopped', stoppedReason: 'no-progress', scanned: 4000 }) as Extract<SyncExtensionMessage, { type: 'SYNC_PROGRESS' }>), resumable: { pinterest: later } } });
    expect(state.resumable).toEqual({ pinterest: later });
    // An older extension's PONG (no resumable) means none.
    expect(reduceSync(state, { type: 'message', message: pong(true) }).resumable).toEqual({});
  });

  it('labels the Resume button with how far it got', () => {
    expect(resumeLabel(saved)).toBe(`Resume from ${new Intl.NumberFormat().format(15493)}`);
    expect(resumeAriaLabel('X bookmarks', saved)).toBe(`Resume the X bookmarks backfill from ${new Intl.NumberFormat().format(15493)} scanned`);
  });
});
