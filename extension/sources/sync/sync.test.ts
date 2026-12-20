// Walker payload parsers and run state, on invented answers shaped like each
// platform's (no real accounts, posts, pins or videos).
import { describe, expect, it } from 'vitest';
import {
  isPinterestPinsPath,
  nextPinterestUrl,
  parsePinterestInitial,
  parsePinterestResponse,
  pinterestSettingsUser,
  pinterestUserPinsUrl,
  pinterestViewer,
} from './pinterest';
import { FIRST_PAGE_MS, firstPageMessage, fitMessage, tabLabel, wherePart } from './firstPage';
import { BACKFILL_KEY, CURSOR_EXPIRED, MAX_RESUME_BASE, nextSavedBackfill, parseSavedBackfills, resumableSummary, resumeStart, type SavedBackfill } from './backfill';
import { BATCH_SIZE, createSyncRun, MAX_RUN_ITEMS } from './run';
import {
  isXBookmarksOp,
  isXBookmarksRequest,
  isXSniffableOp,
  nextXBookmarksRequest,
  nextXBookmarksUrl,
  parseXBookmarks,
  withXCursor,
  X_BOOKMARKS_QUERY_ID,
  X_BOOKMARKS_RE,
  xBookmarksDirectUrl,
  xGraphqlOperation,
  xRequestCursor,
} from './x';
import { xRequestLabel } from '../../utils/syncListen';
import { continuationToken, parseYouTubeLikes, youtubeShape } from './youtube';
import { SYNC_LIST_MATCHES, syncSiteOf } from '../../utils/syncMatches';

const NOW = Date.UTC(2026, 11, 18);
// (ms − X epoch) << 22: invented Snowflakes for known instants.
const flake = (iso: string) => ((BigInt(Date.parse(iso)) - 1288834974657n) << 22n).toString();
/** When a post id says it was written. */
const postedOf = (id: string) => new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString();

const tweetEntry = (id: string, bookmarkedAt: string | null, extra: Record<string, unknown> = {}) => ({
  entryId: `tweet-${id}`,
  sortIndex: bookmarkedAt ? flake(bookmarkedAt) : undefined,
  content: {
    entryType: 'TimelineTimelineItem',
    itemContent: {
      itemType: 'TimelineTweet',
      tweet_results: {
        result: {
          __typename: 'Tweet',
          rest_id: id,
          core: { user_results: { result: { core: { screen_name: 'lee_sample', name: 'Lee Sample' }, legacy: {} } } },
          legacy: {
            full_text: 'Limewash wants three thin coats. https://t.co/Invented01',
            created_at: 'Mon Jan 01 00:00:00 +0000 2024',
            extended_entities: { media: [{ media_url_https: 'https://pbs.twimg.com/media/InventedKiln01.jpg' }] },
          },
          ...extra,
        },
      },
    },
  },
});
const xAnswer = (entries: unknown[], bottom: string | null = 'cursor-invented-2') => ({
  data: {
    bookmark_timeline_v2: {
      timeline: {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: [...entries, ...(bottom ? [{ entryId: 'cursor-bottom-1', sortIndex: '1', content: { entryType: 'TimelineTimelineCursor', cursorType: 'Bottom', value: bottom } }] : [])],
          },
        ],
      },
    },
  },
});

