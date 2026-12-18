// X Bookmarks (https://x.com/i/history, where x.com/i/bookmarks now leads): the page's own bookmarks GraphQL
// answers, read as you page through them. Each entry's `sortIndex` is a
// Snowflake minted when you bookmarked the post, so it decodes to the
// bookmark's time (savedAt); the post's own `created_at` is never used for it.
import { xBookmarkTime } from '../../../packages/core/src/sync/snowflake';
import { xCapture } from '../x';
import { isRecord, str, type SyncItem, type SyncPage } from './types';

/** Names that change bookmarks, count them or edit folders: never the list. */
const NOT_THE_LIST_RE = /create|delete|remove|destroy|add|edit|rename|update|count|mutation|folder/i;

/**
 * Is this GraphQL operation the bookmarks list? Any name with "bookmark" in
 * it, in any case (`Bookmarks`, `BookmarksTimeline`, `UserBookmarks`,
 * X's 2026 camelCase `bookmarksQuery`, `historyBookmarksQuery`…), except one
 * that changes, counts or files bookmarks.
 */
export function isXBookmarksOp(name: unknown): boolean {
  return typeof name === 'string' && name.length <= 80 && /bookmark/i.test(name) && !NOT_THE_LIST_RE.test(name);
}

/**
 * The page's own list request by its path: `x.com/i/api/graphql/<id>/<op>`
 * or `api.x.com/graphql/<id>/<op>` where `<op>` passes `isXBookmarksOp`. The
 * query id rotates; only the name is matched. (A POST to `/graphql` names
 * its operation in the body: `xGraphqlOperation`.)
 */
export const X_BOOKMARKS_RE =
  /\/(?:i\/api\/)?graphql\/[^/]+\/(?![A-Za-z0-9_]*(?:create|delete|remove|destroy|add|edit|rename|update|count|mutation|folder))[A-Za-z0-9_]*bookmark[A-Za-z0-9_]*(?:\?|$)/i;

