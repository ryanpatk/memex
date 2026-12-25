/*
 * Golden transcripts for memexd's Go port of the agent tools
 * (backend/internal/agent). The real TypeScript read and write services run
 * over the in-memory stores with synthetic data, a fixed clock and fixed ids;
 * every tool answer (or error) is kept in
 * backend/internal/agent/testdata/vectors.json, which the Go tests replay
 * against the Go memory stores and require to be byte-identical as JSON.
 *
 * `npm test` fails when the file no longer matches what the TypeScript says.
 * Regenerate with
 *   UPDATE_GO_VECTORS=1 npx vitest run packages/core/src/agent/goVectors.test.ts
 * then make the Go tests pass again: `cd backend && go test ./internal/agent/`.
 *
 * save_link runs over a small fake capture service (dedupe on the exact URL,
 * ids 00000000-0000-4000-9000-<n>), the same one the Go test uses
 * (agent.MemoryCapturer): the capture rules themselves have their own vectors
 * (../capture/goVectors.test.ts).
 */
import { describe, expect, it } from 'vitest';
import type { CaptureInput, CaptureService } from '../capture';
import { createMemoryAgentStore } from './memoryStore';
import { createMemoryAgentWriteStore } from './memoryWriteStore';
import { createAgentReadService } from './service';
import { AgentInputError, AgentNotFoundError, type AgentItemType, type AgentRecord } from './types';
import { createAgentWriteService, fingerprint, writeRef } from './writes';
import type { EditableItem } from './writeTypes';

const env = ((globalThis as { process?: { env: Record<string, string | undefined>; cwd(): string } }).process ?? {
  env: {},
  cwd: () => '.',
}) as { env: Record<string, string | undefined>; cwd(): string };

const READ_NOW = '2026-11-01T12:00:00.000Z';
const WRITE_NOW = '2026-11-01T12:00:30.000Z';
const SPACE_A = '5aaaaaaa-0000-4000-8000-000000000001';
const SPACE_B = '5aaaaaaa-0000-4000-8000-000000000002';
const SPACE_EMPTY = '5aaaaaaa-0000-4000-8000-000000000003';
const MISSING = '5aaaaaaa-0000-4000-8000-0000000000ff';
const CLIENT = '[test] Vector Bot';
const TOKEN = '7ccccccc-0000-4000-8000-000000000001';

// ── read data ──────────────────────────────────────────────────────────────

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (day: number, hour: number, minute = 0) =>
  `2026-10-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000000Z`;

