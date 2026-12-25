/*
 * Worker parity: the real memex-api Worker (this folder's `fetch`) and memexd
 * (backend/, the Go port) answer the same request scripts, step by step,
 * against two databases seeded with the same synthetic fixtures and tokens.
 * Each answer (status, the headers clients read, the body) and, at the end,
 * the rows both left behind must match once generated values are replaced
 * by placeholders in order of first appearance: new ids, generated tokens,
 * and timestamps from this run (their format is kept: `Z` or `+00:00`, and
 * the digits after a `Z` timestamp's seconds). What has no defined order is
 * put in one first: the answers of an MCP batch by JSON-RPC id, audit rows by
 * their content.
 *
 * Runs only under backend/scripts/worker_parity.sh, which starts Postgres,
 * PostgREST, a stub scraper and memexd and passes the WP_* variables; in a
 * plain `npm test` it is skipped. The Worker's own network calls are routed
 * here: /rest/v1 to PostgREST, /auth/v1/user answered by checking the JWT
 * with the run's secret (what Supabase Auth would say), the scraper to the
 * stub. Every value is synthetic.
 */
import { execFile } from 'node:child_process';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';

const E = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const enabled = Boolean(E.WP_API_URL);

const SUPABASE = 'https://supabase.parity.test';
const ORIGIN = 'https://api.parity.test';
const HAND_DECK = 'ae000000-0000-4000-8000-000000000001';
const SMART_DECK = 'ae000000-0000-4000-8000-000000000002';
const B_DECK = 'be000000-0000-4000-8000-000000000001';
const SPACE_WORK = 'a4000000-0000-4000-8000-000000000001';
const SPACE_B = 'b4000000-0000-4000-8000-000000000001';
const TAG_READING = 'a3000000-0000-4000-8000-000000000001';
const TAG_B = 'b3000000-0000-4000-8000-000000000001';
const LINK_A1 = 'a1000000-0000-4000-8000-000000000001';
const LINK_A3 = 'a1000000-0000-4000-8000-000000000003';
const LINK_B1 = 'b1000000-0000-4000-8000-000000000001';
const NOTE_A1 = 'a6000000-0000-4000-8000-000000000001';
const TASK_A1 = 'a8000000-0000-4000-8000-000000000001';

/** Seeded secrets by name (the names stand in for them in compared text). */
const SECRETS = ['MX_A', 'MX_B', 'MXA_READ', 'MXA_RW', 'MXA_REVOKED', 'MXA_EXPIRED', 'MXA_B', 'MXD_HAND', 'MXD_SMART', 'MXD_REVOKED', 'MXD_EXPIRED', 'MXD_B', 'JWT_A', 'JWT_B'] as const;
type Secret = (typeof SECRETS)[number];
const secret = (name: Secret) => E[`WP_${name}`] ?? '';

// ── the two sides ──────────────────────────────────────────────────────────

type Side = 'w' | 'g';
type Vars = Record<string, string>;
interface Answer {
  status: number;
  headers: Record<string, string>;
  text: string;
}

const realFetch = globalThis.fetch;
const pending: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext;
const env = (): Env => ({ SUPABASE_URL: SUPABASE, SUPABASE_SERVICE_KEY: E.WP_SERVICE_KEY ?? '', SCRAPER_URL: E.WP_SCRAPER_URL ?? '' });

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** What Supabase Auth's GET /auth/v1/user says for a bearer token: checked here with the run's HS256 secret. */
function authUser(header: string | null): Response {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  const parts = m?.[1].split('.') ?? [];
  if (parts.length === 3) {
    const sig = Buffer.from(b64url(createHmac('sha256', E.WP_JWT_SECRET ?? '').update(`${parts[0]}.${parts[1]}`).digest()));
    const given = Buffer.from(parts[2]);
    if (sig.length === given.length && timingSafeEqual(sig, given)) {
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as { sub?: string; exp?: number; aud?: string };
      if (claims.sub && claims.aud === 'authenticated' && (claims.exp ?? 0) * 1000 > Date.now()) {
        return new Response(JSON.stringify({ id: claims.sub, aud: 'authenticated', role: 'authenticated' }), { status: 200 });
      }
    }
  }
  return new Response(JSON.stringify({ code: 401, msg: 'invalid JWT' }), { status: 401 });
}

/** The Worker's outbound fetch: PostgREST, the auth check, the stub scraper. */
async function routedFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin === SUPABASE) {
    if (url.pathname === '/auth/v1/user') {
      const h = new Headers(input instanceof Request ? input.headers : init?.headers);
      return authUser(h.get('Authorization'));
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const target = `${E.WP_POSTGREST_URL}${url.pathname.slice('/rest/v1'.length)}${url.search}`;
      const res = await (input instanceof Request ? realFetch(new Request(target, input)) : realFetch(target, init));
      if (res.status >= 400) console.warn(`PostgREST ${init?.method ?? 'GET'} ${url.pathname} → ${res.status} ${await res.clone().text()}`);
      return res;
    }
    throw new Error(`unrouted Supabase call ${url.pathname}`);
  }
  if (E.WP_SCRAPER_URL && url.origin === new URL(E.WP_SCRAPER_URL).origin) return realFetch(input, init);
  throw new Error(`unexpected outbound fetch to ${url.origin}`);
}

