import { describe, expect, it } from 'vitest';
import { parseAppMessage, parseExtensionMessage, parseResumable, SYNC_PROTOCOL, syncAppMessage } from './protocol';

const app = (fields: Record<string, unknown>) => ({ protocol: SYNC_PROTOCOL, direction: 'to-extension', id: 'req_1', ...fields });
const ext = (fields: Record<string, unknown>) => ({ protocol: SYNC_PROTOCOL, direction: 'to-app', ...fields });
const progress = { source: 'x', phase: 'scanning', mode: 'incremental', scanned: 40, inserted: 12, skipped: 28, stoppedReason: null };

describe('hypergarden-sync-v1 messages from the app', () => {
  it('accepts PING, START_SYNC (incremental by default) and CANCEL_SYNC', () => {
    expect(parseAppMessage(app({ type: 'PING' }))).toMatchObject({ type: 'PING', id: 'req_1' });
    expect(parseAppMessage(app({ type: 'START_SYNC', source: 'pinterest' }))).toMatchObject({ source: 'pinterest', mode: 'incremental' });
    expect(parseAppMessage(app({ type: 'START_SYNC', source: 'youtube', mode: 'full' }))).toMatchObject({ mode: 'full' });
    expect(parseAppMessage(app({ type: 'START_SYNC', source: 'x', mode: 'resume' }))).toMatchObject({ mode: 'resume' });
    expect(parseAppMessage(app({ type: 'CANCEL_SYNC', source: 'x' }))).toMatchObject({ type: 'CANCEL_SYNC', source: 'x' });
    expect(parseAppMessage(syncAppMessage('START_SYNC', { id: 'a', source: 'x', mode: 'full' }))).not.toBeNull();
  });

  it('refuses anything else: other protocols, its own direction, bad sources, modes and ids', () => {
    expect(parseAppMessage(null)).toBeNull();
    expect(parseAppMessage('PING')).toBeNull();
    expect(parseAppMessage({ ...app({ type: 'PING' }), protocol: 'hypergarden-sync-v2' })).toBeNull();
    expect(parseAppMessage({ ...app({ type: 'PING' }), direction: 'to-app' })).toBeNull();
    expect(parseAppMessage(app({ type: 'START_SYNC', source: 'instagram' }))).toBeNull();
    expect(parseAppMessage(app({ type: 'START_SYNC', source: 'x', mode: 'everything' }))).toBeNull();
    expect(parseAppMessage(app({ type: 'START_SYNC', source: 'x', id: '<script>' }))).toBeNull();
    expect(parseAppMessage(app({ type: 'DELETE_ALL', source: 'x' }))).toBeNull();
  });
});

describe('hypergarden-sync-v1 messages from the extension', () => {
  it('reads PONG with its running sync and last syncs', () => {
    const pong = parseExtensionMessage(
      ext({ type: 'PONG', id: 'req_1', version: '0.4.0', configured: true, running: progress, lastSync: { x: { at: '2026-12-01T10:00:00.000Z', inserted: 3, skipped: 20, stoppedReason: 'watermark' }, youtube: { at: 'nope' } } }),
    );
    expect(pong).toMatchObject({ type: 'PONG', configured: true, running: { source: 'x', scanned: 40 }, lastSync: { x: { inserted: 3 } } });
    expect(pong && pong.type === 'PONG' && pong.lastSync.youtube).toBeUndefined();
  });

  it('reads SYNC_PROGRESS and refuses malformed counts, phases and reasons', () => {
    expect(parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress }))).toMatchObject({ scanned: 40, inserted: 12, skipped: 28 });
    expect(parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress, phase: 'done', stoppedReason: 'end' }))).toMatchObject({ phase: 'done' });
    expect(parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress, scanned: -1 }))).toBeNull();
    expect(parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress, inserted: 1.5 }))).toBeNull();
    expect(parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress, phase: 'exploding' }))).toBeNull();
    expect(parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress, stoppedReason: 'bored' }))).toBeNull();
    expect(parseExtensionMessage(ext({ type: 'PONG', id: 'req_1', version: '0.4.0', configured: 'yes' }))).toBeNull();
    expect(parseExtensionMessage({ ...ext({ type: 'SYNC_PROGRESS', ...progress }), direction: 'to-extension' })).toBeNull();
  });

  it('caps an error message', () => {
    const msg = parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress, phase: 'error', stoppedReason: 'error', error: 'x'.repeat(1000) }));
    expect(msg && msg.type === 'SYNC_PROGRESS' && msg.error?.length).toBe(300);
  });
});

describe('resumable backfills', () => {
  const pong = { type: 'PONG', id: 'p1', version: '0.4.5', configured: true, running: null, lastSync: {} };

  it('reads them on PONG and a final SYNC_PROGRESS, keeping only when and how far', () => {
    const resumable = { x: { savedAt: '2026-12-18T20:00:00.000Z', scanned: 15493, cursor: 'INVENTED-CURSOR', anchor: { startedAt: 'x', orderBase: 1 } } };
    const p = parseExtensionMessage(ext({ ...pong, resumable }));
    expect(p).toMatchObject({ type: 'PONG', resumable: { x: { savedAt: '2026-12-18T20:00:00.000Z', scanned: 15493 } } });
    expect(JSON.stringify(p)).not.toMatch(/INVENTED-CURSOR|anchor|orderBase/);
    const done = parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress, mode: 'resume', phase: 'stopped', stoppedReason: 'no-progress', resumable }));
    expect(done).toMatchObject({ mode: 'resume', resumable: { x: { scanned: 15493 } } });
    expect(JSON.stringify(done)).not.toMatch(/INVENTED-CURSOR/);
  });

  it('leaves it out when the extension doesn’t say (older ones), and drops malformed rows', () => {
    expect(parseExtensionMessage(ext(pong))).not.toHaveProperty('resumable');
    expect(parseExtensionMessage(ext({ type: 'SYNC_PROGRESS', ...progress }))).not.toHaveProperty('resumable');
    expect(parseResumable({ x: { savedAt: 'not a date', scanned: 1 }, pinterest: { savedAt: '2026-12-18T20:00:00.000Z', scanned: -1 }, youtube: { savedAt: '2026-12-18T20:00:00.000Z', scanned: 1.5 }, instagram: { savedAt: '2026-12-18T20:00:00.000Z', scanned: 1 } })).toEqual({});
    expect(parseResumable({ youtube: { savedAt: '2026-12-18T20:00:00.000Z', scanned: 0 } })).toEqual({ youtube: { savedAt: '2026-12-18T20:00:00.000Z', scanned: 0 } });
    expect(parseResumable('x')).toEqual({});
    expect(parseResumable({ x: { savedAt: `2026-12-18T20:00:00.000Z${' '.repeat(40)}`, scanned: 1 } })).toEqual({});
  });
});
