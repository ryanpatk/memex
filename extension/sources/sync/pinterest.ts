// Pinterest saved pins (https://www.pinterest.com/<you>/pins/): the page's
// own resource answers (`/resource/…Resource/get/`), plus the first page the
// server put in the HTML. A pin you saved is its own pin object, whose
// `created_at` is when you saved it (platformSavedAt); its `board.name` is
// the board it went to. When the original pin was published isn't given.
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
  const platformSavedAt = pinterestDate(pin.created_at, now);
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
    ...(platformSavedAt ? { platformSavedAt } : {}),
  };
}

/** One resource answer: `{ resource_response: { data: [pins] | { data: [pins] }, bookmark } }`. */
export function parsePinterestResponse(json: unknown, options: PinterestOptions = {}): SyncPage {
  const response = (json as { resource_response?: { data?: unknown; bookmark?: unknown; status?: unknown } } | null)?.resource_response;
  // A failed or unfamiliar answer says nothing about the list: never "the end".
  if (!isRecord(response) || response.status === 'failure') return { items: [], cursor: null, end: false };
  const data = Array.isArray(response.data) ? response.data : isRecord(response.data) && Array.isArray(response.data.data) ? response.data.data : [];
  const items = data.map((pin) => pinItem(pin, options)).filter((i): i is SyncItem => !!i);
  const bookmark = str(response.bookmark) ?? str((json as { resource?: { options?: { bookmarks?: unknown[] } } }).resource?.options?.bookmarks?.[0]);
  if (bookmark === '-end-') return { items, cursor: null, end: true };
  if (bookmark) return { items, cursor: bookmark, end: false };
  // No cursor: the last page if it held anything (even only ads); an empty answer without one is ignored.
  return { items, cursor: null, end: data.length > 0 };
}

/**
 * The first page, from the JSON the server put in the HTML
 * (`<script id="__PWS_INITIAL_PROPS__">` or `__PWS_DATA__`), when it holds
 * the legacy `initialReduxState.pins`. Modern Pinterest fills the grid on the
 * client instead, so an empty or unfamiliar script is never "the end": only a
 * user-pins resource that says `-end-` is.
 */
export function parsePinterestInitial(json: unknown, options: PinterestOptions = {}): SyncPage {
  const root = isRecord(json) ? json : {};
  const props = isRecord(root.props) ? root.props : {};
  const state = (isRecord(root.initialReduxState) ? root.initialReduxState : isRecord(props.initialReduxState) ? props.initialReduxState : {}) as { pins?: unknown; resources?: unknown };
  const pins = isRecord(state.pins) ? Object.values(state.pins) : [];
  const items = pins
    .map((pin) => pinItem(pin, options))
    .filter((i): i is SyncItem => !!i)
    .sort((a, b) => (b.platformSavedAt ?? '').localeCompare(a.platformSavedAt ?? ''));
  let cursor: string | null = null;
  let ended = false;
  const resources = isRecord(state.resources) ? state.resources : {};
  const userPins = isRecord(resources.UserPinsResource) ? Object.values(resources.UserPinsResource) : [];
  for (const entry of userPins) {
    if (!isRecord(entry)) continue;
    const next = str(entry.nextBookmark);
    const bookmarks = Array.isArray(entry.bookmarks) ? entry.bookmarks : [];
    if (next === '-end-' || bookmarks.includes('-end-')) ended = true;
    else if (next) cursor = next;
  }
  return { items, cursor, end: ended && !cursor };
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

const USERNAME_RE = /^[A-Za-z0-9_.-]{1,60}$/;
export const isPinterestUsername = (value: unknown): value is string => typeof value === 'string' && USERNAME_RE.test(value);

/**
 * Your username, from the page's JSON (the signed-in viewer):
 * `context.user`, `props.context.user`, or `initialReduxState.viewer`.
 */
export function pinterestViewer(json: unknown): string | null {
  const j = json as {
    context?: { user?: { username?: unknown } };
    props?: { context?: { user?: { username?: unknown } }; initialReduxState?: { viewer?: { username?: unknown } } };
    initialReduxState?: { viewer?: { username?: unknown } };
  } | null;
  for (const name of [j?.context?.user?.username, j?.props?.context?.user?.username, j?.initialReduxState?.viewer?.username, j?.props?.initialReduxState?.viewer?.username]) {
    if (isPinterestUsername(name)) return name;
  }
  return null;
}

/** Your username from `UserSettingsResource`'s answer (`resource_response.data.username`). */
export function pinterestSettingsUser(json: unknown): string | null {
  const name = (json as { resource_response?: { data?: { username?: unknown } } } | null)?.resource_response?.data?.username;
  return isPinterestUsername(name) ? name : null;
}

/** Is this path your saved-pins page: `/<you>/_pins/`, `/<you>/pins/` or `/<you>/_saved/` (any case, slash optional)? */
export function isPinterestPinsPath(path: string, username: string): boolean {
  const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^/${escaped}/(?:_pins|pins|_saved)/?$`, 'i').test(path);
}

/** Your pins asked for directly: the first page when the page doesn't ask itself, or the page at `resumeCursor` (a resumed backfill). */
export function pinterestUserPinsUrl(origin: string, username: string, resumeCursor?: string): string {
  const options = { username, field_set_key: 'grid_item', pin_filter: null, page_size: 25, ...(resumeCursor ? { bookmarks: [resumeCursor] } : {}) };
  const data = { options, context: {} };
  return `${origin}/resource/UserPinsResource/get/?source_url=${encodeURIComponent(`/${username}/_pins/`)}&data=${encodeURIComponent(JSON.stringify(data))}`;
}
