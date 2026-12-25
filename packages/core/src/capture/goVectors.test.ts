/*
 * Golden vectors for memexd's Go port of the capture rules
 * (backend/internal/capture). The real TypeScript runs over a broad set of
 * synthetic inputs with a fixed clock; the answers are kept in
 * backend/internal/capture/testdata/vectors.json, which the Go tests replay.
 *
 * `npm test` fails when the file no longer matches what the TypeScript says
 * (a rule changed here and not in Go). Regenerate with
 *   UPDATE_GO_VECTORS=1 npx vitest run packages/core/src/capture/goVectors.test.ts
 * then make the Go tests pass again: `cd backend && go test ./internal/capture/`.
 */
import { describe, expect, it } from 'vitest';
import { decodeHtmlEntities } from '../entities';
import {
  capExcerpt,
  contentFromScrape,
  fillFromScrape,
  isAvatarUrl,
  normalizeHandle,
  parseContentMeta,
  tidyText,
  xPostRef,
  type ScrapedContent,
} from '../linkContent';
import { xPostedAt } from '../sync/snowflake';
import { captureBatch, parseCaptureBatch } from './batch';
import { createLinkEnricher } from './enrich';
import { identifySource, legacyIdFragments, urlHasFragment } from './identify';
import { boardList, httpUrl, isCaptureList, parseCaptureInput, parseSourceTag, type CapturedBy } from './input';
import { createMemoryCaptureStore } from './memoryStore';
import { parseCaptureTime, POSTED_AT_MIN, SAVED_AT_MIN } from './savedAt';
import { CaptureError, createCaptureService, linkMatchFor, type CapturedLink, type EnrichJob } from './service';
import { parseSharedContent } from './share';
import { normalizeUrlKey, urlVariants } from './urlKey';

const NOW = Date.UTC(2026, 11, 20, 12);
const SPACE = '6f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f';
const TAG = 'a0b1c2d3-e4f5-4677-8899-aabbccddeeff';
/** A synthetic X post id: a Snowflake for 2024-06-10. */
const X_ID = '1800000000000000000';

const env = ((globalThis as { process?: { env: Record<string, string | undefined>; cwd(): string } }).process ?? {
  env: {},
  cwd: () => '.',
}) as { env: Record<string, string | undefined>; cwd(): string };

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null));

const URLS = [
  'https://x.com/sample_user/status/1800000000000000000',
  'https://twitter.com/sample_user/status/1800000000000000000?s=20&t=abc',
  'https://mobile.twitter.com/i/web/status/1800000000000000000',
  'https://www.x.com/i/status/1800000000000000000',
  'https://X.COM/Sample_User/status/1800000000000000000/photo/1',
  'https://x.com/sample_user/statuses/1800000000000000000',
  'https://x.com/sample_user',
  'https://x.com/a_handle_that_is_too_long/status/123',
  'https://x.com/sample_user/status/notanumber',
  'https://www.pinterest.com/pin/123456789012345678/',
  'https://pinterest.co.uk/pin/123456789012345678/',
  'https://fr.pinterest.com/pin/some-title--123456789012345678/',
  'https://www.pinterest.de/pin/987654321/?nic=1',
  'https://pin.it/pin/555',
  'https://pin.it/AbCdEf',
  'https://www.pinterest.com/sample/board-name/',
  'https://www.youtube.com/watch?v=AbCdEfGhIj0',
  'https://youtube.com/watch?feature=share&v=AbCdEfGhIj0&t=42',
  'https://m.youtube.com/watch?v=AbCdEfGhIj0',
  'https://music.youtube.com/watch?v=AbCdEfGhIj0&list=PL1',
  'https://www.youtube.com/shorts/AbCdEfGhIj0',
  'https://www.youtube.com/embed/AbCdEfGhIj0?start=10',
  'https://www.youtube.com/live/AbCdEfGhIj0',
  'https://www.youtube.com/v/AbCdEfGhIj0',
  'https://www.youtube-nocookie.com/embed/AbCdEfGhIj0',
  'https://youtu.be/AbCdEfGhIj0?si=tracking123',
  'https://www.youtube.com/watch?v=short',
  'https://www.youtube.com/channel/UC123',
  'https://youtu.be/',
  'http://www.Example.com/a/?utm_source=x&b=2&a=1#top',
  'https://example.com/a/b/',
  'https://example.com/a//b///',
  'https://example.com',
  'https://example.com/',
  'https://EXAMPLE.com:443/path',
  'http://example.com:80/path',
  'https://example.com:8443/path?x=1',
  'https://example.com:08443/path',
  'https://example.com/app#/route/1',
  'https://example.com/app#!/route/1',
  'https://example.com/page#section-2',
  'https://example.com/page?fbclid=abc&gclid=def&keep=1&UTM_Medium=mail',
  'https://example.com/page?utm_source=a&utm_campaign=b',
  'https://example.com/page?b=2&a=1&a=0',
  'https://example.com/page?%zz=1&q=%E2%9C%93',
  'https://example.com/page?ref_src=tw&si=1&feature=share&pp=1&igsh=1',
  'https://example.com/search?q=hello+world&lang=en',
  'https://example.com/path with space',
  'https://example.com/ünïcode/päth?q=ü',
  'https://bücher.example/katalog',
  'https://xn--bcher-kva.example/katalog',
  'https://例え.テスト/パス',
  'https://example.com/a/./b/../c',
  'https://example.com/%7Euser/',
  'https://user:pass@example.com/private',
  'https://127.0.0.1:8080/local',
  'http://0x7f.1/hex',
  'https://example.com./trailing-dot',
  'https:example.com/no-slashes',
  'https://example.com\\backslash\\path',
  '  https://example.com/padded  ',
  'HTTPS://Example.COM/Mixed/Case',
  'https://example.com/a?',
  'https://example.com/a#',
  "https://example.com/q?x='quoted'&y=\"dq\"",
  'https://example.com/caret^path`tick{brace}',
  'ftp://example.com/file',
  'mailto:someone@example.com',
  'not a url',
  '',
  'https://',
  'https:///nohost',
  'https://exa mple.com/',
  'https://example.com:99999/',
  'https://[::1]:8080/v6',
  'http://localhost:3000/dev',
  'https://sub.domain.example.co.uk/deep/path/file.html?x=1#frag',
];