const PICKED_HEADERS = [
  'content-type',
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-max-age',
  'access-control-expose-headers',
  'cache-control',
  'retry-after',
  'allow',
  'www-authenticate',
  'x-robots-tag',
  'referrer-policy',
];
const pick = (h: Headers) => Object.fromEntries(PICKED_HEADERS.flatMap((k) => (h.has(k) ? [[k, h.get(k)!]] : [])));

interface Req {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: string;
}

async function drainWorker() {
  while (pending.length) await Promise.allSettled(pending.splice(0));
}

async function callWorker(r: Req): Promise<Answer> {
  const res = await worker.fetch(new Request(`${ORIGIN}${r.path}`, { method: r.method, headers: r.headers, body: r.body }), env(), ctx);
  const text = await res.text();
  await drainWorker();
  return { status: res.status, headers: pick(res.headers), text };
}

async function callGo(r: Req): Promise<Answer> {
  const res = await realFetch(`${E.WP_API_URL}${r.path}`, { method: r.method, headers: r.headers, body: r.body });
  const text = await res.text();
  return { status: res.status, headers: pick(res.headers), text };
}

// ── the databases ──────────────────────────────────────────────────────────

function sql(side: Side, query: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const psql = execFile(
      'docker',
      ['exec', '-i', E.WP_PG_CONTAINER ?? '', 'psql', '-U', 'postgres', '-d', side === 'w' ? 'memex_w' : 'memex_g', '-At', '-v', 'ON_ERROR_STOP=1'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout.trim())),
    );
    psql.stdin?.end(query);
  });
}

/** Everything that happens after an answer (page reads, audit rows, token touches), as counts. */
const SETTLE = `SELECT json_build_object(
  'pending', (SELECT count(*) FROM public.links WHERE content_status = 'pending'),
  'content', (SELECT count(*) FROM public.links WHERE content_status IS NOT NULL),
  'audit', (SELECT count(*) FROM public.mcp_audit_log),
  'agent_touched', (SELECT count(*) FROM public.agent_tokens WHERE last_used_at IS NOT NULL),
  'api_touched', (SELECT count(*) FROM public.api_tokens WHERE last_used_at IS NOT NULL),
  'viewed', (SELECT count(*) FROM public.deck_shares WHERE last_viewed_at IS NOT NULL),
  'keys', (SELECT count(*) FROM public.agent_write_keys WHERE result IS NOT NULL))::text`;

/** Audit rows memexd wrote that the Worker (known bug) didn't: their count, and their ids for the final comparison. */
let auditOffset = 0;
const extraAuditIds: string[] = [];

/** Far longer than any after-effect takes (retries are 100 ms apart, worker_parity.sh), so only a real difference runs it out. */
const SETTLE_MS = 30_000;

/** memexd does some of that on River or after replying: wait until its database says what the Worker's does. */
async function settle(): Promise<string | null> {
  // The Worker's own after-effects are already awaited (drainWorker), so its counts are final
  const [worker, first] = await Promise.all([sql('w', SETTLE), sql('g', SETTLE)]);
  const want = JSON.parse(worker) as Record<string, number>;
  want.audit += auditOffset;
  let got = first;
  for (const until = Date.now() + SETTLE_MS; Date.now() < until; ) {
    if (JSON.stringify(JSON.parse(got)) === JSON.stringify(want)) return null;
    await new Promise((r) => setTimeout(r, 100));
    got = await sql('g', SETTLE);
  }
  return `after-effects differ: worker ${JSON.stringify(want)} (audit + ${auditOffset} known), memexd ${got}`;
}

// ── normalising ────────────────────────────────────────────────────────────

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TOKEN_RE = /mx[ad]?_[A-Za-z0-9_-]{43}/g;
const TS_RE = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(?::?\d{2})?)?/g;
const RUN_STARTED = Date.now();