function readItems(): AgentRecord[] {
  let seq = 0;
  const rec = (type: AgentItemType, created: string, patch: Partial<AgentRecord> = {}): AgentRecord => ({
    type,
    id: uuid(++seq),
    created_at: created,
    updated_at: created,
    title: null,
    text: null,
    space_ids: [],
    tag_names: [],
    ...patch,
  });
  const items: AgentRecord[] = [
    rec('link', at(1, 9), {
      title: 'Kyoto ryokan list &amp; notes',
      url: 'https://example.com/kyoto',
      text: 'Places to stay &mdash; quiet ones',
      space_ids: [SPACE_A],
      tag_names: ['travel', 'japan'],
      preview_image_url: 'https://img.example.com/kyoto.jpg',
      excerpt: 'A list of ryokans near the river, with prices &amp; notes.',
      content_meta: { kind: 'page', source: 'page' },
      lists: ['bookmarked'],
      source_id: null,
      captured_by: 'extension',
      captured_client: 'Chrome',
    }),
    rec('link', at(2, 3), {
      url: 'https://x.com/someone/status/1800000000000000000',
      source: 'x',
      source_id: '1800000000000000000',
      excerpt: 'Kyoto in autumn is the best thing. ' + 'Really. '.repeat(250),
      content_meta: {
        kind: 'x-post',
        source: 'fxtwitter',
        author: { name: 'Some One', handle: '@someone', avatar: 'https://pbs.twimg.com/profile_images/1/a.jpg' },
        quoted: { text: 'Quoted kyoto words', author_name: 'Other', author_handle: 'other_one' },
      },
    }),
    rec('note', at(2, 3), { text: '# Kyoto plan\n\nDay one: **temples**.\n\n![map of kyoto](https://img.example.com/map.png)', space_ids: [SPACE_A] }),
    rec('task', at(3, 23, 30), { title: 'Book Kyoto train', is_done: false, due_date: '2026-10-20', space_ids: [SPACE_A], text: 'Window seat' }),
    rec('jot', at(3, 23, 30), { text: 'kyoto feels right', space_ids: [SPACE_A] }),
    rec('jot', at(4, 1), { text: 'unrelated thought\nwith a second line' }),
    rec('link', at(5, 12), { title: 'Pin board', url: 'https://www.pinterest.com/pin/123456/', source: 'pinterest', space_ids: [SPACE_B], preview_image_url: ' https://i.pinimg.example.com/p.jpg ' }),
    rec('link', at(6, 12), { title: '  ', url: 'https://www.youtube.com/watch?v=abcdefghijk', source: null, space_ids: [SPACE_B] }),
    rec('link', at(6, 13), { title: null, url: null }),
    rec('note', at(7, 8), { title: 'Long note', text: 'Kyoto '.repeat(4000), tag_names: Array.from({ length: 25 }, (_, i) => `tag${i}`) }),
    rec('task', at(8, 8), { title: 'Done thing', is_done: true, due_date: null, space_ids: [SPACE_B] }),
    rec('jot', at(9, 8), { text: '![a](https://img.example.com/1.png) and ![](https://img.example.com/2.png) ![b](ftp://nope/3.png)', space_ids: [SPACE_B] }),
    rec('note', at(10, 8), { title: 'Untitled?', text: '', space_ids: [SPACE_B] }),
  ];
  // Many small jots for paging (same space, two per hour, some sharing a time).
  for (let i = 0; i < 30; i++) {
    items.push(rec('jot', at(11 + Math.floor(i / 6), 6 + (i % 6), i % 2 ? 0 : 30), { text: `[test] paging jot ${i} kyoto`, space_ids: [SPACE_B] }));
  }
  for (let i = 0; i < 6; i++) {
    items.push(rec('link', at(20, 10), { title: `Same time ${i}`, url: `https://example.org/same/${i}`, space_ids: [SPACE_A] }));
  }
  items.push(rec('link', at(31, 23, 59), { title: 'Late October', url: 'https://example.net/late', source: 'web' }));
  return items;
}

const SPACES = [
  { id: SPACE_A, name: 'Kyoto trip', created_at: at(1, 0) },
  { id: SPACE_B, name: 'kitchen', created_at: at(1, 0) },
  { id: SPACE_EMPTY, name: 'Empty', created_at: at(1, 0) },
];

type Step = { tool: string; args: Record<string, unknown>; op?: undefined } | { op: string; [k: string]: unknown };

const PREV = '$prev';