describe('X Bookmarks walker', () => {
  const postId = flake('2023-07-01T12:00:00.000Z');

  it('reads each bookmarked post with its own time (from its id, never sortIndex), text, author and picture', () => {
    const page = parseXBookmarks(xAnswer([tweetEntry(postId, '2024-03-15T09:30:12.345Z')]), NOW);
    expect(page.cursor).toBe('cursor-invented-2');
    expect(page.end).toBe(false);
    expect(page.items).toEqual([
      {
        url: `https://x.com/lee_sample/status/${postId}`,
        source: 'x',
        sourceId: postId,
        lists: ['bookmarked'],
        title: 'Lee Sample (@lee_sample) on X',
        excerpt: 'Limewash wants three thin coats.',
        authorName: 'Lee Sample',
        authorHandle: 'lee_sample',
        image: 'https://pbs.twimg.com/media/InventedKiln01.jpg',
        postedAt: '2023-07-01T12:00:00.000Z',
      },
    ]);
  });

  it('never reads sortIndex as a date, and X gives no time a post was bookmarked', () => {
    for (const sortIndex of [null, '2020-01-01T00:00:00.000Z', '2024-03-15T09:30:12.345Z', '2026-12-17T00:00:00.000Z']) {
      const item = parseXBookmarks(xAnswer([tweetEntry(postId, sortIndex)]), NOW).items[0]!;
      expect(item.postedAt).toBe('2023-07-01T12:00:00.000Z');
      expect(item).not.toHaveProperty('platformSavedAt');
      expect(item).not.toHaveProperty('savedAt');
    }
  });

  it('dates a post older than Snowflakes by its legacy.created_at, and drops one it can’t read', () => {
    const old = parseXBookmarks(xAnswer([tweetEntry('20', '2024-03-15T09:30:12.345Z', { legacy: { full_text: 'An invented 2006 post.', created_at: 'Tue Mar 21 20:50:14 +0000 2006' } })]), NOW).items[0]!;
    expect(old.postedAt).toBe('2006-03-21T20:50:14.000Z');
    const unreadable = parseXBookmarks(xAnswer([tweetEntry('21', null, { legacy: { full_text: 'An invented post.', created_at: 'yesterday' } })]), NOW).items[0]!;
    expect(unreadable).not.toHaveProperty('postedAt');
  });

  it('unwraps visibility wrappers, prefers a long post’s full text, reads the older user shape', () => {
    const wrapped = {
      entryId: 'tweet-9',
      sortIndex: flake('2025-01-01T00:00:00.000Z'),
      content: {
        itemContent: {
          tweet_results: {
            result: {
              __typename: 'TweetWithVisibilityResults',
              tweet: {
                rest_id: postId,
                core: { user_results: { result: { legacy: { screen_name: 'kiln_notes', name: 'Kiln Notes' } } } },
                legacy: { full_text: 'short' },
                note_tweet: { note_tweet_results: { result: { text: 'The whole long post.' } } },
              },
            },
          },
        },
      },
    };
    expect(parseXBookmarks(xAnswer([wrapped]), NOW).items[0]).toMatchObject({ authorHandle: 'kiln_notes', excerpt: 'The whole long post.' });
  });

  it('ends on a page with no posts, and builds the next request from the page’s own', () => {
    expect(parseXBookmarks(xAnswer([], 'cursor-x'), NOW).end).toBe(true);
    expect(parseXBookmarks({ errors: [{ message: 'Rate limit exceeded' }] }, NOW)).toEqual({ items: [], cursor: null, end: false });
    const template = `https://x.com/i/api/graphql/InventedQueryId/Bookmarks?variables=${encodeURIComponent(JSON.stringify({ count: 20, includePromotedContent: true }))}&features=%7B%7D`;
    const next = new URL(nextXBookmarksUrl(template, 'cursor-invented-2')!);
    expect(JSON.parse(next.searchParams.get('variables')!)).toEqual({ count: 20, includePromotedContent: true, cursor: 'cursor-invented-2' });
    expect(next.searchParams.get('features')).toBe('{}');
    expect(nextXBookmarksUrl('https://x.com/i/api/graphql/abc/Likes?variables=%7B%7D', 'c')).toBeNull();
  });

  it('matches the Bookmarks request on x.com and api.x.com, and BookmarksTimeline, but never the bookmark writes', () => {
    for (const name of ['Bookmarks', 'BookmarksTimeline', 'UserBookmarks', 'BookmarksAll', 'BookmarksSearchTimeline']) {
      expect(X_BOOKMARKS_RE.test(`/i/api/graphql/Inv3nted-Id_1/${name}`)).toBe(true);
      expect(X_BOOKMARKS_RE.test(`/graphql/Inv3nted-Id_1/${name}`)).toBe(true);
      expect(X_BOOKMARKS_RE.test(`https://api.x.com/graphql/abc/${name}?variables=%7B%7D`)).toBe(true);
    }
    expect(X_BOOKMARKS_RE.test('https://x.com/i/api/graphql/abc/Bookmarks?variables=%7B%7D')).toBe(true);
    for (const path of ['/i/api/graphql/abc/CreateBookmark', '/graphql/abc/DeleteBookmark', '/i/api/graphql/abc/BookmarkFolders', '/i/api/graphql/abc/BookmarkFolderTimeline', '/i/api/graphql/abc/UserTweets', '/i/api/graphql/abc/HomeTimeline', '/i/bookmarks', '/i/history']) {
      expect(X_BOOKMARKS_RE.test(path)).toBe(false);
    }
  });

  it('builds the next request on api.x.com and for BookmarksTimeline too', () => {
    const variables = encodeURIComponent(JSON.stringify({ count: 20 }));
    for (const template of [`https://api.x.com/graphql/InventedQueryId/Bookmarks?variables=${variables}`, `https://x.com/i/api/graphql/InventedQueryId/BookmarksTimeline?variables=${variables}`]) {
      const next = new URL(nextXBookmarksUrl(template, 'cursor-z')!);
      expect(next.origin + next.pathname).toBe(template.split('?')[0]);
      expect(JSON.parse(next.searchParams.get('variables')!)).toEqual({ count: 20, cursor: 'cursor-z' });
    }
  });

  it('knows the bookmarks list by name in any case, and never a write, count or folder', () => {
    for (const name of ['Bookmarks', 'BookmarksTimeline', 'UserBookmarks', 'bookmarksQuery', 'userBookmarksQuery', 'bookmarkTimelineQuery', 'historyBookmarksQuery', 'savedBookmarksQuery']) {
      expect(isXBookmarksOp(name)).toBe(true);
      expect(X_BOOKMARKS_RE.test(`/i/api/graphql/Inv3nted/${name}`)).toBe(true);
      expect(X_BOOKMARKS_RE.test(`/graphql/Inv3nted/${name}?variables=%7B%7D`)).toBe(true);
    }
    for (const name of ['CreateBookmark', 'DeleteBookmark', 'createBookmarkMutation', 'deleteBookmarkMutation', 'bookmarkCountQuery', 'removeBookmarkQuery', 'addBookmarkToFolderMutation', 'editBookmarkFolder', 'BookmarkFolders', 'grokTabEducationQuery', 'whoToFollowListQuery', '']) {
      expect(isXBookmarksOp(name)).toBe(false);
      expect(X_BOOKMARKS_RE.test(`/i/api/graphql/Inv3nted/${name}`)).toBe(false);
    }
    expect(isXBookmarksOp(undefined)).toBe(false);
    expect(isXBookmarksOp(`${'x'.repeat(90)}bookmark`)).toBe(false);
  });

  it('recognises a POST to /graphql by the operation named in its body', () => {
    const body = JSON.stringify({ operationName: 'historyBookmarksQuery', variables: { count: 20 } });
    expect(xGraphqlOperation(body)).toBe('historyBookmarksQuery');
    expect(isXBookmarksRequest('https://x.com/i/api/graphql', body)).toBe(true);
    expect(isXBookmarksRequest('https://api.x.com/graphql', body)).toBe(true);
    expect(isXBookmarksRequest('https://x.com/i/api/graphql', JSON.stringify({ operationName: 'createBookmarkMutation' }))).toBe(false);
    expect(isXBookmarksRequest('https://x.com/i/api/graphql', 'not json')).toBe(false);
    expect(isXBookmarksRequest('https://x.com/i/api/graphql/abc/bookmarksQuery')).toBe(true);
    expect(isXBookmarksRequest('https://x.com/i/api/graphql/abc/whoToFollowListQuery')).toBe(false);
  });

  it('pages on by GET query or POST body, and reads the cursor a request asked for', () => {
    const variables = encodeURIComponent(JSON.stringify({ count: 20 }));
    const get = { url: `https://x.com/i/api/graphql/abc/bookmarksQuery?variables=${variables}`, method: 'GET' };
    const nextGet = nextXBookmarksRequest(get, 'cursor-g')!;
    expect(nextGet.body).toBeUndefined();
    expect(JSON.parse(new URL(nextGet.url).searchParams.get('variables')!)).toEqual({ count: 20, cursor: 'cursor-g' });
    expect(xRequestCursor({ url: nextGet.url })).toBe('cursor-g');
    const post = { url: 'https://x.com/i/api/graphql', method: 'POST', body: JSON.stringify({ operationName: 'bookmarksQuery', variables: { count: 20 }, extensions: { invented: 1 } }) };
    const nextPost = nextXBookmarksRequest(post, 'cursor-p')!;
    expect(nextPost.url).toBe('https://x.com/i/api/graphql');
    expect(JSON.parse(nextPost.body!)).toEqual({ operationName: 'bookmarksQuery', variables: { count: 20, cursor: 'cursor-p' }, extensions: { invented: 1 } });
    expect(xRequestCursor({ url: post.url, body: nextPost.body })).toBe('cursor-p');
    expect(xRequestCursor({ url: post.url, body: post.body })).toBeNull();
    expect(nextXBookmarksRequest({ ...post, body: JSON.stringify({ operationName: 'whoToFollowListQuery' }) }, 'c')).toBeNull();
    expect(nextXBookmarksRequest({ url: 'https://x.com/i/api/graphql/abc/whoToFollowListQuery', method: 'GET' }, 'c')).toBeNull();
    expect(nextXBookmarksUrl(`https://x.com/i/api/graphql/abc/userBookmarksQuery?variables=${variables}`, 'c')).not.toBeNull();
  });

  it('reads a camelCase bookmarkTimelineV2 answer', () => {
    const camelEntry = {
      entryId: 'tweet-1860000000000000007',
      sortIndex: flake('2025-07-01T08:00:00.000Z'),
      content: {
        entryType: 'TimelineTimelineItem',
        itemContent: {
          tweetResults: {
            result: {
              __typename: 'Tweet',
              restId: '1860000000000000007',
              core: { userResults: { result: { core: { screenName: 'lee_sample', name: 'Lee Sample' } } } },
              legacy: { fullText: 'An invented camelCase post.', extendedEntities: { media: [{ mediaUrlHttps: 'https://pbs.twimg.com/media/InventedCamel.jpg' }] } },
            },
          },
        },
      },
    };
    const json = { data: { bookmarkTimelineV2: { timeline: { instructions: [{ entries: [camelEntry, { entry_id: 'cursor-bottom-9', content: { cursor_type: 'Bottom', value: 'cursor-camel' } }] }] } } } };
    const page = parseXBookmarks(json, NOW);
    expect(page).toMatchObject({ cursor: 'cursor-camel', end: false });
    expect(page.items[0]).toMatchObject({ sourceId: '1860000000000000007', authorHandle: 'lee_sample', image: 'https://pbs.twimg.com/media/InventedCamel.jpg', postedAt: postedOf('1860000000000000007') });
    expect(page.items[0]?.excerpt ?? page.items[0]?.title).toMatch(/invented camelCase post/);
    const viewer = { data: { viewer: { bookmarkTimeline: { timeline: { instructions: [{ entries: [camelEntry] }] } } } } };
    expect(parseXBookmarks(viewer, NOW).items.map((i) => i.sourceId)).toEqual(['1860000000000000007']);
  });

  it('reads a Relay connection of bookmarks (edges, pageInfo)', () => {
    const node = (id: string) => ({ __typename: 'Tweet', rest_id: id, core: { user_results: { result: { core: { screen_name: 'lee_sample', name: 'Lee Sample' } } } }, legacy: { full_text: `Invented relay post ${id}.` } });
    const json = (hasNextPage: boolean) => ({
      data: { viewer: { bookmarks: { edges: [{ node: node('1860000000000000011'), cursor: 'e1', sortIndex: flake('2025-08-01T00:00:00.000Z') }, { node: { tweet_results: { result: node('1860000000000000010') } }, cursor: 'e2' }], pageInfo: { endCursor: 'relay-next', hasNextPage } } } },
    });
    const page = parseXBookmarks(json(true), NOW);
    expect(page.items.map((i) => i.sourceId)).toEqual(['1860000000000000011', '1860000000000000010']);
    expect(page.items[0]?.postedAt).toBe(postedOf('1860000000000000011'));
    expect(page.items[0]?.postedAt).not.toBe('2025-08-01T00:00:00.000Z'); // its edge's sortIndex
    expect(page).toMatchObject({ cursor: 'relay-next', end: false });
    expect(parseXBookmarks(json(false), NOW)).toMatchObject({ cursor: null, end: true });
    expect(parseXBookmarks({ data: { bookmarks: { edges: [], pageInfo: { hasNextPage: true, endCursor: 'x' } } } }, NOW)).toEqual({ items: [], cursor: null, end: true });
  });

  it('labels the requests it saw with nothing personal in them', () => {
    expect(xRequestLabel('/i/api/graphql/Inv3nted/grokTabEducationQuery')).toBe('grokTabEducationQuery');
    expect(xRequestLabel('/i/api/graphql', JSON.stringify({ operationName: 'historyBookmarksQuery' }))).toBe('historyBookmarksQuery');
    expect(xRequestLabel('/i/api/2/timeline/bookmark/1860000000000000001.json')).toBe('api:/2/timeline/bookmark/:id');
    expect(xRequestLabel('/i/api/1.1/users/12345678/x')).toBe('api:/1.1/users/:id/x');
    expect(xRequestLabel('/home')).toBeNull();
  });

  it('asks for bookmarks directly with X’s own Bookmarks query, and pages on from it', () => {
    const first = new URL(xBookmarksDirectUrl('https://x.com'));
    expect(first.origin + first.pathname).toBe(`https://x.com/i/api/graphql/${X_BOOKMARKS_QUERY_ID}/Bookmarks`);
    expect(X_BOOKMARKS_RE.test(first.pathname)).toBe(true);
    expect(JSON.parse(first.searchParams.get('variables')!)).toEqual({ count: 100 });
    const features = JSON.parse(first.searchParams.get('features')!) as Record<string, boolean>;
    expect(features.graphql_timeline_v2_bookmark_timeline).toBe(true);
    expect(Object.values(features).every((v) => typeof v === 'boolean')).toBe(true);
    const second = new URL(xBookmarksDirectUrl('https://x.com', 'cursor-2', 50));
    expect(JSON.parse(second.searchParams.get('variables')!)).toEqual({ count: 50, cursor: 'cursor-2' });
    // Paging from the direct request keeps its features and sets the cursor.
    const next = new URL(nextXBookmarksUrl(first.toString(), 'cursor-3')!);
    expect(JSON.parse(next.searchParams.get('variables')!)).toEqual({ count: 100, cursor: 'cursor-3' });
    expect(next.searchParams.get('features')).toBe(first.searchParams.get('features'));
    // No sign-in header or token is part of it.
    expect(first.toString()).not.toMatch(/bearer|authorization|AAAA/i);
  });

  it('pages a request known to be the list by cursor or after, whatever its name', () => {
    const get = { url: `https://x.com/i/api/graphql/abc/historyTimelineQuery?variables=${encodeURIComponent(JSON.stringify({ first: 20, after: 'a1' }))}`, method: 'GET' };
    expect(nextXBookmarksRequest(get, 'a2')).toBeNull(); // not named for bookmarks
    const paged = withXCursor(get, 'a2')!;
    expect(JSON.parse(new URL(paged.url).searchParams.get('variables')!)).toEqual({ first: 20, after: 'a2' });
    expect(xRequestCursor({ url: paged.url })).toBe('a2');
    const post = { url: 'https://x.com/i/api/graphql', method: 'POST', body: JSON.stringify({ operationName: 'historyQuery', variables: { after: null, first: 20 } }) };
    const pagedPost = withXCursor(post, 'a3')!;
    expect(JSON.parse(pagedPost.body!).variables).toEqual({ after: 'a3', first: 20 });
    expect(xRequestCursor({ url: post.url, body: pagedPost.body })).toBe('a3');
    expect(withXCursor({ url: 'https://x.com/i/api/graphql', method: 'POST', body: '{not json' }, 'c')).toBeNull();
  });

  it('reads another history query only if it isn’t sidebar noise or a write', () => {
    for (const name of ['historyTimelineQuery', 'userHistoryQuery', 'Bookmarks']) expect(isXSniffableOp(name)).toBe(true);
    for (const name of ['grokTabEducationQuery', 'whoToFollowListQuery', 'exploreSidebarQuery', 'threadSidebarUsersQuery', 'videoPreferencesQuery', 'earlyActiveUserRequest', 'createBookmarkMutation', 'removeHistoryItem']) {
      expect(isXSniffableOp(name)).toBe(false);
    }
    expect(isXSniffableOp(null)).toBe(false);
  });

  it('reads the older bookmark_timeline shape', () => {
    const v2 = xAnswer([tweetEntry('1860000000000000001', '2025-06-01T12:00:00.000Z')]);
    const older = { data: { bookmark_timeline: v2.data.bookmark_timeline_v2 } };
    const page = parseXBookmarks(older, NOW);
    expect(page.items.map((i) => i.sourceId)).toEqual(['1860000000000000001']);
    expect(page.items[0]?.postedAt).toBe(postedOf('1860000000000000001'));
    expect(page.cursor).toBe('cursor-invented-2');
    expect(page.end).toBe(false);
  });

  it('never calls an answer that isn’t a bookmarks timeline the end', () => {
    for (const json of [null, {}, 'text', { data: {} }, { data: { home: { home_timeline_urt: { instructions: [] } } } }, { data: { bookmark_timeline_v2: {} } }]) {
      expect(parseXBookmarks(json, NOW)).toEqual({ items: [], cursor: null, end: false });
    }
  });
});