/** Placeholders for one side, numbered by first appearance over the whole run. */
class Normaliser {
  private ids = new Map<string, string>();
  private tokens = new Map<string, string>();
  constructor() {
    for (const name of SECRETS) if (secret(name)) this.tokens.set(secret(name), `<${name}>`);
  }
  text(s: string): string {
    return s
      .replace(TOKEN_RE, (t) => this.place(this.tokens, t, 'token'))
      .replace(UUID_RE, (id) => (/-0000-4000-8000-/.test(id) ? id : this.place(this.ids, id.toLowerCase(), 'id')))
      .replace(TS_RE, (ts, frac: string | undefined, zone: string | undefined) => {
        const at = Date.parse(ts.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
        // A fixture's past date is kept; anything from this run on (now, an expiry N days out) is the run's.
        if (Number.isNaN(at) || at < RUN_STARTED - 60_000) return ts;
        const days = Math.round((at - RUN_STARTED) / 86_400_000);
        const when = days ? `now+${days}d` : 'now';
        return zone === 'Z' ? `<${when}.${frac ? frac.length - 1 : 0}Z>` : `<${when}${zone ?? ''}>`;
      });
  }
  private place(map: Map<string, string>, v: string, kind: string) {
    let p = map.get(v);
    if (!p) map.set(v, (p = `<${kind}#${map.size + 1}>`));
    return p;
  }
}
const norm: Record<Side, Normaliser> = { w: new Normaliser(), g: new Normaliser() };

/** JSON inside JSON (an MCP tool's text) and SSE frames, opened up so differences point at a field. */
function deep(v: unknown): unknown {
  if (typeof v === 'string') {
    if (v.startsWith('event:') || v.startsWith('data:')) {
      return v
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => deep(l.slice(5).trim()));
    }
    if (/^\s*[[{]/.test(v)) {
      try {
        return deep(JSON.parse(v));
      } catch {
        return v;
      }
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(deep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as object).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, deep(x)]));
  return v;
}

/** An order for JSON-RPC ids: numbers by value, then strings, then none (a notification, an unreadable request). */
function byRpcId(a: unknown, b: unknown): number {
  const key = (m: unknown): [number, number, string] => {
    const id = (m as { id?: unknown } | null)?.id;
    return typeof id === 'number' ? [0, id, ''] : typeof id === 'string' ? [1, 0, id] : [2, 0, ''];
  };
  const [x, y] = [key(a), key(b)];
  return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
}

/**
 * A batch's answers in id order. JSON-RPC lets a server answer a batch in any
 * order, and the Worker sends each answer as its tool finishes. Done before
 * normalising, whose placeholders are numbered by first appearance.
 */
function batchById(text: string): string {
  const parsed = (s: string): unknown => {
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  };
  const isRpc = (m: unknown) => (m as { jsonrpc?: unknown } | null | undefined)?.jsonrpc === '2.0';
  if (/^(event|data):/.test(text)) {
    const frames = text.split('\n\n').filter((f) => f.trim());
    const messages = frames.map((frame) => ({ frame, message: parsed(frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n')) }));
    if (messages.length < 2 || !messages.every((m) => isRpc(m.message))) return text;
    return messages.sort((a, b) => byRpcId(a.message, b.message)).map((m) => `${m.frame}\n\n`).join('');
  }
  if (!text.startsWith('[')) return text;
  const list = parsed(text);
  return Array.isArray(list) && list.every(isRpc) ? JSON.stringify([...list].sort(byRpcId)) : text;
}

function shape(side: Side, a: Answer) {
  return deep({ status: a.status, headers: a.headers, body: norm[side].text(batchById(a.text)) }) as Record<string, unknown>;
}

const cut = (v: unknown) => {
  const s = JSON.stringify(v) ?? 'undefined';
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
};
/** Where two values differ, at most `max` places. */
function differences(a: unknown, b: unknown, path = '', out: string[] = [], max = 6): string[] {
  if (out.length >= max) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const k of keys) differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out, max);
    return out;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${path || '.'}: worker ${cut(a)} · memexd ${cut(b)}`);
  return out;
}

// ── the scripts ────────────────────────────────────────────────────────────

interface Step {
  name: string;
  method?: string;
  path: string | ((v: Vars) => string);
  /** A seeded secret's name, a literal Authorization value, or none. */
  auth?: Secret | { raw: string };
  /** Or a token this side made in an earlier step (a key of its Vars). */
  authVar?: string;
  headers?: Record<string, string>;
  body?: unknown | ((v: Vars) => unknown);
  raw?: string;
  /** Keep values from this side's answer for later steps. */
  save?: (text: string, v: Vars) => void;
  /**
   * A known, explained difference in what happens after the answer: memexd
   * writes `extraAudit` more mcp_audit_log rows than the Worker. The answers
   * are still compared; those rows are left out of the final row comparison.
   */
  known?: { why: string; extraAudit: number };
}

const mcp = (id: number, method: string, params?: unknown) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
const tool = (id: number, name: string, args: unknown = {}) => mcp(id, 'tools/call', { name, arguments: args });
const MCP_HEADERS = { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' };
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const firstNewId = (text: string) => [...text.matchAll(UUID_RE)].map((m) => m[0]).find((id) => !/-0000-4000-8000-/.test(id)) ?? '00000000-0000-4000-8000-000000000000';
const json = (text: string) => JSON.parse(text) as { data?: Record<string, unknown> & { link?: { id: string }; token?: string } };

const API: Step[] = [
  { name: 'preflight', method: 'OPTIONS', path: '/api/capture', headers: { Origin: 'https://ext.example.test', 'Access-Control-Request-Method': 'POST' } },
  { name: 'no token', path: '/api/tags' },
  { name: 'malformed token', path: '/api/tags', auth: { raw: 'Bearer mx_short' } },
  { name: 'unknown token', path: '/api/tags', auth: { raw: `Bearer mx_${'Z'.repeat(43)}` } },
  { name: 'share without token', method: 'POST', path: '/api/share', headers: JSON_HEADERS, body: { url: 'https://example.test/x' } },
  { name: 'tags A', path: '/api/tags', auth: 'MX_A' },
  { name: 'tags B', path: '/api/tags', auth: 'MX_B' },
  { name: 'spaces A', path: '/api/spaces', auth: 'MX_A' },
  { name: 'lookup saved', path: `/api/lookup?url=${encodeURIComponent('https://example.test/a/1')}`, auth: 'MX_A' },
  { name: 'lookup saved, other spelling', path: `/api/lookup?url=${encodeURIComponent('HTTPS://EXAMPLE.test/a/3/')}`, auth: 'MX_A' },
  { name: 'lookup B cannot see A', path: `/api/lookup?url=${encodeURIComponent('https://example.test/a/1')}`, auth: 'MX_B' },
  { name: 'lookup invalid', path: '/api/lookup?url=ftp://x', auth: 'MX_A' },
  { name: 'lookup missing', path: '/api/lookup', auth: 'MX_A' },
  { name: 'unknown route', path: '/api/nope', auth: 'MX_A' },
  { name: 'wrong method', path: '/api/capture', auth: 'MX_A' },
  { name: 'capture bad json', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, raw: '{nope' },
  { name: 'capture javascript url', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'javascript:alert(1)' } },
  { name: 'capture bad space id', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/new/0', spaceId: 'nope' } },
  { name: 'capture into B space', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/new/0', spaceId: SPACE_B } },
  { name: 'capture with B tag', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/new/0', tagIds: [TAG_B] } },
  { name: 'capture bad capturedBy', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/new/0', capturedBy: 'mcp' } },
  { name: 'capture too large', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/new/0', note: 'x'.repeat(300_000) } },
  {
    name: 'capture new',
    method: 'POST',
    path: '/api/capture',
    auth: 'MX_A',
    headers: JSON_HEADERS,
    body: { url: 'https://example.test/new/1?utm_source=x', title: '[test] New one', note: '[test] my note', client: 'parity' },
    save: (t, v) => (v.link1 = json(t).data!.link!.id),
  },
  { name: 'capture duplicate', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/new/1', title: '[test] Again' } },
  {
    name: 'capture full',
    method: 'POST',
    path: '/api/capture',
    auth: 'MX_A',
    headers: JSON_HEADERS,
    body: {
      url: 'https://x.com/synthetic_poster/status/1868000000000000000',
      title: '[test] A post',
      description: '[test] described',
      image: 'https://example.test/img.png',
      favicon: 'https://example.test/fav.ico',
      source: 'x',
      sourceId: '1868000000000000000',
      list: 'bookmarked',
      capturedBy: 'extension',
      client: 'parity',
      spaceId: SPACE_WORK,
      tagIds: [TAG_READING],
      excerpt: '[test] What the post says',
      authorName: '[test] Poster',
      authorHandle: 'synthetic_poster',
      platformSavedAt: '2026-03-01T10:00:00.000Z',
      postedAt: '2026-02-28T09:00:00Z',
    },
    save: (t, v) => (v.post = json(t).data!.link!.id),
  },
  {
    name: 'capture same post, another list',
    method: 'POST',
    path: '/api/capture',
    auth: 'MX_A',
    headers: JSON_HEADERS,
    body: { url: 'https://twitter.com/synthetic_poster/status/1868000000000000000', source: 'x', sourceId: '1868000000000000000', list: 'liked', capturedBy: 'extension' },
  },
  { name: 'capture youtube', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://youtu.be/AAAAAAAAAAA', capturedBy: 'share' } },
  { name: 'lookup youtube other form', path: `/api/lookup?url=${encodeURIComponent('https://www.youtube.com/watch?v=AAAAAAAAAAA&t=10')}`, auth: 'MX_A' },
  { name: 'capture scraper fails', method: 'POST', path: '/api/capture', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/broken/1' }, save: (t, v) => (v.broken = json(t).data!.link!.id) },
  { name: 'B captures same url', method: 'POST', path: '/api/capture', auth: 'MX_B', headers: JSON_HEADERS, body: { url: 'https://example.test/new/1' } },
  {
    name: 'batch',
    method: 'POST',
    path: '/api/capture/batch',
    auth: 'MX_A',
    headers: JSON_HEADERS,
    body: {
      items: [
        { url: 'https://example.test/batch/1', title: '[test] b1', source: 'pinterest', sourceId: 'pin-1', platformSavedAt: '2026-03-02T00:00:00Z', position: 0 },
        { url: 'https://example.test/batch/2', source: 'pinterest', sourceId: 'pin-2', position: 1 },
        { url: 'https://example.test/new/1', position: 2 },
        { url: 'javascript:void(0)', position: 3 },
        { url: 'https://example.test/batch/1', source: 'pinterest', sourceId: 'pin-1', position: 4 },
      ],
      run: { startedAt: '2026-03-03T00:00:00.000Z', orderBase: 1000 },
    },
  },
  { name: 'batch empty', method: 'POST', path: '/api/capture/batch', auth: 'MX_A', headers: JSON_HEADERS, body: { items: [] } },
  { name: 'batch too many', method: 'POST', path: '/api/capture/batch', auth: 'MX_A', headers: JSON_HEADERS, body: { items: Array.from({ length: 26 }, (_, i) => ({ url: `https://example.test/many/${i}` })) } },
  { name: 'file into space', method: 'POST', path: (v) => `/api/links/${v.link1}/spaces`, auth: 'MX_A', headers: JSON_HEADERS, body: { spaceId: SPACE_WORK } },
  { name: 'file into space again', method: 'POST', path: (v) => `/api/links/${v.link1}/spaces`, auth: 'MX_A', headers: JSON_HEADERS, body: { spaceId: SPACE_WORK } },
  { name: 'file into B space', method: 'POST', path: (v) => `/api/links/${v.link1}/spaces`, auth: 'MX_A', headers: JSON_HEADERS, body: { spaceId: SPACE_B } },
  { name: 'file B link', method: 'POST', path: `/api/links/${LINK_B1}/spaces`, auth: 'MX_A', headers: JSON_HEADERS, body: { spaceId: SPACE_WORK } },
  { name: 'file bad ids', method: 'POST', path: '/api/links/nope/spaces', auth: 'MX_A', headers: JSON_HEADERS, body: { spaceId: 'nope' } },
  { name: 'B deletes A link', method: 'DELETE', path: (v) => `/api/links/${v.link1}`, auth: 'MX_B' },
  { name: 'delete bad id', method: 'DELETE', path: '/api/links/not-a-uuid', auth: 'MX_A' },
  { name: 'delete', method: 'DELETE', path: (v) => `/api/links/${v.broken}`, auth: 'MX_A' },
  { name: 'delete again', method: 'DELETE', path: (v) => `/api/links/${v.broken}`, auth: 'MX_A' },
  { name: 'share a link', method: 'POST', path: '/api/share', auth: 'MX_A', headers: JSON_HEADERS, body: { url: 'https://example.test/shared/1', title: '[test] Shared', client: 'shortcut' } },
  { name: 'share it again', method: 'POST', path: '/api/share', auth: 'MX_A', headers: JSON_HEADERS, body: { text: 'look https://example.test/shared/1' } },
  { name: 'share text', method: 'POST', path: '/api/share', auth: 'MX_A', headers: JSON_HEADERS, body: { text: '[test] a thought from the phone' } },
  { name: 'share nothing', method: 'POST', path: '/api/share', auth: 'MX_A', headers: JSON_HEADERS, body: {} },
  { name: 'share bad json', method: 'POST', path: '/api/share', auth: 'MX_A', headers: JSON_HEADERS, raw: 'nope' },
];

const TOKENS: Step[] = [
  { name: 'agent-tokens preflight', method: 'OPTIONS', path: '/agent-tokens' },
  { name: 'agent-tokens GET', path: '/agent-tokens', auth: 'JWT_A' },
  { name: 'agent-tokens no session', method: 'POST', path: '/agent-tokens', headers: JSON_HEADERS, body: { name: '[test] bot', scope: 'read' } },
  { name: 'agent-tokens api token is not a session', method: 'POST', path: '/agent-tokens', auth: 'MX_A', headers: JSON_HEADERS, body: { name: '[test] bot' } },
  { name: 'agent-tokens forged session', method: 'POST', path: '/agent-tokens', auth: { raw: 'Bearer aaa.bbb.ccc' }, headers: JSON_HEADERS, body: { name: '[test] bot' } },
  { name: 'agent-tokens bad scope', method: 'POST', path: '/agent-tokens', auth: 'JWT_A', headers: JSON_HEADERS, body: { name: '[test] bot', scope: 'admin' } },
  { name: 'agent-tokens no name', method: 'POST', path: '/agent-tokens', auth: 'JWT_A', headers: JSON_HEADERS, body: { scope: 'read' } },
  { name: 'agent-tokens bad expiry', method: 'POST', path: '/agent-tokens', auth: 'JWT_A', headers: JSON_HEADERS, body: { name: '[test] bot', expires_in_days: 0 } },
  { name: 'agent-tokens bad json', method: 'POST', path: '/agent-tokens', auth: 'JWT_A', headers: JSON_HEADERS, raw: '{' },
  {
    name: 'agent-tokens create',
    method: 'POST',
    path: '/agent-tokens',
    auth: 'JWT_A',
    headers: JSON_HEADERS,
    body: { name: '  [test] Parity bot  ', scope: 'read_write', expires_in_days: 30 },
    save: (t, v) => (v.newAgent = String(json(t).data!.token)),
  },
  { name: 'agent-tokens create read', method: 'POST', path: '/agent-tokens', auth: 'JWT_B', headers: JSON_HEADERS, body: { name: '[test] B reader' } },
  { name: 'deck-shares preflight', method: 'OPTIONS', path: '/deck-shares' },
  { name: 'deck-shares GET', path: '/deck-shares', auth: 'JWT_A' },
  { name: 'deck-shares no session', method: 'POST', path: '/deck-shares', headers: JSON_HEADERS, body: { deckId: HAND_DECK } },
  { name: 'deck-shares bad deck id', method: 'POST', path: '/deck-shares', auth: 'JWT_A', headers: JSON_HEADERS, body: { deckId: 'nope' } },
  { name: 'deck-shares B deck', method: 'POST', path: '/deck-shares', auth: 'JWT_A', headers: JSON_HEADERS, body: { deckId: B_DECK } },
  { name: 'deck-shares bad expiry', method: 'POST', path: '/deck-shares', auth: 'JWT_A', headers: JSON_HEADERS, body: { deckId: HAND_DECK, expiresInDays: -1 } },
  {
    name: 'deck-shares create',
    method: 'POST',
    path: '/deck-shares',
    auth: 'JWT_A',
    headers: JSON_HEADERS,
    body: { deckId: SMART_DECK, label: '[test] parity share', expiresInDays: 7 },
    save: (t, v) => (v.newShare = String(json(t).data!.token)),
  },
  { name: 'deck-shares create, no label', method: 'POST', path: '/deck-shares', auth: 'JWT_A', headers: JSON_HEADERS, body: { deckId: HAND_DECK } },
];

const SHARES: Step[] = [
  { name: 'share no token', path: '/share/decks/' },
  { name: 'share preflight', method: 'OPTIONS', path: `/share/decks/${'x'.repeat(10)}` },
  { name: 'share POST', method: 'POST', path: () => `/share/decks/${secret('MXD_HAND')}` },
  { name: 'share garbage token', path: '/share/decks/garbage' },
  { name: 'share hand deck', path: () => `/share/decks/${secret('MXD_HAND')}` },
  { name: 'share hand deck again (no second touch)', path: () => `/share/decks/${secret('MXD_HAND')}` },
  { name: 'share rule deck', path: () => `/share/decks/${secret('MXD_SMART')}` },
  { name: 'share revoked', path: () => `/share/decks/${secret('MXD_REVOKED')}` },
  { name: 'share expired', path: () => `/share/decks/${secret('MXD_EXPIRED')}` },
  { name: 'share B deck', path: () => `/share/decks/${secret('MXD_B')}` },
  { name: 'share made in this run', path: (v) => `/share/decks/${v.newShare}` },
  { name: 'share trailing slash', path: () => `/share/decks/${secret('MXD_HAND')}/` },
];

const MCP_INIT = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: '[test] parity', version: '1.0.0' } };
const mcpStep = (name: string, auth: Step['auth'], body: unknown, extra: Partial<Step> = {}): Step => ({ name, method: 'POST', path: '/mcp', auth, headers: MCP_HEADERS, body, ...extra });

const MCP: Step[] = [
  { name: 'mcp preflight', method: 'OPTIONS', path: '/mcp' },
  mcpStep('mcp no token', undefined, mcp(1, 'tools/list')),
  mcpStep('mcp bad token', { raw: `Bearer mxa_${'Q'.repeat(43)}` }, mcp(1, 'tools/list')),
  mcpStep('mcp api token', 'MX_A', mcp(1, 'tools/list')),
  mcpStep('mcp revoked', 'MXA_REVOKED', mcp(1, 'tools/list')),
  mcpStep('mcp expired', 'MXA_EXPIRED', mcp(1, 'tools/list')),
  { name: 'mcp GET', path: '/mcp', auth: 'MXA_READ', headers: { Accept: 'text/event-stream' } },
  mcpStep('mcp parse error', 'MXA_READ', undefined, { raw: '{"jsonrpc":' }),
  mcpStep('mcp empty batch', 'MXA_READ', []),
  mcpStep('initialize read', 'MXA_READ', mcp(1, 'initialize', MCP_INIT)),
  mcpStep('initialize write', 'MXA_RW', mcp(1, 'initialize', MCP_INIT)),
  mcpStep('initialized notification', 'MXA_READ', { jsonrpc: '2.0', method: 'notifications/initialized' }),
  mcpStep('ping', 'MXA_READ', mcp(2, 'ping')),
  mcpStep('tools/list read', 'MXA_READ', mcp(3, 'tools/list')),
  mcpStep('tools/list write', 'MXA_RW', mcp(3, 'tools/list')),
  mcpStep('unknown method', 'MXA_READ', mcp(4, 'resources/list')),
  mcpStep('unknown tool', 'MXA_READ', tool(5, 'drop_tables')),
  mcpStep('search', 'MXA_READ', tool(6, 'search', { query: 'test' })),
  mcpStep('search page 2', 'MXA_READ', tool(7, 'search', { query: 'example', limit: 5 })),
  mcpStep('search filtered', 'MXA_READ', tool(8, 'search', { query: 'test', space_id: SPACE_WORK, types: ['link', 'note'] })),
  mcpStep('search bad args', 'MXA_READ', tool(9, 'search', { query: '' })),
  mcpStep('search source', 'MXA_READ', tool(10, 'search', { query: 'post', source: 'x' })),
  mcpStep('get_item link', 'MXA_READ', tool(11, 'get_item', { type: 'link', id: LINK_A1 })),
  mcpStep('get_item new post', 'MXA_READ', (v: Vars) => tool(12, 'get_item', { type: 'link', id: v.post })),
  mcpStep('get_item note', 'MXA_READ', tool(13, 'get_item', { type: 'note', id: NOTE_A1 })),
  mcpStep('get_item task', 'MXA_READ', tool(14, 'get_item', { type: 'task', id: TASK_A1 })),
  mcpStep('get_item B link', 'MXA_READ', tool(15, 'get_item', { type: 'link', id: LINK_B1 })),
  mcpStep('get_journal', 'MXA_READ', tool(16, 'get_journal', {})),
  mcpStep('get_journal space', 'MXA_READ', tool(17, 'get_journal', { space_id: SPACE_WORK, limit: 3 })),
  mcpStep('list_spaces', 'MXA_READ', tool(18, 'list_spaces')),
  mcpStep('space_overview', 'MXA_READ', tool(19, 'space_overview', { space_id: SPACE_WORK })),
  mcpStep('space_overview B', 'MXA_READ', tool(20, 'space_overview', { space_id: SPACE_B })),
  mcpStep('timeline_stats', 'MXA_READ', tool(21, 'timeline_stats', { from: '2026-01-01', to: '2026-03-31', bucket: 'month' })),
  mcpStep('timeline_stats default', 'MXA_READ', tool(22, 'timeline_stats', {})),
  mcpStep('get_images link', 'MXA_READ', (v: Vars) => tool(23, 'get_images', { type: 'link', id: v.post })),
  mcpStep('get_images space', 'MXA_READ', tool(24, 'get_images', { space_id: SPACE_WORK })),
  mcpStep('read token cannot write', 'MXA_READ', tool(25, 'add_jot', { text: '[test] nope' })),
  mcpStep('add_jot', 'MXA_RW', tool(26, 'add_jot', { text: '[test] jot from an agent', idempotency_key: 'parity-jot-1' })),
  mcpStep('add_jot replay', 'MXA_RW', tool(27, 'add_jot', { text: '[test] jot from an agent', idempotency_key: 'parity-jot-1' })),
  mcpStep('add_jot into space', 'MXA_RW', tool(28, 'add_jot', { text: '[test] filed jot', space_id: SPACE_WORK })),
  mcpStep('add_jot B space', 'MXA_RW', tool(29, 'add_jot', { text: '[test] wrong space', space_id: SPACE_B })),
  mcpStep('save_link', 'MXA_RW', tool(30, 'save_link', { url: 'https://example.test/agent/1', title: '[test] Agent link', note: '[test] why', idempotency_key: 'parity-link-1' })),
  mcpStep('save_link duplicate', 'MXA_RW', tool(31, 'save_link', { url: 'https://example.test/new/1' })),
  mcpStep('save_link bad url', 'MXA_RW', tool(32, 'save_link', { url: 'ftp://example.test/x' })),
  mcpStep('create_note', 'MXA_RW', tool(33, 'create_note', { title: '[test] Agent note', body: 'First line.', space_id: SPACE_WORK }), { save: (t, v) => (v.note = firstNewId(t)) }),
  mcpStep('append_to_note own', 'MXA_RW', (v: Vars) => tool(34, 'append_to_note', { note_id: v.note, text: 'More.' })),
  mcpStep('append_to_note user note', 'MXA_RW', tool(35, 'append_to_note', { note_id: NOTE_A1, text: 'Agent addition', reason: '[test] context' })),
  mcpStep('create_task', 'MXA_RW', tool(36, 'create_task', { text: '[test] Agent task', detail: 'd', due_date: '2026-05-01' })),
  mcpStep('create_task bad date', 'MXA_RW', tool(37, 'create_task', { text: '[test] t', due_date: 'tomorrow' })),
  mcpStep('propose file', 'MXA_RW', tool(38, 'propose_change', { type: 'link', id: LINK_A3, action: 'file', space_id: SPACE_WORK, reason: '[test] belongs there', idempotency_key: 'parity-prop-1' })),
  mcpStep('propose edit', 'MXA_RW', tool(39, 'propose_change', { type: 'task', id: TASK_A1, action: 'edit', changes: { title: '[test] Renamed', done: true, due_date: null } })),
  mcpStep('propose B item', 'MXA_RW', tool(40, 'propose_change', { type: 'link', id: LINK_B1, action: 'edit', changes: { title: '[test] x' } })),
  mcpStep('propose nothing', 'MXA_RW', tool(41, 'propose_change', { type: 'note', id: NOTE_A1, action: 'edit', changes: {} })),
  mcpStep('batch of reads', 'MXA_RW', [tool(42, 'list_spaces'), tool(43, 'get_journal', { limit: 2 })]),
  mcpStep('batch, mixed', 'MXA_RW', [tool(44, 'list_spaces'), mcp(45, 'ping'), tool(46, 'add_jot', { text: '[test] batched' })], {
    known: {
      why: 'the Worker loses the audit rows of a batch whose rows carry different keys (PostgREST PGRST102 “All object keys must match”: result_ref is only on some); memexd writes all three',
      extraAudit: 3,
    },
  }),
  mcpStep('B writer', 'MXA_B', tool(47, 'search', { query: 'test' })),
  // The token POST /agent-tokens made on each side.
  mcpStep('token made in this run', undefined, tool(48, 'list_spaces'), { authVar: 'newAgent' }),
];

// ── running ────────────────────────────────────────────────────────────────

const vars: Record<Side, Vars> = { w: {}, g: {} };
let compared = 0;
const known: string[] = [];

function request(side: Side, s: Step): Req {
  const v = vars[side];
  const headers: Record<string, string> = { ...s.headers };
  if (s.auth) headers.Authorization = typeof s.auth === 'string' ? `Bearer ${secret(s.auth)}` : s.auth.raw;
  if (s.authVar) headers.Authorization = `Bearer ${v[s.authVar]}`;
  const body = s.raw ?? (s.body === undefined ? undefined : JSON.stringify(typeof s.body === 'function' ? (s.body as (v: Vars) => unknown)(v) : s.body));
  return { method: s.method ?? 'GET', path: typeof s.path === 'function' ? s.path(v) : s.path, headers, body };
}

/** memexd's audit rows so far. */
const auditIds = async () => JSON.parse(await sql('g', `SELECT coalesce(json_agg(id), '[]')::text FROM public.mcp_audit_log`)) as string[];

async function run(group: Step[]): Promise<string[]> {
  const mismatches: string[] = [];
  for (const s of group) {
    const auditBefore = new Set(s.known ? await auditIds() : []);
    const w = await callWorker(request('w', s));
    const g = await callGo(request('g', s));
    if (s.known) {
      auditOffset += s.known.extraAudit;
      known.push(`${s.name}: ${s.known.why}`);
    }
    for (const [side, a] of [['w', w], ['g', g]] as const) {
      try {
        s.save?.(a.text, vars[side]);
      } catch {
        mismatches.push(`${s.name}: no value to keep in ${side === 'w' ? 'the Worker' : 'memexd'}'s answer (${a.status})`);
      }
    }
    const after = await settle();
    if (s.known) extraAuditIds.push(...(await auditIds()).filter((id) => !auditBefore.has(id)));
    const a = shape('w', w);
    const b = shape('g', g);
    compared++;
    const diff = differences(a, b);
    if (diff.length) mismatches.push(`${s.name}\n    ${diff.join('\n    ')}`);
    if (after) mismatches.push(`${s.name}: ${after}`);
  }
  if (mismatches.length) console.error(mismatches.join('\n\n'));
  return mismatches;
}

/**
 * The rows each side left, per table, in an order that doesn't depend on
 * generated ids (`id` last only breaks ties between fixtures, whose ids are
 * the same on both sides).
 */
const TABLES: Record<string, string> = {
  links: `SELECT * FROM public.links ORDER BY user_id, url, created_at, id`,
  link_deletions: `SELECT * FROM public.link_deletions ORDER BY user_id, deleted_at, link_id`,
  link_tags: `SELECT lt.*, l.url FROM public.link_tags lt JOIN public.links l ON l.id = lt.link_id ORDER BY l.url, lt.tag_id`,
  profile_links: `SELECT pl.*, l.url FROM public.profile_links pl JOIN public.links l ON l.id = pl.link_id ORDER BY pl.profile_id, l.url`,
  self_messages: `SELECT * FROM public.self_messages ORDER BY user_id, created_at, body, id`,
  notes: `SELECT * FROM public.notes ORDER BY user_id, created_at, title, id`,
  profile_notes: `SELECT pn.*, n.title FROM public.profile_notes pn JOIN public.notes n ON n.id = pn.note_id ORDER BY pn.profile_id, n.title`,
  tasks: `SELECT * FROM public.tasks ORDER BY user_id, created_at, title, id`,
  profile_tasks: `SELECT pt.*, t.title FROM public.profile_tasks pt JOIN public.tasks t ON t.id = pt.task_id ORDER BY pt.profile_id, t.title`,
  api_tokens: `SELECT id, user_id, name, created_at, last_used_at IS NOT NULL AS used FROM public.api_tokens ORDER BY id`,
  agent_tokens: `SELECT user_id, client_name, scope, created_at, expires_at, revoked_at, last_used_at IS NOT NULL AS used FROM public.agent_tokens ORDER BY user_id, client_name`,
  deck_shares: `SELECT id, user_id, deck_id, label, created_at, expires_at, revoked_at, last_viewed_at IS NOT NULL AS viewed FROM public.deck_shares ORDER BY user_id, deck_id, label NULLS FIRST, created_at, id`,
  mcp_audit_log: `SELECT user_id, token_id, client_name, method, tool, args_summary, status, error, result_count, result_ref FROM public.mcp_audit_log ORDER BY method, tool, status, error, args_summary::text, created_at, id`,
  inbox_proposals: `SELECT user_id, token_id, client_name, kind, item_type, item_id, space_id, changes, reason, status, created_at FROM public.inbox_proposals ORDER BY user_id, created_at, item_id`,
  agent_write_keys: `SELECT * FROM public.agent_write_keys ORDER BY idempotency_key`,
};

/**
 * Compared as a set: a batch's audit rows share a request, and each side
 * writes them in its own order at (nearly) the same time.
 */
const UNORDERED = new Set(['mcp_audit_log']);
const canonical = (rows: unknown[]) => rows.map((row) => [JSON.stringify(row), row] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, row]) => row);