const READ_STEPS: Step[] = [
  { tool: 'search', args: { query: 'kyoto' } },
  { tool: 'search', args: { query: 'kyoto', limit: 3 } },
  { tool: 'search', args: { query: 'kyoto', limit: 3, cursor: PREV } },
  { tool: 'search', args: { query: 'kyoto', limit: 3, cursor: PREV } },
  { tool: 'search', args: { query: 'KYOTO train' } },
  { tool: 'search', args: { query: 'kyoto', source: 'x' } },
  { tool: 'search', args: { query: 'kyoto', source: 'web', types: ['note'] } },
  { tool: 'search', args: { query: 'same', source: 'web', limit: 2 } },
  { tool: 'search', args: { query: 'same', source: 'web', limit: 2, cursor: PREV } },
  { tool: 'search', args: { query: 'kyoto', types: ['note', 'link'] } },
  { tool: 'search', args: { query: 'kyoto', types: [] } },
  { tool: 'search', args: { query: 'kyoto', space_id: SPACE_A.toUpperCase() } },
  { tool: 'search', args: { query: 'kyoto', from: '2026-10-03', to: '2026-10-03' } },
  { tool: 'search', args: { query: 'kyoto', from: '2026-10-04', to: '2026-10-04', timezone: 'America/New_York' } },
  { tool: 'search', args: { query: 'kyoto', from: '2026-10-04', to: '2026-10-04', timezone: '+05:30' } },
  { tool: 'search', args: { query: 'pin', limit: 50.0 } },
  { tool: 'search', args: { query: 'pin', limit: 500 } },
  { tool: 'search', args: { query: 42 } },
  { tool: 'search', args: {} },
  { tool: 'search', args: { query: '  - ' } },
  { tool: 'search', args: { query: 'kyoto', limit: 0 } },
  { tool: 'search', args: { query: 'kyoto', limit: 1.5 } },
  { tool: 'search', args: { query: 'kyoto', limit: '3' } },
  { tool: 'search', args: { query: 'kyoto', cursor: 'not-a-cursor' } },
  { tool: 'search', args: { query: 'kyoto', timezone: 'Mars/Olympus' } },
  { tool: 'search', args: { query: 'kyoto', types: ['link', 'photo'] } },
  { tool: 'search', args: { query: 'kyoto', source: 'tiktok' } },
  { tool: 'search', args: { query: 'kyoto', from: '2026-10-05', to: '2026-10-01' } },
  { tool: 'search', args: { query: 'kyoto', from: '2026-13-01' } },
  { tool: 'search', args: { query: 'kyoto', space_id: MISSING } },
  { tool: 'search', args: { query: 'kyoto', space_id: 'nope' } },

  { tool: 'get_item', args: { type: 'link', id: uuid(1) } },
  { tool: 'get_item', args: { type: 'link', id: uuid(2) } },
  { tool: 'get_item', args: { type: 'note', id: uuid(3).toUpperCase() } },
  { tool: 'get_item', args: { type: 'task', id: uuid(4) } },
  { tool: 'get_item', args: { type: 'jot', id: uuid(6) } },
  { tool: 'get_item', args: { type: 'link', id: uuid(8) } },
  { tool: 'get_item', args: { type: 'link', id: uuid(9) } },
  { tool: 'get_item', args: { type: 'note', id: uuid(10) } },
  { tool: 'get_item', args: { type: 'note', id: uuid(13) } },
  { tool: 'get_item', args: { type: 'note', id: uuid(1) } },
  { tool: 'get_item', args: { type: 'photo', id: uuid(1) } },
  { tool: 'get_item', args: { type: 'link', id: 'x' } },

  { tool: 'get_journal', args: { from: '2026-10-02', to: '2026-10-04' } },
  { tool: 'get_journal', args: { from: '2026-10-03', timezone: 'America/New_York' } },
  { tool: 'get_journal', args: { from: '2026-10-04', timezone: 'Asia/Tokyo', types: ['jot'] } },
  { tool: 'get_journal', args: { from: '2026-10-11', to: '2026-10-15', limit: 7, space_id: SPACE_B } },
  { tool: 'get_journal', args: { from: '2026-10-11', to: '2026-10-15', limit: 7, space_id: SPACE_B, cursor: PREV } },
  { tool: 'get_journal', args: { from: '2026-10-01', to: '2026-12-31' } },
  { tool: 'get_journal', args: { from: '2026-10-01', to: '2027-01-02' } },
  { tool: 'get_journal', args: {} },
  { tool: 'get_journal', args: { from: '2026-10-05', to: '2026-10-04' } },
  { tool: 'get_journal', args: { from: '2026-10-05', limit: 101 } },

  { tool: 'list_spaces', args: {} },

  { tool: 'space_overview', args: { space_id: SPACE_A } },
  { tool: 'space_overview', args: { space_id: SPACE_B, limit: 4 } },
  { tool: 'space_overview', args: { space_id: SPACE_B, limit: 4, cursor: PREV } },
  { tool: 'space_overview', args: { space_id: SPACE_EMPTY } },
  { tool: 'space_overview', args: {} },
  { tool: 'space_overview', args: { space_id: MISSING } },
  { tool: 'space_overview', args: { space_id: SPACE_A, limit: 26 } },

  { tool: 'get_images', args: { type: 'link', id: uuid(1) } },
  { tool: 'get_images', args: { type: 'note', id: uuid(3) } },
  { tool: 'get_images', args: { type: 'jot', id: uuid(12) } },
  { tool: 'get_images', args: { type: 'jot', id: uuid(6) } },
  { tool: 'get_images', args: { space_id: SPACE_A } },
  { tool: 'get_images', args: { space_id: SPACE_B, limit: 1 } },
  { tool: 'get_images', args: { space_id: SPACE_B, limit: 1, cursor: PREV } },
  { tool: 'get_images', args: {} },
  { tool: 'get_images', args: { type: 'link', id: uuid(1), space_id: SPACE_A } },
  { tool: 'get_images', args: { type: 'link', id: uuid(1), cursor: 'abc' } },
  { tool: 'get_images', args: { type: 'link', id: MISSING } },

  { tool: 'timeline_stats', args: {} },
  { tool: 'timeline_stats', args: { from: '2026-10-01', to: '2026-10-31', timezone: 'America/Los_Angeles' } },
  { tool: 'timeline_stats', args: { from: '2026-10-01', to: '2026-10-31', bucket: 'week' } },
  { tool: 'timeline_stats', args: { from: '2026-01-01', to: '2026-12-31' } },
  { tool: 'timeline_stats', args: { from: '2025-01-01', to: '2026-12-31' } },
  { tool: 'timeline_stats', args: { from: '2026-10-01', to: '2026-10-31', space_id: SPACE_B, bucket: 'month' } },
  { tool: 'timeline_stats', args: { from: '2024-01-01', to: '2026-12-31' } },
  { tool: 'timeline_stats', args: { from: '2025-01-01', to: '2026-12-31', bucket: 'day' } },
  { tool: 'timeline_stats', args: { bucket: 'year' } },
  { tool: 'timeline_stats', args: { from: '2026-11-05' } },
];