const ENTITIES = [
  'Tom &amp; Jerry',
  'It&#39;s &quot;fine&quot;',
  'Caf&eacute; &mdash; menu &hellip;',
  '&amp;#x27;double&amp;#x27;',
  '&amp;amp; stays one level',
  '&#x1F600; and &#128512;',
  '&#150; &#x96; C1',
  '&#0; &#xD800; &#x110000;',
  '&unknown; &amp no semicolon',
  '&AMP;&LT;&GT;',
  'no entities here',
  '&#65&#66;',
  '&#X41;&#x42;',
  '&nbsp;&shy;&zwj;',
  '&amp;lt;b&amp;gt;',
  '',
];

const SAVED_AT = [
  undefined,
  null,
  '',
  '2026-12-01T10:00:00Z',
  '2026-12-01T10:00:00.123Z',
  '2026-12-01T10:00:00.123456789Z',
  '2026-12-01T10:00Z',
  '2026-12-01T10:00:00+02:00',
  '2026-12-01T10:00:00-0530',
  '2026-12-20T12:04:59Z',
  '2026-12-20T12:05:01Z',
  '2030-01-01T00:00:00Z',
  '2004-12-31T23:59:59Z',
  '1995-06-01T00:00:00Z',
  '1990-01-01T00:00:00Z',
  '2024-02-30T00:00:00Z',
  '2024-02-29T00:00:00Z',
  '2023-02-29T00:00:00Z',
  '2024-13-01T00:00:00Z',
  '2024-01-01T24:00:00Z',
  '2024-01-01T23:60:00Z',
  '2024-01-01T23:59:60Z',
  '2024-01-01',
  '2024-01-01T10:00:00',
  'yesterday',
  '  2026-12-01T10:00:00Z  ',
  '2026-12-01T10:00:00.000000000000000000000000Z',
  12345,
  true,
];

const SNOWFLAKES = [X_ID, '1', '20', '99999999999', '100000000000', '1860000000000000001', '18446744073709551615', '18446744073709551616', '99999999999999999999', 'abc', '9223372036854775807', 1800000000000000000];

