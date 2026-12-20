// X Bookmarks (https://x.com/i/history, where x.com/i/bookmarks now leads): the page's own bookmarks GraphQL
// answers, read as you page through them. X gives no bookmark time: an
// entry's `sortIndex` only orders the list (it decodes to a date that lags
// far behind the bookmark), so it is never read as a date, and the list's
// order is kept by each item's position instead. Each post's own time (its
// Snowflake id, or `legacy.created_at` for a post older than Snowflakes) is
// its postedAt (docs/extension-sync.md → Dates).
import { xCreatedAt, xPostedAt } from '../../../packages/core/src/sync/snowflake';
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

/** One post as a sync item, from a tweet result (wrapped or not). */
function itemOf(result: unknown, now: number): SyncItem | null {
  const tweet = tweetOf(result);
  const id = str(pick(tweet, 'rest_id', 'restId'));
  if (!tweet || !id || !/^\d{1,25}$/.test(id)) return null;
  const { handle, name } = userOf(tweet);
  const { url, title, excerpt, authorName, authorHandle, image } = xCapture({ id, handle, name, text: textOf(tweet), image: imageOf(tweet) });
  const postedAt = xPostedAt(id, now) ?? xCreatedAt(pick(tweet.legacy, 'created_at', 'createdAt') ?? pick(tweet, 'created_at', 'createdAt'), now) ?? undefined;
  return { url, source: 'x', sourceId: id, lists: ['bookmarked'], title, excerpt, authorName, authorHandle, image, ...(postedAt ? { postedAt } : {}) };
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
    const item = itemOf(result, now);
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
    const item = itemOf(result, now);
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

/** The cursor variable a request pages by: `after` if it already uses that name, else `cursor`. */
const cursorKey = (variables: Record<string, unknown>) => ('after' in variables && !('cursor' in variables) ? 'after' : 'cursor');

/**
 * A request already known to be the list (its answer was read as bookmarks),
 * with the cursor set: in the query's `variables` (GET) or the JSON body's
 * (POST), as `cursor`, or `after` when the request uses that. No name check.
 */
export function withXCursor(template: { url: string; method: string; body?: string }, cursor: string): { url: string; body?: string } | null {
  try {
    if (template.method.toUpperCase() !== 'POST') {
      const url = new URL(template.url);
      const variables = JSON.parse(url.searchParams.get('variables') ?? '{}') as Record<string, unknown>;
      url.searchParams.set('variables', JSON.stringify({ ...variables, [cursorKey(variables)]: cursor }));
      return { url: url.toString() };
    }
    const body = JSON.parse(template.body ?? '{}') as Record<string, unknown>;
    const variables = isRecord(body.variables) ? body.variables : {};
    return { url: template.url, body: JSON.stringify({ ...body, variables: { ...variables, [cursorKey(variables)]: cursor } }) };
  } catch {
    return null;
  }
}

/**
 * The next page's request: the page's own bookmarks request with the cursor
 * set (`withXCursor`). Null if it isn't a bookmarks request or can't be built.
 */
export function nextXBookmarksRequest(template: { url: string; method: string; body?: string }, cursor: string): { url: string; body?: string } | null {
  if (template.method.toUpperCase() !== 'POST') {
    const url = nextXBookmarksUrl(template.url, cursor);
    return url ? { url } : null;
  }
  return isXBookmarksRequest(template.url, template.body) ? withXCursor(template, cursor) : null;
}

/** The cursor a request asked for (`cursor` or `after`, in GET `variables` or a POST body's). */
export function xRequestCursor(template: { url: string; body?: string }): string | null {
  const read = (variables: unknown) => {
    const value = pick(variables, 'cursor', 'after');
    return typeof value === 'string' ? value : null;
  };
  try {
    const fromQuery = read(JSON.parse(new URL(template.url).searchParams.get('variables') ?? '{}'));
    if (fromQuery) return fromQuery;
    return template.body ? read((JSON.parse(template.body) as { variables?: unknown }).variables) : null;
  } catch {
    return null;
  }
}

/** The next page's URL: the page's own GET bookmarks request with the cursor set. Null if it can't be built. */
export function nextXBookmarksUrl(template: string, cursor: string): string | null {
  try {
    if (!X_BOOKMARKS_RE.test(new URL(template).pathname)) return null;
  } catch {
    return null;
  }
  return withXCursor({ url: template, method: 'GET' }, cursor)?.url ?? null;
}

/**
 * X's web app asks for these on every page (sidebars, education, settings).
 * Never the list; left out of a stop message so it has room for what matters.
 */
export const X_NOISE_OPS = new Set([
  'grokTabEducationQuery',
  'whoToFollowListQuery',
  'exploreSidebarQuery',
  'threadSidebarUsersQuery',
  'videoPreferencesQuery',
  'earlyActiveUserRequest',
]);

/** Writes, never read as a page of the list. */
const X_WRITE_RE = /create|delete|remove|destroy|add|edit|rename|update|mutation/i;

/** X on /i/history: may this other GraphQL answer be read to see if it is the list? Not noise, not a write. */
export const isXSniffableOp = (name: string | null): boolean => !!name && !X_NOISE_OPS.has(name) && !X_WRITE_RE.test(name);

/**
 * Bookmarks asked for directly (`Bookmarks`, the query id and features X's
 * web app uses, as fieldtheory-cli's src/graphql-bookmarks.ts does, MIT),
 * when the page doesn't ask itself. The signed-in headers come from the
 * page's own requests at run time; none is written here.
 */
export const X_BOOKMARKS_QUERY_ID = 'Z9GWmP0kP2dajyckAaDUBw';
const X_BOOKMARKS_FEATURES = {
  graphql_timeline_v2_bookmark_timeline: true,
  rweb_tipjar_consumption_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  tweetypie_unmention_optimization_enabled: true,
  responsive_web_uc_gql_enabled: true,
  vibe_api_enabled: true,
  responsive_web_text_conversations_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: true,
  longform_notetweets_consumption_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  responsive_web_enhance_cards_enabled: false,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  responsive_web_media_download_video_enabled: false,
};

/** X's page size for the direct ask: 100 (a fifth of the requests of 20); the listener falls back to 20 if X refuses it. */
export const X_DIRECT_COUNT = 100;
export const X_FALLBACK_COUNT = 20;

export function xBookmarksDirectUrl(origin: string, cursor?: string, count = X_DIRECT_COUNT): string {
  const variables = { count, ...(cursor ? { cursor } : {}) };
  const query = new URLSearchParams({ variables: JSON.stringify(variables), features: JSON.stringify(X_BOOKMARKS_FEATURES) });
  return `${origin}/i/api/graphql/${X_BOOKMARKS_QUERY_ID}/Bookmarks?${query}`;
}