// ── write data ─────────────────────────────────────────────────────────────

const OWN_NOTE = '6bbbbbbb-0000-4000-8000-000000000002';
const USER_NOTE = '6bbbbbbb-0000-4000-8000-000000000001';
const OTHER_CLIENT_NOTE = '6bbbbbbb-0000-4000-8000-000000000003';
const USER_TASK = '6bbbbbbb-0000-4000-8000-000000000004';
const USER_LINK = '6bbbbbbb-0000-4000-8000-000000000005';
const FILED_LINK = '6bbbbbbb-0000-4000-8000-000000000006';
const USER_LINK_URL = 'https://example.com/user-link';
const FILED_LINK_URL = 'https://example.com/filed-link';

const editable = (patch: Partial<EditableItem> & Pick<EditableItem, 'type' | 'id'>): EditableItem => ({
  title: null,
  text: null,
  captured_by: null,
  captured_client: null,
  updated_at: '2026-10-30T10:00:00.000000+00:00',
  space_ids: [],
  ...patch,
});

const WRITE_ITEMS: EditableItem[] = [
  editable({ type: 'note', id: USER_NOTE, title: 'User plan', text: '# Plan\n\nStep one.' }),
  editable({ type: 'note', id: OWN_NOTE, title: 'Project log', text: 'Day 1: started.\n\n\n  ', captured_by: 'agent', captured_client: CLIENT }),
  editable({ type: 'note', id: OTHER_CLIENT_NOTE, title: 'Other bot log', text: 'x', captured_by: 'agent', captured_client: '[test] Other Bot' }),
  editable({ type: 'task', id: USER_TASK, title: 'Ship it', text: null, is_done: false, due_date: '2026-11-10' }),
  editable({ type: 'link', id: USER_LINK, title: 'User link', text: 'why I saved it' }),
  editable({ type: 'link', id: FILED_LINK, title: 'Filed link', space_ids: [SPACE_A] }),
];