const BODIES: { body: unknown; options?: { defaultCapturedBy?: CapturedBy; allowedCapturedBy?: CapturedBy[]; defaultClient?: string } }[] = [
  { body: null },
  { body: [] },
  { body: 'string' },
  { body: {} },
  { body: { url: 'not a url' } },
  { body: { url: 'https://example.com/article?utm_source=feed', title: '  A &amp; B  ', description: 'Desc', note: 'Why &quot;this&quot;' } },
  { body: { url: 'https://example.com/a', title: '', description: '   ', note: '' } },
  { body: { url: `https://x.com/sample_user/status/${X_ID}`, source: 'x', sourceId: X_ID, list: 'bookmarked' } },
  { body: { url: `https://x.com/sample_user/status/${X_ID}`, sourceId: Number(X_ID) } },
  { body: { url: `https://x.com/sample_user/status/${X_ID}`, sourceId: 18 } },
  { body: { url: `https://x.com/sample_user/status/${X_ID}`, sourceId: true } },
  { body: { url: 'https://example.com/a', sourceId: '123' } },
  { body: { url: 'https://www.youtube.com/watch?v=AbCdEfGhIj0', sourceId: 'bad' } },
  { body: { url: 'https://www.youtube.com/watch?v=AbCdEfGhIj0', sourceId: 'ZZCdEfGhIj0' } },
  { body: { url: 'https://example.com/a', source: 'x' } },
  { body: { url: 'https://example.com/a', source: 'web' } },
  { body: { url: 'https://example.com/a', source: 'BAD SOURCE' } },
  { body: { url: 'https://example.com/a', source: 'mystery' } },
  { body: { url: 'https://example.com/a', source: 7 } },
  { body: { url: `https://x.com/sample_user/status/${X_ID}`, source: 'x:bookmark' }, options: { allowedCapturedBy: ['extension'] } },
  { body: { url: 'https://www.pinterest.com/pin/123456789/', source: 'pinterest:save' } },
  { body: { url: 'https://www.youtube.com/watch?v=AbCdEfGhIj0', source: 'youtube:like' } },
  { body: { url: 'https://www.pinterest.com/pin/123456789/', source: 'pinterest:board:x' } },
  { body: { url: 'https://example.com/a', source: 'extension' }, options: { allowedCapturedBy: ['extension'] } },
  { body: { url: 'https://example.com/a', source: 'extension' } },
  { body: { url: 'https://example.com/a', lists: ['saved', 'liked', 'saved', 'board:Trips 2026'] } },
  { body: { url: 'https://example.com/a', lists: 'saved' } },
  { body: { url: 'https://example.com/a', lists: ['nope'] } },
  { body: { url: 'https://example.com/a', lists: [42] } },
  { body: { url: 'https://example.com/a', lists: [{ a: 1 }] } },
  { body: { url: 'https://example.com/a', lists: [['x', null, 1]] } },
  { body: { url: 'https://example.com/a', lists: ['board: padded'] } },
  { body: { url: 'https://example.com/a', lists: ['board:' + 'b'.repeat(101)] } },
  { body: { url: 'https://example.com/a', lists: ['board:🎨' + 'é'.repeat(99)] } },
  { body: { url: 'https://example.com/a', lists: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((n) => `board:${n}`) } },
  { body: { url: 'https://example.com/a', list: null, lists: null } },
  { body: { url: 'https://example.com/a', capturedBy: 'extension' }, options: { allowedCapturedBy: ['extension', 'api'] } },
  { body: { url: 'https://example.com/a', capturedBy: 'agent' }, options: { allowedCapturedBy: ['extension', 'api'] } },
  { body: { url: 'https://example.com/a', capturedBy: 'robot' } },
  { body: { url: 'https://example.com/a', client: '  memex-extension/0.3.0 (Chrome)  ' } },
  { body: { url: 'https://example.com/a', client: 'bad<client>' } },
  { body: { url: 'https://example.com/a', client: 3 } },
  { body: { url: 'https://example.com/a' }, options: { defaultClient: 'Sample Agent' } },
  { body: { url: 'https://example.com/a', spaceId: SPACE.toUpperCase(), tagIds: [TAG, TAG.toUpperCase()] } },
  { body: { url: 'https://example.com/a', spaceId: '' } },
  { body: { url: 'https://example.com/a', spaceId: 'not-a-uuid' } },
  { body: { url: 'https://example.com/a', tagIds: 'x' } },
  { body: { url: 'https://example.com/a', tagIds: ['x'] } },
  { body: { url: 'https://example.com/a', tagIds: Array.from({ length: 21 }, () => TAG) } },
  { body: { url: 'https://example.com/a', tagIds: null } },
  { body: { url: `https://x.com/sample_user/status/${X_ID}`, excerpt: '  Post text\r\n\r\n\r\nwith  spaces &amp; more  ', authorName: '  Sample   Name ', authorHandle: '@sample_user' } },
  { body: { url: 'https://example.com/a', excerpt: 5 } },
  { body: { url: 'https://example.com/a', authorName: 5 } },
  { body: { url: 'https://example.com/a', authorHandle: 5 } },
  { body: { url: 'https://example.com/a', authorHandle: 'not a handle!', authorName: '' } },
  { body: { url: 'https://example.com/a', excerpt: 'x'.repeat(4100) } },
  { body: { url: 'https://example.com/a', excerpt: '😀'.repeat(2100) } },
  { body: { url: 'https://example.com/a', image: 'https://cdn.example.com/i.png', favicon: 'ftp://example.com/f.ico' } },
  { body: { url: 'https://example.com/a', image: 'https://cdn.example.com/has space.png' } },
  { body: { url: 'https://example.com/a', postedAt: '2020-05-05T05:05:05Z', platformSavedAt: '2026-01-01T00:00:00+01:00' } },
  { body: { url: 'https://example.com/a', savedAt: '2026-01-01T00:00:00Z' } },
  { body: { url: 'https://example.com/a', savedAt: '2026-01-01T00:00:00Z', postedAt: null, platformSavedAt: '' } },
  { body: { url: 'https://example.com/a', savedAt: '2026-01-01T00:00:00Z', postedAt: '2020-01-01T00:00:00Z' } },
  { body: { url: `https://x.com/sample_user/status/${X_ID}`, savedAt: '2026-01-01T00:00:00Z', platformSavedAt: '2026-01-01T00:00:00Z', postedAt: '2020-01-01T00:00:00Z' } },
  { body: { url: 'https://x.com/sample_user/status/12345', postedAt: '2009-01-01T00:00:00Z' } },
  { body: { url: 'https://example.com/a', postedAt: '1980-01-01T00:00:00Z' } },
  { body: { url: 'https://example.com/a', platformSavedAt: '2030-01-01T00:00:00Z' } },
  { body: { url: 'https://example.com/a', savedAt: 'soon' } },
  { body: { url: 'https://example.com/a', postedAt: 1700000000000 } },
  { body: { url: 'https://example.com/a', title: 't'.repeat(600), description: 'd'.repeat(6000) } },
  { body: { url: 'https://example.com/' + 'p'.repeat(2050) } },
  { body: { url: '   https://youtu.be/AbCdEfGhIj0   ', title: 'Video &#x2014; part 1' } },
];