const pin = (id: string, savedAt: string, extra: Record<string, unknown> = {}) => ({
  type: 'pin',
  id,
  created_at: savedAt,
  title: `Invented pin ${id}`,
  description: 'An invented description.',
  images: { '236x': { url: `https://i.pinimg.com/236x/aa/bb/${id}.jpg` }, '736x': { url: `https://i.pinimg.com/736x/aa/bb/${id}.jpg` } },
  board: { id: '900', name: 'Kitchen  ideas' },
  pinner: { username: 'sample_saver', full_name: 'Sam Saver' },
  ...extra,
});

describe('Pinterest saved pins walker', () => {
  it('reads pins with their saved time and board, newest first', () => {
    const page = parsePinterestResponse(
      { resource_response: { data: [pin('4400000000000002', 'Tue, 03 Mar 2026 10:00:00 +0000'), pin('4400000000000001', 'Thu, 05 Mar 2020 18:21:33 +0000')], bookmark: 'Y2JVSG81V2sxcmNHRkdWW' } },
      { username: 'sample_saver', now: NOW },
    );
    expect(page.cursor).toBe('Y2JVSG81V2sxcmNHRkdWW');
    expect(page.items[1]).toEqual({
      url: 'https://www.pinterest.com/pin/4400000000000001/',
      source: 'pinterest',
      sourceId: '4400000000000001',
      lists: ['saved', 'board:Kitchen ideas'],
      title: 'Invented pin 4400000000000001',
      description: 'An invented description.',
      image: 'https://i.pinimg.com/736x/aa/bb/4400000000000001.jpg',
      authorName: 'Sam Saver',
      platformSavedAt: '2020-03-05T18:21:33.000Z',
    });
  });

  it('drops ads, other people’s pins and bad dates, and ends on -end-', () => {
    const page = parsePinterestResponse(
      {
        resource_response: {
          data: [
            pin('1', 'Tue, 03 Mar 2026 10:00:00 +0000', { is_promoted: true }),
            pin('2', 'Tue, 03 Mar 2026 10:00:00 +0000', { pinner: { username: 'someone_else' } }),
            pin('3', 'not a date'),
            { type: 'board', id: '4' },
          ],
          bookmark: '-end-',
        },
      },
      { username: 'sample_saver', now: NOW },
    );
    expect(page.items.map((i) => i.sourceId)).toEqual(['3']);
    expect(page.items[0]?.platformSavedAt).toBeUndefined();
    expect(page.end).toBe(true);
  });

  it('reads the first page from the HTML’s JSON, the viewer, and builds the next request', () => {
    const initial = {
      context: { user: { username: 'sample_saver' } },
      initialReduxState: {
        pins: { a: pin('11', 'Mon, 01 Jan 2024 00:00:00 +0000'), b: pin('12', 'Mon, 01 Jan 2025 00:00:00 +0000') },
        resources: { UserPinsResource: { 'key-1': { nextBookmark: 'bm-2' } } },
      },
    };
    expect(pinterestViewer(initial)).toBe('sample_saver');
    expect(parsePinterestInitial(initial, { username: 'sample_saver', now: NOW })).toMatchObject({ cursor: 'bm-2', end: false, items: [{ sourceId: '12' }, { sourceId: '11' }] });
    const template = `https://www.pinterest.com/resource/UserPinsResource/get/?source_url=%2Fsample_saver%2Fpins%2F&data=${encodeURIComponent(JSON.stringify({ options: { username: 'sample_saver', page_size: 25 }, context: {} }))}`;
    const next = new URL(nextPinterestUrl(template, 'bm-3')!);
    expect(JSON.parse(next.searchParams.get('data')!).options).toEqual({ username: 'sample_saver', page_size: 25, bookmarks: ['bm-3'] });
  });

  it('ignores a failed or empty answer instead of ending, reads the cursor from the request, ends on -end-', () => {
    const opts = { username: 'sample_saver', now: NOW };
    const quiet = { items: [], cursor: null, end: false };
    expect(parsePinterestResponse({ resource_response: { status: 'failure', message: 'Invented failure' } }, opts)).toEqual(quiet);
    expect(parsePinterestResponse({ resource_response: { status: 'success', data: [] } }, opts)).toEqual(quiet);
    expect(parsePinterestResponse({ resource_response: { data: null } }, opts)).toEqual(quiet);
    expect(parsePinterestResponse({}, opts)).toEqual(quiet);
    expect(parsePinterestResponse(null, opts)).toEqual(quiet);
    const fromRequest = parsePinterestResponse({ resource: { options: { bookmarks: ['bm-from-request'] } }, resource_response: { data: [pin('31', 'Mon, 01 Jan 2024 00:00:00 +0000')] } }, opts);
    expect(fromRequest).toMatchObject({ cursor: 'bm-from-request', end: false, items: [{ sourceId: '31' }] });
    expect(parsePinterestResponse({ resource_response: { data: [], bookmark: '-end-' } }, opts)).toEqual({ items: [], cursor: null, end: true });
    // A last page with pins and no cursor is the end; so is one holding only ads.
    expect(parsePinterestResponse({ resource_response: { data: [pin('32', 'Mon, 01 Jan 2024 00:00:00 +0000')] } }, opts).end).toBe(true);
    expect(parsePinterestResponse({ resource_response: { data: [pin('33', 'Mon, 01 Jan 2024 00:00:00 +0000', { is_promoted: true })] } }, opts)).toEqual({ items: [], cursor: null, end: true });
    // A real cursor wins over the request's.
    expect(parsePinterestResponse({ resource: { options: { bookmarks: ['old'] } }, resource_response: { data: [], bookmark: 'new' } }, opts).cursor).toBe('new');
  });

  it('never calls an empty or modern first-page script the end', () => {
    for (const json of [null, {}, { props: {} }, { props: { initialReduxState: {} } }, { initialReduxState: { pins: {} } }, { props: { initialReduxState: { pins: {}, resources: { UserPinsResource: {} } } } }, { context: { user: { username: 'sample_saver' } }, experiments: {} }]) {
      expect(parsePinterestInitial(json, { username: 'sample_saver', now: NOW })).toEqual({ items: [], cursor: null, end: false });
    }
  });

  it('calls the first page the end only on an explicit -end-', () => {
    const ended = (entry: Record<string, unknown>) => parsePinterestInitial({ props: { initialReduxState: { pins: { a: pin('21', 'Mon, 01 Jan 2024 00:00:00 +0000') }, resources: { UserPinsResource: { k: entry } } } } }, { username: 'sample_saver', now: NOW });
    expect(ended({ nextBookmark: '-end-' })).toMatchObject({ end: true, cursor: null, items: [{ sourceId: '21' }] });
    expect(ended({ bookmarks: ['-end-'] }).end).toBe(true);
    expect(ended({ nextBookmark: 'bm-9' })).toMatchObject({ end: false, cursor: 'bm-9' });
    expect(ended({}).end).toBe(false);
  });

  it('finds the viewer in every shape the page uses, and in the settings answer', () => {
    expect(pinterestViewer({ context: { user: { username: 'sample_saver' } } })).toBe('sample_saver');
    expect(pinterestViewer({ props: { context: { user: { username: 'sample.saver_2' } } } })).toBe('sample.saver_2');
    expect(pinterestViewer({ initialReduxState: { viewer: { username: 'viewer_a' } } })).toBe('viewer_a');
    expect(pinterestViewer({ props: { initialReduxState: { viewer: { username: 'viewer_b' } } } })).toBe('viewer_b');
    expect(pinterestViewer({ context: { user: { username: 'bad name/../' } } })).toBeNull();
    expect(pinterestViewer({ context: { user: {} } })).toBeNull();
    expect(pinterestViewer(null)).toBeNull();
    expect(pinterestSettingsUser({ resource_response: { data: { username: 'sample_saver' } } })).toBe('sample_saver');
    expect(pinterestSettingsUser({ resource_response: { data: null } })).toBeNull();
    expect(pinterestSettingsUser({ resource_response: { data: { username: '<script>' } } })).toBeNull();
  });

  it('accepts your pins page in each spelling, and asks for it directly', () => {
    for (const path of ['/sample.saver/_pins/', '/sample.saver/_pins', '/sample.saver/pins/', '/Sample.Saver/PINS', '/sample.saver/_saved/', '/sample.saver/_saved']) {
      expect(isPinterestPinsPath(path, 'sample.saver')).toBe(true);
    }
    for (const path of ['/sample.saver/', '/sampleXsaver/_pins/', '/someone_else/_pins/', '/sample.saver/board-name/', '/sample.saver/_pins/extra']) {
      expect(isPinterestPinsPath(path, 'sample.saver')).toBe(false);
    }
    const url = new URL(pinterestUserPinsUrl('https://www.pinterest.com', 'sample_saver'));
    expect(url.pathname).toBe('/resource/UserPinsResource/get/');
    expect(url.searchParams.get('source_url')).toBe('/sample_saver/_pins/');
    expect(JSON.parse(url.searchParams.get('data')!)).toEqual({ options: { username: 'sample_saver', field_set_key: 'grid_item', pin_filter: null, page_size: 25 }, context: {} });
    const next = new URL(nextPinterestUrl(url.toString(), 'bm-2')!);
    expect(JSON.parse(next.searchParams.get('data')!).options.bookmarks).toEqual(['bm-2']);
  });
});