const WRITE_SPACES = [
  { id: SPACE_A, name: 'Kyoto trip' },
  { id: SPACE_B, name: 'kitchen' },
];

const SEED_LINKS = [
  { id: USER_LINK, url: USER_LINK_URL, title: 'User link', created_at: '2026-10-01T00:00:00.000Z' },
  { id: FILED_LINK, url: FILED_LINK_URL, title: 'Filed link', created_at: '2026-10-02T00:00:00.000Z' },
];

const KEY_ARGS = { text: '[test] keyed jot', idempotency_key: 'key-00000001' };
const STALE_ARGS = { text: '[test] stale jot', idempotency_key: 'stale-key-1' };
const RUNNING_ARGS = { text: '[test] running jot', idempotency_key: 'running-key-1' };

const WRITE_STEPS: Step[] = [
  { tool: 'add_jot', args: { text: '  [test] decided\r\non a plan\u0007  ', space_id: SPACE_A } },
  { tool: 'add_jot', args: { text: '[test] no space' } },
  { tool: 'add_jot', args: { text: '   ' } },
  { tool: 'add_jot', args: {} },
  { tool: 'add_jot', args: { text: 'x'.repeat(4001) } },
  { tool: 'add_jot', args: { text: '[test] bad space', space_id: MISSING } },
  { tool: 'add_jot', args: { text: '[test] bad space id', space_id: 'nope' } },
  { tool: 'add_jot', args: { text: '[test] empty space', space_id: '' } },
  { tool: 'add_jot', args: KEY_ARGS },
  { tool: 'add_jot', args: { idempotency_key: 'key-00000001', text: '[test] keyed jot' } },
  { tool: 'add_jot', args: { text: '[test] other', idempotency_key: 'key-00000001' } },
  { tool: 'create_note', args: { text: '[test] other', idempotency_key: 'key-00000001' } },
  { tool: 'add_jot', args: { text: '[test] k', idempotency_key: 'short' } },
  { tool: 'add_jot', args: { text: '[test] k', idempotency_key: 'has space here' } },
  { tool: 'add_jot', args: { text: '[test] k', idempotency_key: 12345678 } },
  { tool: 'add_jot', args: { text: '[test] k', idempotency_key: '' } },
  { op: 'setKey', key: 'stale-key-1', key_tool: 'add_jot', fingerprint: fingerprint('add_jot', STALE_ARGS), created_at: '2026-11-01T11:00:00.000Z' },
  { tool: 'add_jot', args: STALE_ARGS },
  { op: 'setKey', key: 'running-key-1', key_tool: 'add_jot', fingerprint: fingerprint('add_jot', RUNNING_ARGS), created_at: '2026-11-01T12:00:00.000Z' },
  { tool: 'add_jot', args: RUNNING_ARGS },
  { tool: 'add_jot', args: { text: '', idempotency_key: 'fails-then-free' } },
  { tool: 'add_jot', args: { text: '[test] now ok', idempotency_key: 'fails-then-free' } },

  { tool: 'create_note', args: { title: '[test] memex\n  project ', body: '## Decisions\r\n- one', space_id: SPACE_A } },
  { tool: 'create_note', args: { title: '[test] no body' } },
  { tool: 'create_note', args: { title: '[test] body null', body: null } },
  { tool: 'create_note', args: { title: '[test] body number', body: 5 } },
  { tool: 'create_note', args: { title: 't'.repeat(301) } },
  { op: 'failFileItem', value: true },
  { tool: 'create_note', args: { title: '[test] filing fails', space_id: SPACE_B } },
  { tool: 'create_task', args: { text: '[test] filing fails too', space_id: SPACE_B } },
  { tool: 'save_link', args: { url: 'https://example.com/new-fail', space_id: SPACE_B } },
  { op: 'failFileItem', value: false },

  { tool: 'create_task', args: { text: '[test] write docs', detail: 'all of them', due_date: '2026-11-20', space_id: SPACE_A } },
  { tool: 'create_task', args: { text: '[test] no date', due_date: '' } },
  { tool: 'create_task', args: { text: '[test] bad date', due_date: '2026-02-30x' } },
  { tool: 'create_task', args: { text: '[test] bad date 2', due_date: '20 Nov' } },
  { tool: 'create_task', args: { text: '[test] long detail', detail: 'd'.repeat(5001) } },

  { tool: 'save_link', args: { url: '  https://example.com/new-1  ', title: ' [test] New\n link ', note: 'for later' } },
  { tool: 'save_link', args: { url: 'https://example.com/new-2', space_id: SPACE_A } },
  { tool: 'save_link', args: { url: 'https://example.com/new-1', space_id: SPACE_B } },
  { tool: 'save_link', args: { url: 'https://example.com/new-1', space_id: SPACE_B } },
  { tool: 'save_link', args: { url: USER_LINK_URL } },
  { tool: 'save_link', args: { url: USER_LINK_URL, space_id: SPACE_B, note: 'n'.repeat(600) } },
  { tool: 'save_link', args: { url: USER_LINK_URL, space_id: SPACE_B } },
  { tool: 'save_link', args: { url: FILED_LINK_URL, space_id: SPACE_A } },
  { tool: 'save_link', args: { url: 'ftp://example.com/x' } },
  { tool: 'save_link', args: { url: 'not a url' } },
  { tool: 'save_link', args: { url: 42 } },
  { tool: 'save_link', args: {} },
  { tool: 'save_link', args: { url: 'https://example.com/x', title: 5 } },
  { tool: 'save_link', args: { url: 'https://example.com/x', space_id: MISSING } },
  { tool: 'save_link', args: { url: 'https://example.com/keyed', idempotency_key: 'link-key-01' } },
  { tool: 'save_link', args: { url: 'https://example.com/keyed', idempotency_key: 'link-key-01' } },

  { tool: 'append_to_note', args: { note_id: OWN_NOTE, text: '[test] Day 2: kept going.' } },
  { tool: 'append_to_note', args: { note_id: OWN_NOTE.toUpperCase(), text: '[test] Day 3.' } },
  { tool: 'append_to_note', args: { note_id: USER_NOTE, text: '[test] A suggestion.', reason: 'helps' } },
  { tool: 'append_to_note', args: { note_id: OTHER_CLIENT_NOTE, text: '[test] Not mine.' } },
  { op: 'touchNoteBeforeWrite', id: OWN_NOTE, body: 'User rewrote it.', updated_at: '2026-11-01T12:00:10.000Z' },
  { tool: 'append_to_note', args: { note_id: OWN_NOTE, text: '[test] After the edit.' } },
  { tool: 'append_to_note', args: { note_id: MISSING, text: '[test] nowhere' } },
  { tool: 'append_to_note', args: { note_id: 'bad', text: '[test] nowhere' } },
  { tool: 'append_to_note', args: { note_id: OWN_NOTE, text: '' } },
  { tool: 'append_to_note', args: { note_id: OWN_NOTE, text: 'a'.repeat(20001) } },
  { tool: 'append_to_note', args: { note_id: OWN_NOTE, text: '[test] keyed append', idempotency_key: 'append-key-1' } },
  { tool: 'append_to_note', args: { note_id: OWN_NOTE, text: '[test] keyed append', idempotency_key: 'append-key-1' } },

  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'file', space_id: SPACE_A, reason: 'belongs there' } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'file', space_id: SPACE_A } },
  { tool: 'propose_change', args: { type: 'link', id: FILED_LINK, action: 'file', space_id: SPACE_A } },
  { tool: 'propose_change', args: { type: 'task', id: USER_TASK, action: 'edit', changes: { done: true, due_date: null, title: ' Ship  it ', text: 'detail\r\nhere' } } },
  { tool: 'propose_change', args: { type: 'task', id: USER_TASK, action: 'edit', changes: { due_date: '2026-11-10', done: false } } },
  { tool: 'propose_change', args: { type: 'task', id: USER_TASK, action: 'edit', changes: { due_date: 'soon' } } },
  { tool: 'propose_change', args: { type: 'task', id: USER_TASK, action: 'edit', changes: { due_date: '' } } },
  { tool: 'propose_change', args: { type: 'task', id: USER_TASK, action: 'edit', changes: { done: 'yes' } } },
  { tool: 'propose_change', args: { type: 'note', id: USER_NOTE, action: 'edit', changes: { text: 5 } } },
  { tool: 'propose_change', args: { type: 'note', id: USER_NOTE, action: 'edit', changes: { done: true, foo: 1 } } },
  { tool: 'propose_change', args: { type: 'note', id: USER_NOTE, action: 'edit', changes: { title: '' } } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'edit', changes: { title: 'Renamed link', text: 'new why' }, reason: 'clearer' } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'edit' } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'edit', changes: [] } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'edit', changes: { title: 'x' }, space_id: SPACE_A } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'file', changes: {} } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'file' } },
  { tool: 'propose_change', args: { type: 'link', id: USER_LINK, action: 'delete' } },
  { tool: 'propose_change', args: { type: 'jot', id: USER_LINK, action: 'file', space_id: SPACE_A } },
  { tool: 'propose_change', args: { type: 'note', id: MISSING, action: 'file', space_id: SPACE_A } },
  { tool: 'propose_change', args: { type: 'note', id: MISSING, action: 'edit', changes: { title: 'x' } } },
  { tool: 'propose_change', args: { type: 'note', id: USER_NOTE, action: 'file', space_id: SPACE_B, idempotency_key: 'prop-key-01' } },
  { tool: 'propose_change', args: { type: 'note', id: USER_NOTE, action: 'file', space_id: SPACE_B, idempotency_key: 'prop-key-01' } },
  { op: 'fillProposals', count: 50 },
  { tool: 'propose_change', args: { type: 'task', id: USER_TASK, action: 'file', space_id: SPACE_B } },
  { tool: 'append_to_note', args: { note_id: USER_NOTE, text: '[test] too many' } },
];