/** The GraphQL operation a POST body names (`operationName`), if any. */
export function xGraphqlOperation(body: unknown): string | null {
  if (typeof body !== 'string' || !body.includes('operationName')) return null;
  try {
    const name = (JSON.parse(body) as { operationName?: unknown }).operationName;
    return typeof name === 'string' && /^[A-Za-z0-9_]{1,80}$/.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** The first of these keys that is set: X sends snake_case or camelCase. */
const pick = (record: unknown, ...keys: string[]): unknown => {
  if (!isRecord(record)) return undefined;
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
};

/** A tweet result, unwrapped from TweetWithVisibilityResults. */
function tweetOf(result: unknown): Record<string, unknown> | null {
  if (!isRecord(result)) return null;
  if (result.__typename === 'TweetWithVisibilityResults' && isRecord(result.tweet)) return result.tweet;
  return result.__typename === 'Tweet' || isRecord(result.legacy) || pick(result, 'rest_id', 'restId') !== undefined ? result : null;
}

function userOf(tweet: Record<string, unknown>): { handle?: string; name?: string } {
  const user = pick(pick(pick(tweet, 'core'), 'user_results', 'userResults'), 'result');
  if (!isRecord(user)) return {};
  // X moved screen_name and name from `legacy` to `core` in 2025; read both, in either case.
  const handle = str(pick(user.core, 'screen_name', 'screenName')) ?? str(pick(user.legacy, 'screen_name', 'screenName')) ?? str(pick(user, 'screen_name', 'screenName'));
  const name = str(pick(user.core, 'name')) ?? str(pick(user.legacy, 'name')) ?? str(pick(user, 'name'));
  return { handle: handle && /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : undefined, name };
}

function textOf(tweet: Record<string, unknown>): string | undefined {
  const note = pick(pick(pick(pick(tweet, 'note_tweet', 'noteTweet'), 'note_tweet_results', 'noteTweetResults'), 'result'), 'text');
  const text = str(note) ?? str(pick(tweet.legacy, 'full_text', 'fullText')) ?? str(pick(tweet, 'full_text', 'fullText'));
  // X ends a post's text with t.co links to its own media; they say nothing.
  return text?.replace(/\s*https:\/\/t\.co\/\w+\s*$/u, '').trim() || undefined;
}

function imageOf(tweet: Record<string, unknown>): string | undefined {
  const holder = isRecord(tweet.legacy) ? tweet.legacy : tweet;
  const media = pick(pick(holder, 'extended_entities', 'extendedEntities', 'entities'), 'media');
  const url = str(pick(Array.isArray(media) ? media[0] : undefined, 'media_url_https', 'mediaUrlHttps'));
  return url && /^https:\/\/pbs\.twimg\.com\//.test(url) ? url : undefined;
}

type Timeline = { instructions?: unknown[] };

/**
 * The bookmarks timeline in an answer, or null if this isn't one:
 * `bookmark_timeline_v2` / `bookmark_timeline` (and their camelCase), or under
 * `viewer` / `user` (`bookmarkTimeline`, `bookmarks`).
 */
function timelineOf(json: unknown): Timeline | null {
  const data = pick(json, 'data');
  const viewer = pick(data, 'viewer');
  const user = pick(data, 'user');
  const holders = [
    pick(data, 'bookmark_timeline_v2', 'bookmarkTimelineV2'),
    pick(data, 'bookmark_timeline', 'bookmarkTimeline'),
    pick(viewer, 'bookmark_timeline', 'bookmarkTimeline', 'bookmarkTimelineV2'),
    pick(viewer, 'bookmarks'),
    pick(user, 'bookmarks'),
  ];
  for (const holder of holders) {
    const timeline = pick(holder, 'timeline');
    if (isRecord(timeline) && Array.isArray(timeline.instructions)) return timeline;
  }
  return null;
}

/** A Relay-style connection of bookmarks (`edges`, `pageInfo`) under `bookmarks`, if there's no timeline. */
function connectionOf(json: unknown): { edges: unknown[]; pageInfo: unknown } | null {
  const data = pick(json, 'data');
  for (const holder of [pick(data, 'bookmarks'), pick(pick(data, 'viewer'), 'bookmarks'), pick(pick(data, 'user'), 'bookmarks')]) {
    const edges = pick(holder, 'edges');
    if (Array.isArray(edges)) return { edges, pageInfo: pick(holder, 'pageInfo', 'page_info') };
  }
  return null;
}

/** One post as a sync item, from a tweet result (wrapped or not) and its entry's sort index. */
function itemOf(result: unknown, sortIndex: unknown, now: number): SyncItem | null {
  const tweet = tweetOf(result);
  const id = str(pick(tweet, 'rest_id', 'restId'));
  if (!tweet || !id || !/^\d{1,25}$/.test(id)) return null;
  const { handle, name } = userOf(tweet);
  const { url, title, excerpt, authorName, authorHandle, image } = xCapture({ id, handle, name, text: textOf(tweet), image: imageOf(tweet) });
  const savedAt = xBookmarkTime(sortIndex, { postId: id, now }) ?? undefined;
  return { url, source: 'x', sourceId: id, lists: ['bookmarked'], title, excerpt, authorName, authorHandle, image, ...(savedAt ? { savedAt } : {}) };
}

/** Every entry in a Bookmarks answer, in the order X lists them (newest bookmark first). */
function entriesOf(timeline: Timeline): unknown[] {
  const out: unknown[] = [];
  for (const instruction of Array.isArray(timeline.instructions) ? timeline.instructions : []) {
    if (!isRecord(instruction)) continue;
    if (Array.isArray(instruction.entries)) out.push(...instruction.entries);
    if (isRecord(instruction.entry)) out.push(instruction.entry);
  }
  return out;
}

/** One page of X's Bookmarks GraphQL answer. `now` bounds the decoded dates. */
export function parseXBookmarks(json: unknown, now: number = Date.now()): SyncPage {
  const timeline = timelineOf(json);
  if (!timeline) return parseConnection(json, now);
  const items: SyncItem[] = [];
  let cursor: string | null = null;
  for (const entry of entriesOf(timeline)) {
    const content = pick(entry, 'content');
    if (!isRecord(entry) || !isRecord(content)) continue;
    if (pick(content, 'cursorType', 'cursor_type') === 'Bottom' || String(pick(entry, 'entryId', 'entry_id') ?? '').startsWith('cursor-bottom')) {
      cursor = str(content.value) ?? cursor;
      continue;
    }
    const result = pick(pick(pick(content, 'itemContent', 'item_content'), 'tweet_results', 'tweetResults'), 'result');
    const item = itemOf(result, pick(entry, 'sortIndex', 'sort_index'), now);
    if (item) items.push(item);
  }
  // X ends the list with a page that has a cursor but no posts.
  return { items, cursor, end: items.length === 0 };
}

/** A Relay connection page; not a connection either: says nothing about the list, so never "the end". */
function parseConnection(json: unknown, now: number): SyncPage {
  const connection = connectionOf(json);
  if (!connection) return { items: [], cursor: null, end: false };
  const items: SyncItem[] = [];
  for (const edge of connection.edges) {
    const node = pick(edge, 'node');
    const result = pick(pick(node, 'tweet_results', 'tweetResults'), 'result') ?? pick(node, 'tweet') ?? node;
    const item = itemOf(result, pick(edge, 'sortIndex', 'sort_index') ?? pick(node, 'sortIndex', 'sort_index'), now);
    if (item) items.push(item);
  }
  const lastEdgeCursor = str(pick(connection.edges[connection.edges.length - 1], 'cursor'));
  const cursor = str(pick(connection.pageInfo, 'endCursor', 'end_cursor')) ?? lastEdgeCursor ?? null;
  const more = pick(connection.pageInfo, 'hasNextPage', 'has_next_page');
  const end = items.length === 0 || more === false || !cursor;
  return { items, cursor: end ? null : cursor, end };
}

/** Is this request (path, or a POST body's `operationName`) the bookmarks list? */
export function isXBookmarksRequest(url: string, body?: unknown): boolean {
  let path: string;
  try {
    path = new URL(url, 'https://x.com').pathname;
  } catch {
    return false;
  }
  if (X_BOOKMARKS_RE.test(path)) return true;
  return /\/graphql(?:\/|$)/.test(path) && isXBookmarksOp(xGraphqlOperation(body));
}

/**
 * The next page's request: the page's own with `variables.cursor` set, in
 * the query (GET) or the JSON body (POST). Null if it can't be built.
 */
export function nextXBookmarksRequest(template: { url: string; method: string; body?: string }, cursor: string): { url: string; body?: string } | null {
  if (template.method.toUpperCase() !== 'POST') {
    const url = nextXBookmarksUrl(template.url, cursor);
    return url ? { url } : null;
  }
  if (!isXBookmarksRequest(template.url, template.body)) return null;
  try {
    const body = JSON.parse(template.body ?? '{}') as Record<string, unknown>;
    const variables = isRecord(body.variables) ? body.variables : {};
    return { url: template.url, body: JSON.stringify({ ...body, variables: { ...variables, cursor } }) };
  } catch {
    return null;
  }
}

/** The cursor a request asked for (GET `variables`, or a POST body's `variables`). */
export function xRequestCursor(template: { url: string; body?: string }): string | null {
  try {
    const fromQuery = (JSON.parse(new URL(template.url).searchParams.get('variables') ?? '{}') as { cursor?: unknown }).cursor;
    if (typeof fromQuery === 'string') return fromQuery;
    const fromBody = template.body ? (JSON.parse(template.body) as { variables?: { cursor?: unknown } }).variables?.cursor : undefined;
    return typeof fromBody === 'string' ? fromBody : null;
  } catch {
    return null;
  }
}

/** The next page's URL: the page's own GET request with `variables.cursor` set. Null if it can't be built. */
export function nextXBookmarksUrl(template: string, cursor: string): string | null {
  try {
    const url = new URL(template);
    if (!X_BOOKMARKS_RE.test(url.pathname)) return null;
    const variables = JSON.parse(url.searchParams.get('variables') ?? '{}') as Record<string, unknown>;
    url.searchParams.set('variables', JSON.stringify({ ...variables, cursor }));
    return url.toString();
  } catch {
    return null;
  }
}