const video = (id: string, title: string) => ({
  playlistVideoRenderer: {
    videoId: id,
    title: { runs: [{ text: title }] },
    shortBylineText: { runs: [{ text: 'Invented Channel' }] },
    lengthText: { simpleText: '12:34' },
    index: { simpleText: '1' },
  },
});
const continuation = (token: string) => ({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } } });

describe('YouTube liked videos walker', () => {
  it('reads ytInitialData in liked order, with no date at all', () => {
    const initial = {
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [{ playlistVideoListRenderer: { contents: [video('aaaaaaaaaa1', 'Newest like'), video('aaaaaaaaaa2', 'Older like'), continuation('ct-1')] } }] } }] } } } }],
        },
      },
      sidebar: { playlistSidebarRenderer: { items: [video('zzzzzzzzzzz', 'not a like')] } },
    };
    const page = parseYouTubeLikes(initial);
    expect(page.items.map((i) => i.sourceId)).toEqual(['aaaaaaaaaa1', 'aaaaaaaaaa2']);
    expect(page.items[0]).toEqual({
      url: 'https://www.youtube.com/watch?v=aaaaaaaaaa1',
      source: 'youtube',
      sourceId: 'aaaaaaaaaa1',
      lists: ['liked'],
      title: 'Newest like',
      authorName: 'Invented Channel',
      description: 'Invented Channel · 12:34',
      image: 'https://i.ytimg.com/vi/aaaaaaaaaa1/hqdefault.jpg',
    });
    expect(page.items.every((i) => i.platformSavedAt === undefined && i.postedAt === undefined)).toBe(true);
    expect(page.cursor).toBe('ct-1');
  });

  it('reads browse continuations and ends when there is no further token', () => {
    const more = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [video('aaaaaaaaaa3', 'Third'), { notAVideo: true }] } }] };
    expect(parseYouTubeLikes(more)).toMatchObject({ items: [{ sourceId: 'aaaaaaaaaa3' }], cursor: null, end: true });
    expect(parseYouTubeLikes({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [{ playlistVideoRenderer: { videoId: 'bad' } }] } }] }).items).toEqual([]);
  });

  it('finds the continuation token however YouTube wraps it', () => {
    expect(continuationToken({ continuationEndpoint: { continuationCommand: { token: 'direct' } } })).toBe('direct');
    expect(
      continuationToken({
        continuationEndpoint: {
          commandExecutorCommand: { commands: [{ signalServiceEndpoint: { signal: 'CLIENT_SIGNAL' } }, { continuationCommand: { token: 'wrapped', request: 'CONTINUATION_REQUEST_TYPE_BROWSE' } }] },
        },
      }),
    ).toBe('wrapped');
    expect(continuationToken({ button: { buttonRenderer: { command: { continuationCommand: { token: 'nested' } } } } })).toBe('nested');
    expect(continuationToken({ nextContinuationData: { continuation: 'legacy' } })).toBe('legacy');
    expect(continuationToken({ trigger: 'CONTINUATION_TRIGGER_ON_ITEM_SHOWN' })).toBeNull();
    let deep: Record<string, unknown> = { continuationCommand: { token: 'too-deep' } };
    for (let i = 0; i < 20; i++) deep = { a: deep };
    expect(continuationToken(deep)).toBeNull();
  });

  it('walks past 100 likes: each page’s wrapped token leads to the next, and the last has none', () => {
    const wrapped = (token: string) => ({
      continuationItemRenderer: {
        trigger: 'CONTINUATION_TRIGGER_ON_ITEM_SHOWN',
        continuationEndpoint: { commandExecutorCommand: { commands: [{ continuationCommand: { token, request: 'CONTINUATION_REQUEST_TYPE_BROWSE' } }] } },
      },
    });
    const id = (n: number) => `vid${String(n).padStart(8, '0')}`;
    const pageOf = (from: number, token: string | null) => ({
      onResponseReceivedActions: [
        { appendContinuationItemsAction: { continuationItems: [...Array.from({ length: 100 }, (_, i) => video(id(from + i), `Like ${from + i}`)), ...(token ? [wrapped(token)] : [])] } },
      ],
    });
    const first = parseYouTubeLikes(pageOf(0, 'ct-2'));
    const second = parseYouTubeLikes(pageOf(100, 'ct-3'));
    const last = parseYouTubeLikes(pageOf(200, null));
    expect([first.cursor, first.end, second.cursor, second.end, last.cursor, last.end]).toEqual(['ct-2', false, 'ct-3', false, null, true]);
    const all = [...first.items, ...second.items, ...last.items].map((i) => i.sourceId);
    expect(all).toHaveLength(300);
    expect(new Set(all).size).toBe(300);
    expect(all[100]).toBe(id(100));
  });

  it('ignores browse answers that aren’t the liked list, but ends on a real last continuation', () => {
    const guide = { items: [{ guideSectionRenderer: { items: [{ guideEntryRenderer: { title: 'Home' } }] } }] };
    const menu = { actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: { sections: [] } } } }] };
    const shelf = { contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { richGridRenderer: { contents: [] } } } }] } } };
    for (const json of [guide, menu, shelf, {}, { responseContext: { visitorData: 'invented' } }]) {
      expect(parseYouTubeLikes(json)).toEqual({ items: [], cursor: null, end: false });
    }
    expect(parseYouTubeLikes({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [] } }] })).toEqual({ items: [], cursor: null, end: true });
    expect(parseYouTubeLikes({ onResponseReceivedActions: [{ appendContinuationItemsAction: {} }] }).end).toBe(true);
    expect(parseYouTubeLikes({ contents: { playlistVideoListRenderer: { contents: [] } } }).end).toBe(true);
  });

  it('keeps the playlist’s own token when another section’s continuation comes after it', () => {
    const stray = { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'ct-WRONG-chips' } } } };
    const initial = {
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      { itemSectionRenderer: { contents: [{ playlistVideoListRenderer: { contents: [video('aaaaaaaaaa1', 'One'), video('aaaaaaaaaa2', 'Two'), continuation('ct-playlist')] } }] } },
                      { itemSectionRenderer: { contents: [stray, video('zzzzzzzzzz1', 'A shelf, not a like')] } },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
      onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [stray] } }],
      secondaryContents: stray,
    };
    const page = parseYouTubeLikes(initial);
    expect(page.cursor).toBe('ct-playlist');
    expect(page.end).toBe(false);
    expect(page.items.map((i) => i.sourceId)).toEqual(['aaaaaaaaaa1', 'aaaaaaaaaa2']);
  });

  it('reads only a continuation’s continuationItems', () => {
    const answer = {
      responseContext: { serviceTrackingParams: [{ params: [{ key: 'invented', value: 'x' }] }] },
      onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [video('aaaaaaaaab1', 'Next'), continuation('ct-next')] } }],
      engagementPanels: [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'ct-WRONG-panel' } } } }, video('zzzzzzzzzz2', 'Panel video')],
    };
    expect(parseYouTubeLikes(answer)).toEqual({ items: [expect.objectContaining({ sourceId: 'aaaaaaaaab1' })], cursor: 'ct-next', end: false });
    const reload = { onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [video('aaaaaaaaab2', 'Reloaded'), continuation('ct-r')] } }] };
    expect(parseYouTubeLikes(reload)).toMatchObject({ items: [{ sourceId: 'aaaaaaaaab2' }], cursor: 'ct-r', end: false });
    expect(continuationToken({ reloadContinuationData: { continuation: 'ct-reload' } })).toBe('ct-reload');
  });

  it('describes an answer’s shape for a stop note with keys only, never titles or tokens', () => {
    const initial = { contents: { playlistVideoListRenderer: { contents: [video('aaaaaaaaaa1', 'A private title'), { somethingNewRenderer: { token: 'secret-ish' } }] } }, responseContext: {} };
    const shape = youtubeShape(initial);
    expect(shape).toBe('last entry keys: somethingNewRenderer; continuationItemViewModel: no; continuationItemRenderer: no; top-level keys: contents,responseContext');
    expect(shape).not.toMatch(/private|secret|aaaa/);
    expect(youtubeShape({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [] } }] })).toBe(
      'no list entries; continuationItemViewModel: no; continuationItemRenderer: no; top-level keys: onResponseReceivedActions',
    );
    expect(youtubeShape(null).length).toBeLessThanOrEqual(200);
  });

  // YouTube's 2026 playlist layout: lockupViewModel videos, then a continuationItemViewModel (invented ids and tokens).
  const lockup = (id: string) => ({
    lockupViewModel: {
      contentId: id,
      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      metadata: { lockupMetadataViewModel: { title: { content: `Invented ${id}` }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Invented Channel' } }] }] } } } },
    },
  });
  const viewModelContinuation = (token: string) => ({
    continuationItemViewModel: {
      trigger: 'CONTINUATION_TRIGGER_ON_ITEM_SHOWN',
      continuationCommand: { innertubeCommand: { clickTrackingParams: 'invented-tracking', continuationCommand: { token, request: 'CONTINUATION_REQUEST_TYPE_BROWSE' } } },
    },
  });
  const id2026 = (n: number) => `lk${String(n).padStart(9, '0')}`;
  const page2026 = (n: number, token: string | null, stray = true) => ({
    responseContext: {},
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    { itemSectionRenderer: { contents: [...Array.from({ length: n }, (_, i) => lockup(id2026(i))), ...(token ? [viewModelContinuation(token)] : [])] } },
                    // A shelf with a lockup and its own continuation: never the list's.
                    ...(stray ? [{ itemSectionRenderer: { contents: [lockup('zzzzzzzzzz9'), viewModelContinuation('ct-WRONG-shelf')] } }] : []),
                  ],
                },
              },
            },
          },
        ],
      },
    },
    header: { pageHeaderRenderer: {} },
    metadata: {},
    trackingParams: 'invented',
    topbar: { continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token: 'ct-WRONG-topbar' } } } } },
  });

  it('reads the 2026 layout: lockup videos and the continuationItemViewModel beside them', () => {
    const page = parseYouTubeLikes(page2026(100, 'ct-page-2'));
    expect(page.items).toHaveLength(100);
    expect(page.items[0]).toMatchObject({ sourceId: id2026(0), title: `Invented ${id2026(0)}`, authorName: 'Invented Channel' });
    expect(page.items.some((i) => i.sourceId === 'zzzzzzzzzz9')).toBe(false);
    expect(page).toMatchObject({ cursor: 'ct-page-2', end: false });
    expect(continuationToken(viewModelContinuation('nested').continuationItemViewModel)).toBe('nested');
  });

  it('reads 2026 continuation pages: the next token, or the end', () => {
    const more = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [lockup('lk000000100'), lockup('lk000000101'), viewModelContinuation('ct-page-3')] } }] };
    expect(parseYouTubeLikes(more)).toMatchObject({ items: [{ sourceId: 'lk000000100' }, { sourceId: 'lk000000101' }], cursor: 'ct-page-3', end: false });
    const reload = { onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [lockup('lk000000102'), viewModelContinuation('ct-page-4')] } }] };
    expect(parseYouTubeLikes(reload)).toMatchObject({ cursor: 'ct-page-4', end: false });
    const last = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [lockup('lk000000103')] } }] };
    expect(parseYouTubeLikes(last)).toMatchObject({ items: [{ sourceId: 'lk000000103' }], cursor: null, end: true });
    // A 2026 page 1 with no continuation: a short list, all read, the end.
    expect(parseYouTubeLikes(page2026(3, null, false))).toMatchObject({ cursor: null, end: true });
  });

  it('still ignores browse answers that aren’t the list', () => {
    for (const json of [{ responseContext: {}, items: [{ guideSectionRenderer: {} }] }, { actions: [{ openPopupAction: {} }] }, {}]) {
      expect(parseYouTubeLikes(json)).toEqual({ items: [], cursor: null, end: false });
    }
  });

  it('describes a 2026 page by where its lockups are and what follows the last one', () => {
    const shape = youtubeShape(page2026(100, 'ct-SECRET'));
    expect(shape).toMatch(/^100 lockups in contents; last entry keys: lockupViewModel; next: continuationItemViewModel; continuationItemViewModel: yes/);
    expect(shape).not.toMatch(/SECRET|Invented|lk0/);
    expect(youtubeShape(page2026(5, null, false))).toMatch(/^5 lockups in contents; last entry keys: lockupViewModel; next: none; continuationItemViewModel: no/); // the topbar's is never read
  });

  it('reads the older nextContinuationData beside the list', () => {
    const page = parseYouTubeLikes({ contents: { playlistVideoListRenderer: { contents: [video('aaaaaaaaaa4', 'Fourth')], continuations: [{ nextContinuationData: { continuation: 'ct-old' } }] } } });
    expect(page).toMatchObject({ items: [{ sourceId: 'aaaaaaaaaa4' }], cursor: 'ct-old', end: false });
  });
});