// ── running them ───────────────────────────────────────────────────────────

const failure = (err: unknown) => ({
  error: err instanceof AgentInputError ? 'input' : err instanceof AgentNotFoundError ? 'not_found' : 'internal',
  message: err instanceof Error ? err.message : String(err),
});

function withPrev(args: Record<string, unknown>, prev: unknown): Record<string, unknown> {
  if (args.cursor !== PREV) return args;
  return { ...args, cursor: (prev as { next_cursor?: unknown } | undefined)?.next_cursor ?? null };
}

async function readTranscript() {
  const store = createMemoryAgentStore({ items: readItems(), spaces: SPACES });
  let prev: unknown;
  const out: unknown[] = [];
  for (const step of READ_STEPS) {
    if ('op' in step) continue;
    // A fresh service per call, as memex-api builds one per request.
    const svc = createAgentReadService(store, { now: () => new Date(READ_NOW) });
    const tools: Record<string, (a: never) => Promise<unknown>> = {
      search: svc.search,
      get_item: svc.getItem,
      get_journal: svc.getJournal,
      list_spaces: svc.listSpaces,
      space_overview: svc.spaceOverview,
      get_images: svc.getImages,
      timeline_stats: svc.timelineStats,
    };
    const args = withPrev(step.args, prev);
    try {
      const result = await tools[step.tool](args as never);
      prev = result;
      out.push({ tool: step.tool, args, result });
    } catch (err) {
      out.push({ tool: step.tool, args, ...failure(err) });
    }
  }
  return out;
}

