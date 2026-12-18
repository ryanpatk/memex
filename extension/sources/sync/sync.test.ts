// Walker payload parsers and run state, on invented answers shaped like each
// platform's (no real accounts, posts, pins or videos).
import { describe, expect, it } from 'vitest';
import { nextPinterestUrl, parsePinterestInitial, parsePinterestResponse, pinterestViewer } from './pinterest';
import { BATCH_SIZE, createSyncRun } from './run';
import { nextXBookmarksUrl, parseXBookmarks } from './x';
import { parseYouTubeLikes } from './youtube';

const NOW = Date.UTC(2026, 11, 18);
// (ms − X epoch) << 22: invented Snowflakes for known instants.
const flake = (iso: string) => ((BigInt(Date.parse(iso)) - 1288834974657n) << 22n).toString();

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

  it('reads each bookmarked post with its bookmark time (not the post’s), text, author and picture', () => {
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
        savedAt: '2024-03-15T09:30:12.345Z',
      },
    ]);
  });

  it('leaves savedAt out when sortIndex is missing or can’t be a bookmark time', () => {
    const missing = parseXBookmarks(xAnswer([tweetEntry(postId, null)]), NOW).items[0]!;
    expect(missing.savedAt).toBeUndefined();
    const beforePost = parseXBookmarks(xAnswer([tweetEntry(postId, '2020-01-01T00:00:00.000Z')]), NOW).items[0]!;
    expect(beforePost.savedAt).toBeUndefined();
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
    expect(parseXBookmarks({ errors: [{ message: 'Rate limit exceeded' }] }, NOW)).toEqual({ items: [], cursor: null, end: true });
    const template = `https://x.com/i/api/graphql/InventedQueryId/Bookmarks?variables=${encodeURIComponent(JSON.stringify({ count: 20, includePromotedContent: true }))}&features=%7B%7D`;
    const next = new URL(nextXBookmarksUrl(template, 'cursor-invented-2')!);
    expect(JSON.parse(next.searchParams.get('variables')!)).toEqual({ count: 20, includePromotedContent: true, cursor: 'cursor-invented-2' });
    expect(next.searchParams.get('features')).toBe('{}');
    expect(nextXBookmarksUrl('https://x.com/i/api/graphql/abc/Likes?variables=%7B%7D', 'c')).toBeNull();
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
      savedAt: '2020-03-05T18:21:33.000Z',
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
    expect(page.items[0]?.savedAt).toBeUndefined();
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
    expect(page.items.every((i) => i.savedAt === undefined)).toBe(true);
    expect(page.cursor).toBe('ct-1');
  });

  it('reads browse continuations and ends when there is no further token', () => {
    const more = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [video('aaaaaaaaaa3', 'Third'), { notAVideo: true }] } }] };
    expect(parseYouTubeLikes(more)).toMatchObject({ items: [{ sourceId: 'aaaaaaaaaa3' }], cursor: null, end: true });
    expect(parseYouTubeLikes({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [{ playlistVideoRenderer: { videoId: 'bad' } }] } }] }).items).toEqual([]);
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
