// Pinterest saved pins (https://www.pinterest.com/<you>/pins/): the page's
// own resource answers (`/resource/…Resource/get/`), plus the first page the
// server put in the HTML. A pin you saved is its own pin object, whose
// `created_at` is when you saved it; its `board.name` is the board it went to.
import { isRecord, str, type SyncItem, type SyncPage } from './types';

export const PINTEREST_RESOURCE_RE = /\/resource\/[A-Za-z]+Resource\/get\/?(?:\?|$)/;
const PIN_ID_RE = /^\d{1,25}$/;

/** Pinterest's dates look like "Thu, 05 Mar 2020 18:21:33 +0000"; anything that isn't a real time is dropped. */
export function pinterestDate(value: unknown, now: number = Date.now()): string | undefined {
  if (typeof value !== 'string' || value.length > 60) return undefined;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms < Date.UTC(2010, 0, 1) || ms > now + 5 * 60_000) return undefined;
  return new Date(ms).toISOString();
}

function imageOf(images: unknown): string | undefined {
  if (!isRecord(images)) return undefined;
  for (const size of ['736x', 'orig', '474x', '236x']) {
    const url = str((images[size] as { url?: unknown } | undefined)?.url);
    if (url && /^https:\/\/i\.pinimg\.com\//.test(url)) return url;
  }
  return undefined;
}

export interface PinterestOptions {
  /** Your username: a pin someone else pinned isn't one of yours. */
  username?: string | null;
  now?: number;
}

/** A pin object → an item, or null when it isn't a pin you saved. */
export function pinItem(pin: unknown, { username, now }: PinterestOptions = {}): SyncItem | null {
  if (!isRecord(pin) || (pin.type !== undefined && pin.type !== 'pin')) return null;
  const id = str(String(pin.id ?? ''));
  if (!id || !PIN_ID_RE.test(id)) return null;
  const pinner = isRecord(pin.pinner) ? str(pin.pinner.username) : undefined;
  if (username && pinner && pinner.toLowerCase() !== username.toLowerCase()) return null;
  // An ad or a suggestion is not something you saved.
  if (pin.is_promoted === true || pin.promoter) return null;
  const board = isRecord(pin.board) ? str(pin.board.name) : undefined;
  const savedAt = pinterestDate(pin.created_at, now);
  const title = str(pin.title) ?? str(pin.grid_title) ?? str(pin.seo_title);
  return {
    url: `https://www.pinterest.com/pin/${id}/`,
    source: 'pinterest',
    sourceId: id,
    lists: ['saved', ...(board ? [`board:${board.replace(/\s+/g, ' ').slice(0, 100)}`] : [])],
    title,
    description: str(pin.description)?.slice(0, 2000),
    image: imageOf(pin.images),
    authorName: isRecord(pin.pinner) ? str(pin.pinner.full_name) : undefined,
    ...(savedAt ? { savedAt } : {}),
  };
}

/** One resource answer: `{ resource_response: { data: [pins] | { data: [pins] }, bookmark } }`. */
export function parsePinterestResponse(json: unknown, options: PinterestOptions = {}): SyncPage {
  const response = (json as { resource_response?: { data?: unknown; bookmark?: unknown } } | null)?.resource_response;
  const data = Array.isArray(response?.data) ? response.data : isRecord(response?.data) && Array.isArray(response.data.data) ? response.data.data : [];
  const items = data.map((pin) => pinItem(pin, options)).filter((i): i is SyncItem => !!i);
  const bookmark = str(response?.bookmark);
  return { items, cursor: bookmark && bookmark !== '-end-' ? bookmark : null, end: !bookmark || bookmark === '-end-' };
}

/**
 * The first page, from the JSON the server put in the HTML
 * (`<script id="__PWS_INITIAL_PROPS__">` or `__PWS_DATA__`): the pins in
 * `initialReduxState.pins`, newest saved first, and the user-pins resource's
 * next bookmark.
 */
export function parsePinterestInitial(json: unknown, options: PinterestOptions = {}): SyncPage {
  const state = (json as { initialReduxState?: { pins?: unknown; resources?: unknown } } | null)?.initialReduxState;
  const pins = isRecord(state?.pins) ? Object.values(state.pins) : [];
  const items = pins
    .map((pin) => pinItem(pin, options))
    .filter((i): i is SyncItem => !!i)
    .sort((a, b) => (b.savedAt ?? '').localeCompare(a.savedAt ?? ''));
  let cursor: string | null = null;
  const resources = isRecord(state?.resources) ? state.resources : {};
  const userPins = isRecord(resources.UserPinsResource) ? Object.values(resources.UserPinsResource) : [];
  for (const entry of userPins) {
    const next = isRecord(entry) ? str(entry.nextBookmark) : undefined;
    if (next && next !== '-end-') cursor = next;
  }
  return { items, cursor, end: !cursor };
}

/** The next page: the page's own resource request with `options.bookmarks` set. */
export function nextPinterestUrl(template: string, bookmark: string): string | null {
  try {
    const url = new URL(template);
    if (!PINTEREST_RESOURCE_RE.test(url.pathname)) return null;
    const data = JSON.parse(url.searchParams.get('data') ?? '{}') as { options?: Record<string, unknown> };
    url.searchParams.set('data', JSON.stringify({ ...data, options: { ...(data.options ?? {}), bookmarks: [bookmark] } }));
    url.searchParams.set('_', String(Date.now()));
    return url.toString();
  } catch {
    return null;
  }
}

/** Your username, from the first-page JSON (the signed-in viewer). */
export function pinterestViewer(json: unknown): string | null {
  const context = (json as { context?: { user?: { username?: unknown; is_auth?: unknown } }; initialReduxState?: unknown } | null)?.context;
  const name = str(context?.user?.username);
  return name && /^[A-Za-z0-9_.-]{1,60}$/.test(name) ? name : null;
}