describe('sync run', () => {
  const items = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://x.com/i/web/status/${from + i}`, source: 'x', sourceId: String(from + i), lists: ['bookmarked'] }));

  it('numbers items in walk order, drops repeats, and sends full batches then the rest', () => {
    const run = createSyncRun('x', 'incremental');
    expect(run.addPage({ items: items(1, 30), cursor: 'c', end: false })).toBe(30);
    expect(run.addPage({ items: items(25, 10), cursor: 'c', end: true })).toBe(4);
    const first = run.nextBatch();
    expect(first).toHaveLength(BATCH_SIZE);
    expect(first.map((i) => i.position)).toEqual(Array.from({ length: BATCH_SIZE }, (_, i) => i));
    expect(run.nextBatch()).toEqual([]);
    expect(run.nextBatch(true)).toHaveLength(9);
    expect(run.listEnded).toBe(true);
  });

  it('stops an incremental run at the watermark and drops what was queued after it', () => {
    const run = createSyncRun('pinterest', 'incremental');
    run.addPage({ items: items(1, 60), cursor: 'c', end: false });
    run.nextBatch();
    expect(run.applyResults(Array.from({ length: 25 }, (_, index) => ({ index, status: 'skipped' as const })))).toBe(true);
    run.stop('watermark');
    expect(run.pending).toBe(0);
    expect(run.progress('done')).toMatchObject({ source: 'pinterest', phase: 'done', scanned: 60, inserted: 0, skipped: 25, stoppedReason: 'watermark' });
  });

  it('never stops a full backfill at the watermark', () => {
    const run = createSyncRun('youtube', 'full');
    expect(run.applyResults(Array.from({ length: 200 }, (_, index) => ({ index, status: 'skipped' as const })))).toBe(false);
  });
});