const SHARES = [
  { text: 'https://example.com/article' },
  { text: 'Look at this: https://example.com/article.' },
  { text: 'Look at this https://example.com/a and https://example.com/b' },
  { text: 'Read (https://example.com/wiki/Thing_(subject))!' },
  { text: '"Worth a read" — https://example.com/a' },
  { text: 'A note to self with no link at all' },
  { text: '', url: 'https://example.com/given', title: '  Page   Title  ' },
  { text: 'x'.repeat(250) + ' https://example.com/long' },
  { text: 'Long text '.repeat(30), url: 'https://example.com/separate' },
  { text: '   ' },
  {},
  { text: 'https://example.com/a https://example.com/a' },
  { text: 'see “https://example.com/quoted”' },
  { text: 5, url: 7, title: 9 },
  { text: 'ftp://example.com/nope and https://example.com/yes' },
];

const BATCHES: unknown[] = [
  null,
  { items: 'x' },
  { items: [] },
  { items: Array.from({ length: 26 }, () => ({ url: 'https://example.com/a' })) },
  { items: [{ url: 'https://example.com/a' }], run: { orderBase: 1.5 } },
  { items: [{ url: 'https://example.com/a' }], run: { orderBase: 2147483647 } },
  { items: [{ url: 'https://example.com/a' }], run: { orderBase: -2147483648, startedAt: '2026-12-20T11:00:00Z' } },
  { items: [{ url: 'https://example.com/a' }], run: { startedAt: '2026-12-18T11:00:00Z' } },
  { items: [{ url: 'https://example.com/a' }], run: { startedAt: 'garbage' } },
  { items: [{ url: 'https://example.com/a' }], run: [] },
  {
    items: [
      { url: 'https://example.com/a', position: 3 },
      { url: 'https://example.com/b', spaceId: SPACE },
      { url: 'https://example.com/c', tagIds: [TAG] },
      { url: 'https://example.com/d', tagIds: [] },
      { url: 'https://example.com/e', position: -1 },
      { url: 'https://example.com/f', position: 100000 },
      { url: 'https://example.com/g', position: 2.5 },
      { url: 'bad' },
      'not an object',
      { url: 'https://example.com/h', position: null },
    ],
    run: { startedAt: '2026-12-20T11:59:00Z', orderBase: -500 },
  },
];

