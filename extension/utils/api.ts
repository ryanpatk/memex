import { browser } from 'wxt/browser';
import type { QueuedItem } from '@/sources/sync/run';
import type { CapturePayload, SavedLink, Space } from './types';
import type { Settings } from './settings';

export type ApiOutcome =
  | { ok: true; link: SavedLink; duplicate: boolean }
  /** retry: worth queueing (offline, 5xx, rate-limited, bad token that may be fixed). */
  | { ok: false; retry: boolean; auth: boolean; message: string };

const authHeaders = (s: Settings) => ({ Authorization: `Bearer ${s.token}` });

export async function postCapture(s: Settings, payload: CapturePayload): Promise<ApiOutcome> {
  let res: Response;
  try {
    res = await fetch(`${s.apiUrl}/api/capture`, {
      method: 'POST',
      headers: { ...authHeaders(s), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { ok: false, retry: true, auth: false, message: 'Couldn’t reach HyperGarden' };
  }

  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    error?: string;
    data?: { link: SavedLink; duplicate?: boolean };
  } | null;

  if (res.ok && body?.success && body.data) {
    const { id, url, title } = body.data.link;
    return { ok: true, link: { id, url, title: title ?? null }, duplicate: Boolean(body.data.duplicate) };
  }
  const message = body?.error || `memex-api returned ${res.status}`;
  if (res.status === 401) return { ok: false, retry: true, auth: true, message: 'Access token rejected' };
  const retry = res.status >= 500 || res.status === 429;
  return { ok: false, retry, auth: false, message };
}

export async function deleteLink(s: Settings, linkId: string): Promise<boolean> {
  try {
    const res = await fetch(`${s.apiUrl}/api/links/${linkId}`, {
      method: 'DELETE',
      headers: authHeaders(s),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Options-page check: lists tags, so it proves both reachability and the token. */
export async function testConnection(s: Pick<Settings, 'apiUrl' | 'token'>): Promise<string> {
  const res = await fetch(`${s.apiUrl}/api/tags`, { headers: { Authorization: `Bearer ${s.token}` } });
  const body = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
  if (!body?.success) throw new Error(body?.error || `HTTP ${res.status}`);
  return 'Connected';
}

type Envelope<T> = { success?: boolean; error?: string; data?: T } | null;

async function getJson<T>(s: Settings, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${s.apiUrl}${path}`, {
    ...init,
    headers: { ...authHeaders(s), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as Envelope<T>;
  if (!res.ok || !body?.success || body.data === undefined) throw new Error(body?.error || `memex-api returned ${res.status}`);
  return body.data;
}

/** Read-only: is this page already in memex? (`GET /api/lookup`, same matching as capture.) */
export async function lookupUrl(s: Settings, url: string): Promise<SavedLink | null> {
  const data = await getJson<{ found: boolean; link?: SavedLink }>(s, `/api/lookup?url=${encodeURIComponent(url)}`);
  return data.found && data.link ? { id: data.link.id, url: data.link.url, title: data.link.title ?? null } : null;
}

export const listSpaces = (s: Settings) => getJson<Space[]>(s, '/api/spaces');

/** File a saved link into a space (idempotent). */
export async function addToSpace(s: Settings, linkId: string, spaceId: string): Promise<boolean> {
  try {
    await getJson(s, `/api/links/${encodeURIComponent(linkId)}/spaces`, { method: 'POST', body: JSON.stringify({ spaceId }) });
    return true;
  } catch {
    return false;
  }
}

export interface BatchRunAnchor {
  startedAt: string;
  orderBase: number | null;
}

export interface BatchItemResult {
  index: number;
  status: 'inserted' | 'skipped' | 'error';
  error?: string;
}

export type BatchOutcome =
  | { ok: true; results: BatchItemResult[]; run: BatchRunAnchor }
  | { ok: false; retry: boolean; message: string };

const CLIENT = () => `memex-extension/${browser.runtime.getManifest().version}`;

/** A resync batch (`POST /api/capture/batch`, at most 25 items). Never reads pages behind it. */
export async function postBatch(s: Settings, items: QueuedItem[], run?: BatchRunAnchor): Promise<BatchOutcome> {
  const body = {
    items: items.map((item) => ({
      url: item.url,
      source: item.source,
      sourceId: item.sourceId,
      lists: item.lists,
      title: item.title,
      description: item.description,
      image: item.image,
      excerpt: item.excerpt,
      authorName: item.authorName,
      authorHandle: item.authorHandle,
      postedAt: item.postedAt,
      platformSavedAt: item.platformSavedAt,
      // For a memex-api from before the three dates, which files a new link
      // under savedAt: the same date a newer one picks (platform save, else
      // published). A newer memex-api reads the two fields above and ignores
      // this; on X it never reads savedAt at all.
      savedAt: item.platformSavedAt ?? item.postedAt,
      position: item.position,
      capturedBy: 'resync',
      client: CLIENT(),
    })),
    ...(run ? { run } : {}),
  };
  let res: Response;
  try {
    res = await fetch(`${s.apiUrl}/api/capture/batch`, {
      method: 'POST',
      headers: { ...authHeaders(s), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return { ok: false, retry: true, message: 'Couldn’t reach HyperGarden' };
  }
  const json = (await res.json().catch(() => null)) as Envelope<{ results: BatchItemResult[]; run: BatchRunAnchor }>;
  if (res.ok && json?.success && json.data && Array.isArray(json.data.results)) return { ok: true, results: json.data.results, run: json.data.run };
  if (res.status === 401) return { ok: false, retry: false, message: 'HyperGarden rejected the access token; check it in the extension’s settings.' };
  return { ok: false, retry: res.status >= 500 || res.status === 429, message: json?.error || `HyperGarden answered ${res.status}` };
}