describe('a run with no first page', () => {
  it('reads a tab label X draws twice once, and fits a message at a word', () => {
    expect(tabLabel('BookmarksBookmarks')).toBe('Bookmarks');
    expect(tabLabel(' Likes  Likes ')).toBe('Likes Likes');
    expect(tabLabel('LikesLikes')).toBe('Likes');
    expect(tabLabel('History')).toBe('History');
    expect(tabLabel('A long tab label that keeps going')).toBe('A long tab label that ke');
    expect(tabLabel('')).toBe('');
    expect(fitMessage('short')).toBe('short');
    const long = `X sent no bookmarks. ${'alphaQuery, '.repeat(40)}end`;
    const fitted = fitMessage(long);
    expect(fitted.length).toBeLessThanOrEqual(300);
    expect(fitted.endsWith('…')).toBe(true);
    expect(fitted).toMatch(/alphaQuery…$/);
  });

  it('says whether the tab ever connected, and where it is (host and path only)', () => {
    expect(wherePart('https://x.com/i/bookmarks?invented=1#top')).toBe('x.com/i/bookmarks');
    expect(wherePart(undefined)).toBeNull();
    expect(wherePart('not a url')).toBeNull();
    expect(firstPageMessage('x', false, 'x.com/i/bookmarks')).toBe('The X tab never connected (on x.com/i/bookmarks). Reload the extension in chrome://extensions and try again.');
    expect(firstPageMessage('pinterest', false, null)).toBe('The Pinterest tab never connected. Reload the extension in chrome://extensions and try again.');
    expect(firstPageMessage('x', true, 'x.com/i/bookmarks')).toBe(`No bookmarks received from x.com/i/bookmarks in ${FIRST_PAGE_MS / 1000} s. Open x.com/i/history in a tab and click Sync again.`);
    expect(firstPageMessage('youtube', true, null)).toMatch(/^No liked videos received in 25 s\. Open youtube\.com\/playlist\?list=LL/);
    for (const source of ['x', 'pinterest', 'youtube'] as const) {
      expect(firstPageMessage(source, true, 'example.com/a/b').length).toBeLessThanOrEqual(300);
      expect(firstPageMessage(source, false, 'example.com/a/b').length).toBeLessThanOrEqual(300);
    }
  });
});