async function writeTranscript() {
  const store = createMemoryAgentWriteStore({ spaces: WRITE_SPACES, items: WRITE_ITEMS });
  // The fake capture service (agent.MemoryCapturer in Go).
  const links = SEED_LINKS.map((l) => ({ ...l }));
  let n = 0;
  const capture = {
    async capture(input: CaptureInput) {
      const found = links.find((l) => l.url === input.url);
      if (found) return { link: found, duplicate: true };
      n += 1;
      const link = {
        id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`,
        url: input.url,
        title: input.title,
        created_at: new Date(Date.parse('2026-11-01T12:00:00.000Z') + n * 1000).toISOString(),
      };
      links.push(link as (typeof links)[number]);
      store.state.items.push(
        editable({ type: 'link', id: link.id, title: input.title, text: input.description, captured_by: 'agent', captured_client: input.client, updated_at: link.created_at }),
      );
      return { link, duplicate: false };
    },
  } as unknown as CaptureService;
  const writes = createAgentWriteService(store, { writer: { clientName: CLIENT, tokenId: TOKEN }, capture, now: () => new Date(WRITE_NOW) });
  const tools: Record<string, (a: never) => Promise<unknown>> = {
    add_jot: writes.addJot,
    create_note: writes.createNote,
    create_task: writes.createTask,
    save_link: writes.saveLink,
    append_to_note: writes.appendToNote,
    propose_change: writes.proposeChange,
  };
  const realFileItem = store.fileItem;
  const out: unknown[] = [];
  for (const step of WRITE_STEPS) {
    if ('op' in step) {
      out.push(step);
      if (step.op === 'setKey') {
        store.state.keys.set(`${CLIENT}\u0000${step.key as string}`, {
          tool: step.key_tool as string,
          fingerprint: step.fingerprint as string,
          result: null,
          created_at: step.created_at as string,
        });
      } else if (step.op === 'failFileItem') {
        store.fileItem = step.value
          ? async () => {
              throw new Error('fileItem: failed');
            }
          : realFileItem;
      } else if (step.op === 'touchNoteBeforeWrite') {
        store.beforeNextNoteWrite = () => {
          const note = store.state.items.find((i) => i.type === 'note' && i.id === step.id)!;
          note.text = step.body as string;
          note.updated_at = step.updated_at as string;
        };
      } else if (step.op === 'fillProposals') {
        for (let i = 0; i < (step.count as number); i++) {
          store.state.proposals.push({
            token_id: TOKEN,
            client_name: CLIENT,
            kind: 'edit',
            item_type: 'note',
            item_id: USER_NOTE,
            space_id: null,
            changes: {},
            reason: null,
            base_updated_at: null,
            id: `00000000-0000-4000-a000-${String(i).padStart(12, '0')}`,
            created_at: WRITE_NOW,
            status: 'pending',
          });
        }
      }
      continue;
    }
    try {
      const result = await tools[step.tool](step.args as never);
      out.push({ tool: step.tool, args: step.args, result, ref: writeRef(result) });
    } catch (err) {
      out.push({ tool: step.tool, args: step.args, ...failure(err) });
    }
  }
  const state = {
    items: store.state.items,
    proposals: store.state.proposals.filter((p) => !p.id.startsWith('00000000-0000-4000-a000-')),
  };
  return { steps: out, state };
}

async function vectors() {
  return {
    read: { now: READ_NOW, spaces: SPACES, items: readItems(), steps: await readTranscript() },
    write: {
      now: WRITE_NOW,
      client: CLIENT,
      token_id: TOKEN,
      spaces: WRITE_SPACES,
      items: WRITE_ITEMS,
      seed_links: SEED_LINKS,
      ...(await writeTranscript()),
    },
  };
}

describe('Go agent vectors', () => {
  it('backend/internal/agent/testdata/vectors.json matches the TypeScript', async () => {
    const fresh = JSON.parse(JSON.stringify(await vectors()));
    const fsName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsName)) as {
      readFileSync(path: string, encoding: string): string;
      writeFileSync(path: string, data: string): void;
      mkdirSync(path: string, opts: { recursive: boolean }): void;
    };
    const dir = `${env.cwd()}/backend/internal/agent/testdata`;
    const path = `${dir}/vectors.json`;
    if (env.env.UPDATE_GO_VECTORS === '1') {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path, `${JSON.stringify(fresh, null, 1)}\n`);
      return;
    }
    const stored = JSON.parse(fs.readFileSync(path, 'utf8'));
    expect(stored).toEqual(fresh);
  });
});