const SCRAPES: { scraped: unknown; fetchedBy?: string; previous?: { excerpt?: string | null; content_meta?: unknown } }[] = [
  { scraped: null },
  { scraped: null, previous: { excerpt: 'kept text', content_meta: { kind: 'x-post', source: 'extension', attempts: 2 } }, fetchedBy: 'api' },
  { scraped: {}, fetchedBy: 'api' },
  { scraped: { url: 'https://example.com/a', title: 'T', excerpt: 'Para one.\n\n\n\nPara   two.', kind: 'page', source: 'page', lang: 'en-US-x-long-tag', created_at: '2026-01-02T03:04:05+01:00' }, fetchedBy: 'api' },
  { scraped: { url: 'https://example.com/a', excerpt: 'word '.repeat(400) }, fetchedBy: 'api' },
  { scraped: { url: 'https://example.com/a', excerpt: 'w'.repeat(1600) } },
  {
    scraped: {
      url: 'https://x.com/sample_user/status/1800000000000000000',
      kind: 'x-post',
      source: 'fxtwitter',
      excerpt: 'Post &amp; text',
      author: { name: 'Sample &amp; Name', handle: '@sample_user', avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' },
      media: [
        { type: 'photo', url: 'https://pbs.twimg.com/media/one.jpg' },
        { type: 'video', url: 'https://video.example.com/v.mp4', thumb: 'https://pbs.twimg.com/profile_images/2/b.jpg' },
        { type: 'photo', url: 'https://pbs.twimg.com/profile_images/3/c.jpg' },
        { type: 'gif', url: 'not a url' },
        'junk',
        { url: 'https://img.example.com/4.png' },
        { url: 'https://img.example.com/5.png' },
        { url: 'https://img.example.com/6.png' },
      ],
      quoted: { text: 'Quoted '.repeat(60), author_name: 'Q', author_handle: 'q_user', url: 'https://x.com/q_user/status/1' },
      thread: true,
      truncated: true,
      created_at: 'Wed Oct 10 20:19:24 +0000 2018',
      likes: 1000,
    },
    fetchedBy: 'mcp',
    previous: { excerpt: '', content_meta: '{"attempts":98}' },
  },
  {
    scraped: { title: 'Only a title', excerpt: '', kind: 'page', media: Array.from({ length: 4 }, (_, i) => ({ url: `https://img.example.com/${'z'.repeat(600)}${i}.png` })), quoted: { text: 'q'.repeat(300) } },
    previous: { content_meta: { attempts: 'x', author: { name: 5, handle: 'bad handle' }, kind: 'other' } },
  },
  { scraped: { description: 'Only a description' }, previous: { excerpt: 'previous text' } },
];

const FILLS = [
  { link: {}, scraped: { title: ' Title &amp; More ', description: 'Desc', logo: 'https://example.com/f.ico', image: 'https://example.com/i.png' } },
  { link: { title: 'Mine', description: '  ', favicon_url: 'x', preview_image_url: '' }, scraped: { title: 'Theirs', description: 'Theirs', logo: 'y', image: 'https://pbs.twimg.com/profile_images/1/a.jpg' } },
  { link: {}, scraped: null },
  { link: {}, scraped: { title: '   ', logo: null, image: '' } },
];

const META = [
  null,
  'not json',
  '{"kind":"page","attempts":3}',
  [1, 2],
  { kind: 'x-post', source: 'nope', lang: '  ', attempts: 150, fetched_by: 'a-very-long-fetcher-name-here', created_at: 'not a date', thread: 'yes' },
  { author: { name: '  ', handle: '@ok_handle', avatar: 'javascript:alert(1)' }, quoted: { text: '   ' }, created_at: '2026-03-04' },
  { author: {}, media: [], created_at: '2026-03-04T05:06:07.890Z', attempts: -1 },
];

const EXCERPTS: [unknown, number, boolean][] = [
  ['  hello\u0000\u0007 world \t\u00a0 there \r\n\n\n\nnext  ', 4000, false],
  ['word '.repeat(10), 20, true],
  ['x'.repeat(30), 20, true],
  ['abcdefghij klmnopqrst uvwxyz', 22, true],
  ['abc def', 5, true],
  ['😀'.repeat(10), 5, false],
  [42, 10, false],
  ['&lt;p&gt;tag&lt;/p&gt;', 100, false],
];

const XREFS = [
  'https://x.com/sample_user/status/1800000000000000000',
  'https://www.twitter.com/sample_user/statuses/1',
  'https://mobile.x.com/i/web/status/123',
  'https://x.com/i/status/123',
  'https://x.com/i/web/status/abc',
  'https://x.com/@bad/status/1',
  'https://example.com/sample_user/status/1',
  'https://x.com/sample_user',
  'not a url',
];

const AVATARS = ['https://pbs.twimg.com/profile_images/1/a_normal.jpg', 'https://PBS.twimg.com/default_profile_images/x.png', 'https://pbs.twimg.com/media/x.jpg', 'https://example.com/profile_images/a.jpg', ''];

// ── service transcripts ────────────────────────────────────────────────────

/** A link as the API answers it: memex-api's LINK_COLUMNS, nulls for what is absent, times canonical. */
const LINK_KEYS = ['id', 'url', 'title', 'description', 'favicon_url', 'preview_image_url', 'source', 'source_id', 'lists', 'captured_by', 'captured_client', 'url_key', 'created_at', 'excerpt', 'content_meta', 'content_status', 'content_fetched_at'] as const;
const apiLink = (row: unknown) => {
  const r = (row ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of LINK_KEYS) out[key] = r[key] ?? null;
  for (const key of ['created_at', 'content_fetched_at'] as const) {
    if (typeof out[key] === 'string') out[key] = new Date(Date.parse(out[key] as string)).toISOString();
  }
  return out;
};
const apiResult = (result: unknown): unknown => {
  if (!result || typeof result !== 'object') return result;
  const r = { ...(result as Record<string, unknown>) };
  if ('link' in r) r.link = apiLink(r.link);
  return r;
};

const seedLink = (over: Partial<CapturedLink> & { id: string; url: string }): CapturedLink => ({
  title: 'Seeded',
  description: null,
  favicon_url: null,
  preview_image_url: null,
  source: null,
  source_id: null,
  lists: [],
  captured_by: null,
  captured_client: null,
  url_key: null,
  created_at: '2026-01-01T00:00:00.000Z',
  ...over,
});

const SEED: CapturedLink[] = [
  seedLink({ id: '10000000-0000-4000-8000-000000000001', url: 'http://www.example.com/legacy-page/', title: 'Legacy page' }),
  seedLink({ id: '10000000-0000-4000-8000-000000000002', url: 'https://twitter.com/old_user/status/1700000000000000000', created_at: '2025-05-05T00:00:00.000Z', source: 'x:bookmark', lists: ['bookmarked'] }),
  seedLink({ id: '10000000-0000-4000-8000-000000000003', url: 'https://example.com/keyed', url_key: 'example.com/keyed', excerpt: 'already read', content_status: 'done', created_at: '2026-02-02T00:00:00.000Z' }),
  seedLink({ id: '10000000-0000-4000-8000-000000000004', url: 'https://example.com/skipped', url_key: 'example.com/skipped', content_status: 'skipped' }),
  seedLink({ id: '10000000-0000-4000-8000-000000000005', url: 'https://www.youtube.com/watch?v=SeEdEdViD01', source: 'youtube', source_id: 'SeEdEdViD01', url_key: 'youtube.com/watch?v=SeEdEdViD01', created_at: '2026-03-03T00:00:00.000Z' }),
];

type Step =
  | { op: 'capture'; body: unknown; allowed?: CapturedBy[] }
  | { op: 'batch'; body: unknown }
  | { op: 'lookup'; url: string }
  | { op: 'remove'; id: string }
  | { op: 'addToSpace'; linkId: string; spaceId: string }
  | { op: 'enrich'; job: EnrichJob; scraped: ScrapedContent | null };

const SCENARIOS: { name: string; steps: Step[] }[] = [
  {
    name: 'new, duplicates and lists',
    steps: [
      { op: 'capture', body: { url: `https://x.com/sample_user/status/${X_ID}`, list: 'bookmarked', excerpt: 'Hello from X', authorHandle: 'sample_user' } },
      { op: 'capture', body: { url: `https://twitter.com/i/web/status/${X_ID}`, lists: ['liked'], spaceId: SPACE, tagIds: [TAG] } },
      { op: 'capture', body: { url: 'https://twitter.com/old_user/status/1700000000000000000', source: 'x:like' }, allowed: ['extension'] },
      { op: 'capture', body: { url: 'https://example.com/legacy-page?utm_source=feed' } },
      { op: 'capture', body: { url: 'https://example.com/keyed/', title: 'Again' } },
      { op: 'capture', body: { url: 'https://example.com/skipped', excerpt: 'now with text' } },
      { op: 'capture', body: { url: 'https://example.com/skipped' } },
      { op: 'capture', body: { url: 'https://youtu.be/SeEdEdViD01' } },
      { op: 'capture', body: { url: 'https://example.com/new', spaceId: '9f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f' } },
      { op: 'capture', body: { url: 'https://example.com/new', tagIds: ['9f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f'] } },
      { op: 'capture', body: { url: 'https://www.pinterest.com/pin/123456789/', platformSavedAt: '2025-12-24T10:00:00Z', postedAt: '2025-01-01T00:00:00Z', title: 'Pin &amp; board' } },
      { op: 'lookup', url: 'https://www.pinterest.com/pin/pretty-title--123456789/' },
      { op: 'lookup', url: 'https://example.com/nothing-here' },
      { op: 'lookup', url: 'nope' },
      { op: 'addToSpace', linkId: '10000000-0000-4000-8000-000000000001', spaceId: SPACE.toUpperCase() },
      { op: 'addToSpace', linkId: 'bad', spaceId: SPACE },
      { op: 'addToSpace', linkId: '10000000-0000-4000-8000-000000000001', spaceId: '9f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f' },
      { op: 'addToSpace', linkId: '20000000-0000-4000-8000-000000000001', spaceId: SPACE },
      { op: 'remove', id: '10000000-0000-4000-8000-000000000004' },
      { op: 'remove', id: '10000000-0000-4000-8000-000000000004' },
      { op: 'remove', id: 'not-a-uuid' },
    ],
  },
  {
    name: 'batch',
    steps: [
      {
        op: 'batch',
        body: {
          items: [
            { url: `https://x.com/sample_user/status/${X_ID}`, list: 'bookmarked', excerpt: 'Post one', authorName: 'Sample', position: 0 },
            { url: 'https://twitter.com/old_user/status/1700000000000000000', list: 'bookmarked', position: 1 },
            { url: 'https://twitter.com/old_user/status/1700000000000000000', list: 'liked', position: 2 },
            { url: `https://mobile.twitter.com/sample_user/status/${X_ID}`, position: 3 },
            { url: 'https://www.pinterest.com/pin/42/', lists: ['saved', 'board:Ideas'], platformSavedAt: '2026-06-01T00:00:00Z', title: '  Pin &amp;amp; title ', position: 4 },
            { url: 'https://www.youtube.com/watch?v=AbCdEfGhIj0', list: 'liked', position: 5 },
            { url: 'bad url' },
            { url: 'https://example.com/keyed', lists: ['saved'] },
          ],
          run: { startedAt: '2026-12-20T11:00:00Z' },
        },
      },
      { op: 'batch', body: { items: [{ url: 'https://www.youtube.com/watch?v=ZyXwVuTsRq9', position: 6 }], run: { startedAt: '2026-12-20T11:00:00Z', orderBase: -100002 } } },
      { op: 'batch', body: { items: [{ url: 'https://www.youtube.com/watch?v=AbCdEfGhIj0', list: 'liked' }] } },
    ],
  },
  {
    name: 'enrich',
    steps: [
      { op: 'capture', body: { url: 'https://example.com/to-read', title: 'Typed title' } },
      {
        op: 'enrich',
        job: { linkId: '00000000-0000-4000-8000-000000000001', url: 'https://example.com/to-read', known: {} },
        scraped: { url: 'https://example.com/to-read', title: 'Scraped title', description: 'Scraped &amp; desc', image: 'https://img.example.com/p.png', logo: 'https://example.com/favicon.ico', excerpt: 'Readable text of the page.', kind: 'page', source: 'page' },
      },
      { op: 'capture', body: { url: `https://x.com/sample_user/status/${X_ID}`, excerpt: 'Client text', authorName: 'Sample' } },
      { op: 'enrich', job: { linkId: '00000000-0000-4000-8000-000000000002', url: `https://x.com/sample_user/status/${X_ID}`, known: { text: 'Client text', author_name: 'Sample' } }, scraped: null },
      { op: 'enrich', job: { linkId: '00000000-0000-4000-8000-000000000099', url: 'https://example.com/gone', known: {} }, scraped: null },
      {
        op: 'enrich',
        job: { linkId: '10000000-0000-4000-8000-000000000004', url: 'https://example.com/skipped', known: {} },
        scraped: { url: 'https://example.com/skipped', image: 'ftp://img.example.com/x.png', logo: '  https://example.com/l.ico  ', kind: 'page' },
      },
    ],
  },
];

async function runScenario(steps: Step[]) {
  let clock = 0;
  const now = () => new Date(NOW - 3_600_000 + 1000 * clock++).toISOString();
  const store = createMemoryCaptureStore({ links: SEED.map((l) => ({ ...l })), spaces: [SPACE], tags: [TAG] }, now);
  const jobs: EnrichJob[] = [];
  const service = createCaptureService(store, { enrichLater: (job) => jobs.push(job) });
  const out: unknown[] = [];
  for (const step of steps) {
    const record = async (run: () => Promise<unknown>) => {
      try {
        out.push({ step, result: apiResult(plain(await run())), jobs: plain(jobs.splice(0)) });
      } catch (err) {
        if (err instanceof CaptureError) out.push({ step, error: { message: err.message, status: err.status }, jobs: plain(jobs.splice(0)) });
        else throw err;
      }
    };
    switch (step.op) {
      case 'capture': {
        const parsed = parseCaptureInput(step.body, { defaultCapturedBy: 'api', allowedCapturedBy: step.allowed ?? ['extension', 'api'], now: NOW });
        if (!parsed.ok) {
          out.push({ step, parseError: parsed.error });
          break;
        }
        await record(() => service.capture(parsed.value));
        break;
      }
      case 'batch': {
        const parsed = parseCaptureBatch(step.body, { defaultCapturedBy: 'resync', allowedCapturedBy: ['resync', 'extension'], now: NOW });
        if (!parsed.ok) {
          out.push({ step, parseError: parsed.error });
          break;
        }
        await record(() => captureBatch(store, parsed.value));
        break;
      }
      case 'lookup':
        await record(() => service.lookup(step.url));
        break;
      case 'remove':
        await record(() => service.remove(step.id));
        break;
      case 'addToSpace':
        await record(() => service.addToSpace(step.linkId, step.spaceId));
        break;
      case 'enrich': {
        const enrich = createLinkEnricher({ store, scrape: async () => step.scraped, fetchedBy: 'api', now: () => new Date(NOW).toISOString() });
        await record(() => enrich(step.job));
        break;
      }
    }
  }
  const final = store.links.map((l) => ({ ...apiLink(l), order_index: (l as { order_index?: number }).order_index ?? null }));
  return { steps: out, final, memberships: plain(store.memberships), linkTags: plain(store.linkTags) };
}

// ── the vectors ────────────────────────────────────────────────────────────

async function vectors() {
  const timeCases: { value: unknown; field: string; min: number; out: unknown }[] = [];
  for (const value of SAVED_AT) {
    timeCases.push({ value, field: 'savedAt', min: SAVED_AT_MIN, out: parseCaptureTime(value, 'savedAt', SAVED_AT_MIN, NOW) });
    timeCases.push({ value, field: 'postedAt', min: POSTED_AT_MIN, out: parseCaptureTime(value, 'postedAt', POSTED_AT_MIN, NOW) });
  }
  const scenarios = [];
  for (const s of SCENARIOS) scenarios.push({ name: s.name, ...(await runScenario(s.steps)) });

  return plain({
    now: NOW,
    urls: URLS.map((url) => ({
      url,
      identify: identifySource(url),
      urlKey: normalizeUrlKey(url),
      variants: urlVariants(url),
      httpUrl: httpUrl(url),
      match: linkMatchFor(url),
      xPostRef: xPostRef(url),
    })),
    fragments: [
      ['https://x.com/a/status/12', '/status/1'],
      ['https://x.com/a/status/1/photo', '/status/1'],
      ['https://x.com/a/status/1', '/status/1'],
      ['https://youtube.com/watch?v=AbCdEfGhIj0&t=1', 'v=AbCdEfGhIj0'],
      ['https://youtube.com/watch?v=AbCdEfGhIj0x', 'v=AbCdEfGhIj0'],
      ['https://p.example/pin/a--55#x', '--55'],
    ].map(([url, fragment]) => ({ url, fragment, out: urlHasFragment(url, fragment) })),
    legacyFragments: [
      ['x', '1'],
      ['pinterest', '2'],
      ['youtube', 'AbCdEfGhIj0'],
      ['web', 'z'],
      ['x', null],
    ].map(([source, id]) => ({ source, id, out: legacyIdFragments(source as 'x', id) })),
    entities: ENTITIES.map((input) => ({ input, out: decodeHtmlEntities(input) })),
    times: timeCases,
    snowflakes: SNOWFLAKES.map((id) => ({ id, out: xPostedAt(id, NOW) })),
    sourceTags: ['x', 'web', 'extension', 'x:bookmark', 'pinterest:save', 'youtube:like', 'pinterest:board:Trips', 'x:saved', 'x:weird', 'mystery:like', '', null].map((tag) => ({ tag, out: parseSourceTag(tag) })),
    lists: ['bookmarked', 'board:Trips', 'board:', 'board: x', 'board:a\u0001b', 'board:' + '🎨'.repeat(100), 'board:' + '🎨'.repeat(101), 5, null].map((value) => ({ value, out: isCaptureList(value) })),
    boards: ['  Trips &amp; Ideas  ', 'a\u0000b\tc\n\nd', '   ', 'x'.repeat(120), 5].map((value) => ({ value, out: boardList(value) })),
    handles: ['@sample_user', ' sample ', 'too_long_handle_x', 'bad-handle', 7, ''].map((value) => ({ value, out: normalizeHandle(value) ?? null })),
    tidy: ['a\r\nb\rc', '  x \u0000 y  \n\n\n\n z  '].map((value) => ({ value, out: tidyText(value) })),
    excerpts: EXCERPTS.map(([raw, max, atWord]) => ({ raw, max, atWord, out: capExcerpt(raw, max, atWord) })),
    avatars: AVATARS.map((url) => ({ url, out: isAvatarUrl(url) })),
    xrefs: XREFS.map((url) => ({ url, out: xPostRef(url) })),
    inputs: BODIES.map(({ body, options }) => ({
      body,
      options: options ?? {},
      out: parseCaptureInput(body, {
        defaultCapturedBy: options?.defaultCapturedBy ?? 'api',
        allowedCapturedBy: options?.allowedCapturedBy ?? ['extension', 'resync', 'share', 'api'],
        defaultClient: options?.defaultClient ?? null,
        now: NOW,
      }),
    })),
    shares: SHARES.map((payload) => ({ payload, out: parseSharedContent(payload as never) })),
    batches: BATCHES.map((body) => ({ body, out: parseCaptureBatch(body, { defaultCapturedBy: 'resync', allowedCapturedBy: ['resync', 'extension'], now: NOW }) })),
    scrapes: SCRAPES.map((c) => ({ ...c, out: contentFromScrape(c.scraped as ScrapedContent | null, { now: '2026-12-20T12:00:00.000Z', fetchedBy: c.fetchedBy, previous: c.previous }) })),
    fills: FILLS.map((c) => ({ ...c, out: fillFromScrape(c.link, c.scraped as ScrapedContent | null) })),
    metas: META.map((raw) => ({ raw, out: parseContentMeta(raw) })),
    scenarioSeed: { links: SEED.map(apiLink), spaces: [SPACE], tags: [TAG], clockStart: NOW - 3_600_000, clockStepMs: 1000 },
    scenarios,
  });
}

describe('Go capture vectors', () => {
  it('backend/internal/capture/testdata/vectors.json matches the TypeScript', async () => {
    const fresh = await vectors();
    const fsName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsName)) as {
      readFileSync(path: string, encoding: string): string;
      writeFileSync(path: string, data: string): void;
    };
    const path = `${env.cwd()}/backend/internal/capture/testdata/vectors.json`;
    if (env.env.UPDATE_GO_VECTORS === '1') {
      fs.writeFileSync(path, `${JSON.stringify(fresh, null, 1)}\n`);
      return;
    }
    const stored = JSON.parse(fs.readFileSync(path, 'utf8'));
    expect(stored).toEqual(fresh);
  });
});