describe('sync tabs', () => {
  it('match every X page (X moved Bookmarks to /i/history), any Pinterest page and YouTube playlists', () => {
    expect(SYNC_LIST_MATCHES).toEqual(expect.arrayContaining(['https://x.com/*', 'https://twitter.com/*', 'https://*.pinterest.com/*', 'https://www.youtube.com/playlist*']));
    expect(SYNC_LIST_MATCHES).not.toContain('https://x.com/i/bookmarks*');
    expect(syncSiteOf('x.com')).toBe('x');
    expect(syncSiteOf('www.pinterest.com')).toBe('pinterest');
    expect(syncSiteOf('www.youtube.com')).toBe('youtube');
    expect(syncSiteOf('example.com')).toBeNull();
  });
});

describe('X page size', () => {
  it('asks for 100 a page by default, 20 when told, and from a saved cursor', () => {
    const vars = (url: string) => JSON.parse(new URL(url).searchParams.get('variables')!) as unknown;
    expect(vars(xBookmarksDirectUrl('https://x.com'))).toEqual({ count: 100 });
    expect(vars(xBookmarksDirectUrl('https://x.com', undefined, 20))).toEqual({ count: 20 });
    expect(vars(xBookmarksDirectUrl('https://x.com', 'saved-cursor'))).toEqual({ count: 100, cursor: 'saved-cursor' });
    expect(vars(xBookmarksDirectUrl('https://x.com', 'saved-cursor', 20))).toEqual({ count: 20, cursor: 'saved-cursor' });
    // Paging on from a count-20 request keeps 20.
    expect(vars(nextXBookmarksUrl(xBookmarksDirectUrl('https://x.com', undefined, 20), 'c2')!)).toEqual({ count: 20, cursor: 'c2' });
  });
});