describe.skipIf(!enabled)('memex-api Worker and memexd answer the same', () => {
  beforeAll(() => vi.stubGlobal('fetch', vi.fn(routedFetch)));
  afterAll(() => vi.unstubAllGlobals());

  it('the /api routes', { timeout: 300_000 }, async () => {
    expect(await run(API)).toEqual([]);
  });

  it('agent tokens and deck share links (session auth)', { timeout: 120_000 }, async () => {
    expect(await run(TOKENS)).toEqual([]);
  });

  it('the public share page', { timeout: 120_000 }, async () => {
    expect(await run(SHARES)).toEqual([]);
  });

  it('POST /mcp', { timeout: 300_000 }, async () => {
    expect(await run(MCP)).toEqual([]);
  });

  it('leaves the same rows', { timeout: 120_000 }, async () => {
    const diffs: string[] = [];
    for (const [table, query] of Object.entries(TABLES)) {
      const rows = async (side: Side) => {
        const skip = side === 'g' && table === 'mcp_audit_log' && extraAuditIds.length ? `WHERE id NOT IN (${extraAuditIds.map((id) => `'${id}'`).join(',')})` : '';
        const out = await sql(side, `SELECT coalesce(json_agg(t), '[]')::text FROM (${query.replace('ORDER BY', `${skip} ORDER BY`)}) t`);
        const list = deep(JSON.parse(norm[side].text(out))) as unknown[];
        return UNORDERED.has(table) ? canonical(list) : list;
      };
      const [a, b] = await Promise.all([rows('w'), rows('g')]);
      compared++;
      const diff = differences(a, b);
      if (diff.length) diffs.push(`${table}\n    ${diff.join('\n    ')}`);
    }
    console.info(`worker parity: ${compared} comparisons; known differences:\n  ${known.join('\n  ')}`);
    if (diffs.length) console.error(diffs.join('\n\n'));
    expect(diffs).toEqual([]);
  });
});
