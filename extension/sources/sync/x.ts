// X Bookmarks (https://x.com/i/bookmarks): the page's own `Bookmarks` GraphQL
// answers, read as you page through them. Each entry's `sortIndex` is a
// Snowflake minted when you bookmarked the post, so it decodes to the
// bookmark's time (savedAt); the post's own `created_at` is never used for it.
import { xBookmarkTime } from '../../../packages/core/src/sync/snowflake';
import { xCapture } from '../x';
import { isRecord, str, type SyncItem, type SyncPage } from './types';

/**
 * The page's own list request: `x.com/i/api/graphql/<id>/Bookmarks` or
 * `api.x.com/graphql/<id>/Bookmarks`, and the other names X uses for it
 * (`BookmarksTimeline`, `BookmarksAll`, `BookmarksSearchTimeline`,
 * `UserBookmarks`). The query id rotates;
 * the name is matched, never CreateBookmark or DeleteBookmark.
 */
export const X_BOOKMARKS_RE = /\/(?:i\/api\/)?graphql\/[^/]+\/(?:User)?Bookmarks(?:Timeline|All|SearchTimeline)?(?:\?|$)/;

/** A tweet result, unwrapped from TweetWithVisibilityResults. */
function tweetOf(result: unknown): Record<string, unknown> | null {
  if (!isRecord(result)) return null;
  if (result.__typename === 'TweetWithVisibilityResults' && isRecord(result.tweet)) return result.tweet;
  return result.__typename === 'Tweet' || isRecord(result.legacy) ? result : null;
}

function userOf(tweet: Record<string, unknown>): { handle?: string; name?: string } {
  const user = (tweet.core as { user_results?: { result?: Record<string, unknown> } } | undefined)?.user_results?.result;
  if (!isRecord(user)) return {};
  // X moved screen_name and name from `legacy` to `core` in 2025; read both.
  const core = isRecord(user.core) ? user.core : {};
  const legacy = isRecord(user.legacy) ? user.legacy : {};
  const handle = str(core.screen_name) ?? str(legacy.screen_name);
  return { handle: handle && /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : undefined, name: str(core.name) ?? str(legacy.name) };
}

function textOf(tweet: Record<string, unknown>): string | undefined {
  const note = (tweet.note_tweet as { note_tweet_results?: { result?: { text?: unknown } } } | undefined)?.note_tweet_results?.result?.text;
  const legacy = isRecord(tweet.legacy) ? tweet.legacy : {};
  const text = str(note) ?? str(legacy.full_text);
  // X ends a post's text with t.co links to its own media; they say nothing.
  return text?.replace(/\s*https:\/\/t\.co\/\w+\s*$/u, '').trim() || undefined;
}

function imageOf(tweet: Record<string, unknown>): string | undefined {
  const legacy = isRecord(tweet.legacy) ? tweet.legacy : {};
  const media = ((legacy.extended_entities ?? legacy.entities) as { media?: { media_url_https?: unknown }[] } | undefined)?.media;
  const url = str(media?.[0]?.media_url_https);
  return url && /^https:\/\/pbs\.twimg\.com\//.test(url) ? url : undefined;
}

type Timeline = { instructions?: unknown[] };

/** The bookmarks timeline in an answer (`bookmark_timeline_v2`, or the older `bookmark_timeline`), or null if this isn't one. */
function timelineOf(json: unknown): Timeline | null {
  const data = (json as { data?: { bookmark_timeline_v2?: { timeline?: Timeline }; bookmark_timeline?: { timeline?: Timeline } } } | null)?.data;
  const timeline = data?.bookmark_timeline_v2?.timeline ?? data?.bookmark_timeline?.timeline;
  return isRecord(timeline) ? timeline : null;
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
  // Not a timeline (an error, another query): says nothing about the list, so never "the end".
  if (!timeline) return { items: [], cursor: null, end: false };
  const items: SyncItem[] = [];
  let cursor: string | null = null;
  for (const entry of entriesOf(timeline)) {
    if (!isRecord(entry) || !isRecord(entry.content)) continue;
    const content = entry.content;
    if (content.cursorType === 'Bottom' || String(entry.entryId ?? '').startsWith('cursor-bottom')) {
      cursor = str(content.value) ?? cursor;
      continue;
    }
    const itemContent = isRecord(content.itemContent) ? content.itemContent : null;
    const tweet = tweetOf((itemContent?.tweet_results as { result?: unknown } | undefined)?.result);
    const id = str(tweet?.rest_id);
    if (!tweet || !id || !/^\d{1,25}$/.test(id)) continue;
    const { handle, name } = userOf(tweet);
    const { url, title, excerpt, authorName, authorHandle, image } = xCapture({ id, handle, name, text: textOf(tweet), image: imageOf(tweet) });
    const savedAt = xBookmarkTime(entry.sortIndex, { postId: id, now }) ?? undefined;
    items.push({ url, source: 'x', sourceId: id, lists: ['bookmarked'], title, excerpt, authorName, authorHandle, image, ...(savedAt ? { savedAt } : {}) });
  }
  // X ends the list with a page that has a cursor but no posts.
  return { items, cursor, end: items.length === 0 };
}

/** The next page's URL: the page's own request with `variables.cursor` set. Null if it can't be built. */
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