describe('Pinterest resume', () => {
  it('asks for the page at a saved cursor, and the first page without one', () => {
    const data = (url: string) => JSON.parse(new URL(url).searchParams.get('data')!) as { options: Record<string, unknown> };
    expect(data(pinterestUserPinsUrl('https://www.pinterest.com', 'sample_saver', 'bm-saved')).options).toEqual({ username: 'sample_saver', field_set_key: 'grid_item', pin_filter: null, page_size: 25, bookmarks: ['bm-saved'] });
    expect(data(pinterestUserPinsUrl('https://www.pinterest.com', 'sample_saver')).options).not.toHaveProperty('bookmarks');
  });
});

describe('resume point', () => {
  const items = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://x.com/i/web/status/${from + i}`, source: 'x', sourceId: String(from + i), lists: ['bookmarked'] }));
  const results = (n: number) => Array.from({ length: n }, (_, index) => ({ index, status: 'skipped' as const }));

  it('is the latest page cursor every item before which was sent', () => {
    const run = createSyncRun('x', 'full');
    run.addPage({ items: items(1, 20), cursor: 'c1', end: false });
    run.addPage({ items: items(21, 20), cursor: 'c2', end: false });
    expect(run.resumePoint()).toBeNull(); // nothing sent yet
    run.applyResults(results(run.nextBatch().length)); // 25 sent: page 1 (20) done, page 2 not
    expect(run.resumePoint()).toEqual({ cursor: 'c1', scanned: 20 });
    run.applyResults(results(run.nextBatch(true).length)); // the other 15
    expect(run.resumePoint()).toEqual({ cursor: 'c2', scanned: 40 });
  });

  it('continues a resumed run’s positions and counts from where the last one got', () => {
    const run = createSyncRun('youtube', 'resume', { positionBase: 15493 });
    run.addPage({ items: items(1, 30), cursor: 'c9', end: false });
    expect(run.nextBatch()[0]?.position).toBe(15493);
    run.applyResults(results(25));
    run.applyResults(results(run.nextBatch(true).length));
    expect(run.resumePoint()).toEqual({ cursor: 'c9', scanned: 15523 });
  });

  it('a resumed run never stops at the watermark, and a capped one says so without ending the list', () => {
    const resumed = createSyncRun('x', 'resume');
    expect(resumed.applyResults(results(500))).toBe(false);
    const big = createSyncRun('x', 'full');
    big.addPage({ items: items(1, MAX_RUN_ITEMS + 5), cursor: 'c', end: false });
    expect(big.capped).toBe(true);
    expect(big.listEnded).toBe(false);
  });
});

describe('saved backfill cursors', () => {
  const now = '2026-12-18T20:00:00.000Z';
  const anchor = { startedAt: '2026-12-18T19:00:00.000Z', orderBase: -100500 };
  const previous: SavedBackfill = { cursor: 'old', savedAt: '2026-12-17T10:00:00.000Z', scanned: 9000, anchor };
  const point = { cursor: 'new', scanned: 15493 };

  it('saves where an early stop got to, for full and resumed runs', () => {
    for (const reason of ['no-progress', 'rate-limited', 'cancelled', 'login', 'error'] as const) {
      expect(nextSavedBackfill(undefined, { mode: 'full', reason, point, anchor, now })).toEqual({ cursor: 'new', savedAt: now, scanned: 15493, anchor });
      expect(nextSavedBackfill(previous, { mode: 'resume', reason, point, anchor, now })).toMatchObject({ cursor: 'new', scanned: 15493 });
    }
  });

  it('clears it at the end of the list, or when the saved cursor expired', () => {
    expect(nextSavedBackfill(previous, { mode: 'resume', reason: 'end', point, now })).toBeUndefined();
    expect(nextSavedBackfill(previous, { mode: 'full', reason: 'end', point: null, now })).toBeUndefined();
    expect(nextSavedBackfill(previous, { mode: 'resume', reason: 'no-progress', point: null, expired: true, now })).toBeUndefined();
  });

  it('keeps the old one if a resume stopped before getting anywhere; a full run with nothing sent saves nothing', () => {
    expect(nextSavedBackfill(previous, { mode: 'resume', reason: 'no-progress', point: null, now })).toBe(previous);
    expect(nextSavedBackfill(undefined, { mode: 'full', reason: 'cancelled', point: null, now })).toBeUndefined();
  });

  it('leaves it alone for incremental syncs and runs refused before they began', () => {
    expect(nextSavedBackfill(previous, { mode: 'incremental', reason: 'end', point, now })).toBe(previous);
    expect(nextSavedBackfill(previous, { mode: 'resume', reason: 'not-configured', point: null, now })).toBe(previous);
    expect(nextSavedBackfill(previous, { mode: 'full', reason: 'busy', point: null, now })).toBe(previous);
  });

  it('starts a resume at its cursor and position, with its anchor unless the server has no room left', () => {
    expect(resumeStart(previous)).toEqual({ cursor: 'old', positionBase: 9000, anchor });
    expect(resumeStart({ ...previous, scanned: MAX_RESUME_BASE + 1 })).toEqual({ cursor: 'old', positionBase: 0 });
  });

  it('tells the app when and how far, never the cursor', () => {
    const summary = resumableSummary({ x: previous, youtube: { cursor: 'yt', savedAt: now, scanned: 3 } });
    expect(summary).toEqual({ x: { savedAt: previous.savedAt, scanned: 9000 }, youtube: { savedAt: now, scanned: 3 } });
    expect(JSON.stringify(summary)).not.toMatch(/old|yt|anchor/);
  });

  it('reads what was stored, ignoring anything malformed', () => {
    expect(BACKFILL_KEY).toBe('syncBackfillCursors');
    expect(CURSOR_EXPIRED).toMatch(/run Full backfill/);
    expect(parseSavedBackfills({ x: previous, pinterest: { cursor: '', savedAt: now, scanned: 1 }, youtube: { cursor: 'c', savedAt: 'nope', scanned: 1 }, other: previous })).toEqual({ x: previous });
    expect(parseSavedBackfills({ x: { ...previous, anchor: { startedAt: 1 } } })).toEqual({ x: { cursor: 'old', savedAt: previous.savedAt, scanned: 9000 } });
    expect(parseSavedBackfills(null)).toEqual({});
  });
});
