import { describe, expect, it } from 'vitest';
import {
  CONTENT_META_MAX_BYTES,
  capExcerpt,
  cardAuthor,
  cardAvatar,
  cardPicture,
  cardText,
  contentFromScrape,
  contentSourceLabel,
  fillFromScrape,
  fitContentMeta,
  isAvatarUrl,
  isXPost,
  linkCardTitle,
  memoByString,
  normalizeHandle,
  parseContentMeta,
  postTitle,
  tidyText,
  upgradeAvatarUrl,
  xPostRef,
} from './linkContent';
import { scoreLink, searchLinks } from './search';
import { link } from './testing/fixtures';

const AVATAR = 'https://pbs.twimg.com/profile_images/1234567890/abcDEF_normal.jpg';
const PHOTO = 'https://pbs.twimg.com/media/GabcdEFG.jpg';
const NOW = '2026-12-13T12:00:00.000Z';

describe('X addresses', () => {
  it('reads a post address in every form', () => {
    expect(xPostRef('https://x.com/lee_sample/status/1234567890')).toEqual({ handle: 'lee_sample', id: '1234567890' });
    expect(xPostRef('https://twitter.com/lee_sample/status/12?s=20')).toEqual({ handle: 'lee_sample', id: '12' });
    expect(xPostRef('https://mobile.twitter.com/lee_sample/status/12/photo/1')).toEqual({ handle: 'lee_sample', id: '12' });
    expect(xPostRef('https://www.x.com/i/web/status/77')).toEqual({ handle: null, id: '77' });
    expect(xPostRef('https://x.com/i/status/77')).toEqual({ handle: null, id: '77' });
  });

  it('refuses anything else', () => {
    for (const url of ['https://x.com/lee_sample', 'https://x.com/lee_sample/status/abc', 'https://x.com/way_too_long_a_handle_x/status/1', 'https://notx.com/a/status/1', 'https://x.com.evil.example/a/status/1', 'https://x.com/a/status/123456789012345678901', 'nope', '', null]) {
      expect(xPostRef(url)).toBeNull();
    }
  });

  it('knows a handle', () => {
    expect(normalizeHandle('@Lee_Sample')).toBe('Lee_Sample');
    expect(normalizeHandle('lee sample')).toBeUndefined();
    expect(normalizeHandle('a/../b')).toBeUndefined();
    expect(normalizeHandle(7)).toBeUndefined();
  });
});

describe('avatars', () => {
  it('knows a profile picture at any size, and nothing else', () => {
    expect(isAvatarUrl(AVATAR)).toBe(true);
    expect(isAvatarUrl('https://pbs.twimg.com/profile_images/1/a_400x400.png')).toBe(true);
    expect(isAvatarUrl('https://pbs.twimg.com/profile_images/1/a_bigger.jpg')).toBe(true);
    expect(isAvatarUrl('https://pbs.twimg.com/profile_images/1/a.jpg')).toBe(true);
    expect(isAvatarUrl(PHOTO)).toBe(false);
    expect(isAvatarUrl('https://example.com/profile_images/1/a.jpg')).toBe(false);
    expect(isAvatarUrl('not a url')).toBe(false);
    expect(isAvatarUrl(null)).toBe(false);
  });

  it('asks for the 400 px form', () => {
    expect(upgradeAvatarUrl(AVATAR)).toBe('https://pbs.twimg.com/profile_images/1234567890/abcDEF_400x400.jpg');
    expect(upgradeAvatarUrl(PHOTO)).toBe(PHOTO);
  });

  it('is never a card’s picture, and sits beside the author on an old row', () => {
    const old = link('a', { url: 'https://x.com/lee_sample/status/1', preview_image_url: AVATAR });
    expect(cardPicture(old)).toBeNull();
    expect(cardAvatar(old)).toBe(upgradeAvatarUrl(AVATAR));
    expect(cardPicture(link('b', { preview_image_url: PHOTO }))).toBe(PHOTO);
    expect(cardPicture(link('c'))).toBeNull();
  });
});

describe('text', () => {
  it('tidies spaces and blank lines, keeps line breaks', () => {
    expect(tidyText('  one   two \r\n\r\n\r\n\r\n three\u0000\tfour ')).toBe('one two\n\nthree four');
  });

  it('caps a post hard and a page at a word', () => {
    expect(capExcerpt('abcdef', 4)).toBe('abcd');
    expect(capExcerpt('one two three four five', 14, true)).toBe('one two three…');
    expect(capExcerpt('short', 10, true)).toBe('short');
    expect(capExcerpt(null, 10)).toBe('');
  });
});

describe('content_meta', () => {
  it('reads what it knows and drops the rest', () => {
    expect(
      parseContentMeta({
        kind: 'x-post',
        source: 'fxtwitter',
        author: { name: ' Lee Sample ', handle: '@lee_sample', avatar: AVATAR, followers: 9 },
        media: [{ type: 'photo', url: PHOTO }, { type: 'video', url: 'https://video.example/v.mp4', thumb: PHOTO }, { url: 'javascript:alert(1)' }, { url: AVATAR }],
        quoted: { text: 'q'.repeat(400), author_handle: 'sam_invented', likes: 3 },
        thread: true,
        lang: 'en',
        truncated: true,
        created_at: '2026-12-01T10:00:00Z',
        attempts: 2,
        likes: 10,
        views: 99,
      }),
    ).toEqual({
      kind: 'x-post',
      source: 'fxtwitter',
      author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR },
      media: [{ type: 'photo', url: PHOTO }, { type: 'video', url: 'https://video.example/v.mp4', thumb: PHOTO }],
      quoted: { text: 'q'.repeat(300), author_handle: 'sam_invented' },
      thread: true,
      lang: 'en',
      truncated: true,
      created_at: '2026-12-01T10:00:00.000Z',
      attempts: 2,
    });
  });

  it('is forgiving: bad or missing is null, a JSON string is read', () => {
    for (const bad of [null, undefined, 'nope', 4, []]) expect(parseContentMeta(bad)).toBeNull();
    expect(parseContentMeta('{"kind":"page","source":"made-up"}')).toEqual({ kind: 'page' });
    expect(parseContentMeta({ media: 'x', author: 3, quoted: {} })).toEqual({});
  });

  it('never takes more than four pictures and stays under the size cap', () => {
    const many = parseContentMeta({ media: Array.from({ length: 9 }, (_, n) => ({ type: 'photo', url: `https://pbs.twimg.com/media/${n}.jpg` })) });
    expect(many?.media).toHaveLength(4);
    const big = fitContentMeta({
      kind: 'x-post',
      author: { name: 'Lee', handle: 'lee_sample' },
      media: Array.from({ length: 4 }, (_, n) => ({ type: 'photo' as const, url: `https://pbs.twimg.com/media/${'a'.repeat(600)}${n}.jpg` })),
      quoted: { text: 'q'.repeat(300) },
    });
    expect(new TextEncoder().encode(JSON.stringify(big)).length).toBeLessThanOrEqual(CONTENT_META_MAX_BYTES);
    expect(big.author?.handle).toBe('lee_sample');
  });
});

describe('what the scraper’s answer becomes', () => {
  it('a post: text whole, meta kept, done', () => {
    const patch = contentFromScrape(
      { url: 'https://x.com/lee_sample/status/1', title: 'Lee Sample (@lee_sample) on X', excerpt: 'Three thin coats.\n\nNever one thick one.', kind: 'x-post', source: 'fxtwitter', author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR } },
      { now: NOW, fetchedBy: 'app' },
    );
    expect(patch).toEqual({
      excerpt: 'Three thin coats.\n\nNever one thick one.',
      content_meta: { kind: 'x-post', source: 'fxtwitter', author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR }, attempts: 1, fetched_by: 'app' },
      content_status: 'done',
      content_fetched_at: NOW,
    });
  });

  it('a page: the first 1,500 characters at a word', () => {
    const patch = contentFromScrape({ url: 'https://example.com/a', excerpt: 'word '.repeat(600), kind: 'page', source: 'page' }, { now: NOW });
    expect(patch.excerpt!.length).toBeLessThanOrEqual(1501);
    expect(patch.excerpt!.endsWith('…')).toBe(true);
    expect(patch.content_status).toBe('done');
  });

  it('nothing to read is skipped; no answer is failed; tries add up', () => {
    expect(contentFromScrape({ url: 'https://example.com/app', title: 'An app' }, { now: NOW }).content_status).toBe('skipped');
    const failed = contentFromScrape(null, { now: NOW, previous: { content_meta: { attempts: 1 } } });
    expect(failed).toMatchObject({ excerpt: null, content_status: 'failed', content_meta: { attempts: 2 } });
    expect(contentFromScrape({}, { now: NOW }).content_status).toBe('failed');
  });

  it('a failed read never loses an excerpt the link already had', () => {
    const kept = contentFromScrape(null, { now: NOW, previous: { excerpt: 'From the extension', content_meta: { source: 'extension', kind: 'x-post' } } });
    expect(kept).toMatchObject({ excerpt: 'From the extension', content_status: 'done', content_meta: { source: 'extension', attempts: 1 } });
  });

  it('fills only what is empty, and never an avatar as the picture', () => {
    const scraped = { title: 'Fetched title', description: 'Fetched words', image: AVATAR, logo: 'https://example.com/i.png' };
    expect(fillFromScrape({ title: 'Mine', description: '' }, scraped)).toEqual({ description: 'Fetched words', favicon_url: 'https://example.com/i.png' });
    expect(fillFromScrape({ title: ' ', description: 'why I saved it', favicon_url: 'f', preview_image_url: 'p' }, { ...scraped, image: PHOTO })).toEqual({ title: 'Fetched title' });
    expect(fillFromScrape({}, { image: PHOTO })).toEqual({ preview_image_url: PHOTO });
    expect(fillFromScrape({}, null)).toEqual({});
  });
});

describe('what a card shows', () => {
  const old = link('old', { url: 'https://x.com/lee_sample/status/1', title: 'Lee Sample (@lee_sample) on X', description: 'Three thin coats, never one thick one.', source: 'x' });

  it('knows a post by its meta, its source or its address', () => {
    expect(isXPost(old)).toBe(true);
    expect(isXPost(link('m', { url: 'https://example.com/a', content_meta: { kind: 'x-post' } }))).toBe(true);
    expect(isXPost(link('p', { url: 'https://x.com/lee_sample' }))).toBe(false);
    expect(isXPost(link('w', { url: 'https://example.com/a' }))).toBe(false);
  });

  it('leads with the excerpt; an old X row uses the description it has; a page never does', () => {
    expect(cardText(link('n', { excerpt: ' New text ', description: 'old' }))).toBe('New text');
    expect(cardText(old)).toBe('Three thin coats, never one thick one.');
    expect(cardText(link('w', { url: 'https://example.com/a', description: 'my own note' }))).toBe('');
  });

  it('finds the author in the meta, else in the address', () => {
    expect(cardAuthor(link('m', { content_meta: { author: { name: 'Lee Sample', handle: 'lee_sample' } } }))).toEqual({ name: 'Lee Sample', handle: 'lee_sample' });
    expect(cardAuthor(old)).toEqual({ handle: 'lee_sample' });
    expect(cardAuthor(link('w', { url: 'https://example.com/a' }))).toBeNull();
  });

  it('titles a post with its first words', () => {
    expect(postTitle(old)).toBe('Three thin coats, never one thick one.');
    const long = postTitle(link('l', { url: 'https://x.com/lee_sample/status/2', excerpt: 'word '.repeat(40) }))!;
    expect(long.length).toBeLessThanOrEqual(81);
    expect(long.endsWith('…')).toBe(true);
    expect(postTitle(link('w', { url: 'https://example.com/a', excerpt: 'text' }))).toBeNull();
    expect(postTitle(link('e', { url: 'https://x.com/lee_sample/status/3' }))).toBeNull();
  });

  it('says where the text came from', () => {
    expect(contentSourceLabel({ content_meta: { source: 'fxtwitter' } })).toBe('Text from fxtwitter');
    expect(contentSourceLabel({ content_meta: { source: 'page' } })).toBe('Text from the page');
    expect(contentSourceLabel({ content_meta: null })).toBeNull();
  });
});

describe('the matcher', () => {
  const rows = [
    link('title', { url: 'https://example.com/1', title: 'Limewash for beginners' }),
    link('excerpt', { url: 'https://example.com/2', title: 'A wall', excerpt: 'We tried limewash on brick.' }),
    link('site', { url: 'https://limewash.example/3', title: 'Paint' }),
    link('note', { url: 'https://example.com/4', title: 'Other', description: 'limewash, maybe' }),
    link('author', { url: 'https://x.com/i/web/status/5', title: 'Post', content_meta: { author: { name: 'Lime Washington', handle: 'limewash_fan' } } }),
  ];

  it('ranks a title over the excerpt, over the site, over other text', () => {
    const order = searchLinks(rows, 'limewash', 10).map((row) => row.id);
    expect(order.indexOf('title')).toBeLessThan(order.indexOf('excerpt'));
    expect(order.indexOf('excerpt')).toBeLessThan(order.indexOf('site'));
    expect(order.indexOf('site')).toBeLessThan(order.indexOf('note'));
    expect(order).toContain('author');
  });

  it('finds a word that is only in the excerpt, accents ignored', () => {
    expect(scoreLink(link('e', { excerpt: 'Crème fraîche' }), ['creme'])).toBeGreaterThan(0);
    expect(scoreLink(link('e', { excerpt: 'Crème fraîche' }), ['creme', 'butter'])).toBe(0);
  });
});

describe('linkCardTitle', () => {
  it('is a post’s first words, and any other link’s title', () => {
    expect(linkCardTitle({ url: 'https://x.com/lee_sample/status/1', title: 'Lee Sample (@lee_sample) on X', excerpt: 'Three thin coats.' })).toBe('Three thin coats.');
    expect(linkCardTitle({ url: 'https://x.com/lee_sample/status/1', title: 'Lee Sample (@lee_sample) on X' })).toBe('Lee Sample (@lee_sample) on X');
    expect(linkCardTitle({ url: 'https://example.test/a', title: 'A page', excerpt: 'Its words.' })).toBe('A page');
  });

  it('decodes HTML entities at render and search time for stored pre-B1 and B1 rows', () => {
    const preB1Post = link('pre-b1', {
      url: 'https://x.com/lee_sample/status/99',
      title: 'Lee &amp; Co&#x27;s (@lee_sample) on X',
      description: 'Don&#x27;t rush it &amp; don&amp;#x27;t skip coats &mdash; &quot;three&quot; wins.',
      excerpt: null,
      content_meta: null,
    });
    expect(cardText(preB1Post)).toBe(`Don't rush it & don't skip coats — "three" wins.`);
    expect(linkCardTitle(preB1Post)).toBe(`Don't rush it & don't skip coats — "three" wins.`);
    expect(scoreLink(preB1Post, ["don't"])).toBeGreaterThan(0);

    const b1Post = link('b1', {
      url: 'https://x.com/lee_sample/status/100',
      title: 'Guide &ndash; Don&#x27;t stop',
      excerpt: 'We&#x27;re testing &amp;#39;entities&amp;#39; &lt;plain&gt;',
      content_meta: {
        kind: 'x-post',
        source: 'fxtwitter',
        author: { name: 'Lee &amp; Co&#x27;s', handle: 'lee_sample' },
        quoted: { text: 'It&#x27;s quoted &hellip;', author_name: 'Dana &amp; Sons', author_handle: 'dana_example' },
      },
    });
    expect(cardText(b1Post)).toBe(`We're testing 'entities' <plain>`);
    expect(cardAuthor(b1Post)).toEqual({ name: `Lee & Co's`, handle: 'lee_sample' });
    expect(parseContentMeta(b1Post.content_meta)?.quoted).toMatchObject({
      text: `It's quoted …`,
      author_name: 'Dana & Sons',
    });
    expect(scoreLink(b1Post, ["we're", 'entities'])).toBeGreaterThan(0);

    const preB1Page = link('page-old', {
      url: 'https://example.test/notes',
      title: 'Notes &ndash; What we&#x27;ve learned',
      description: 'Don&#x27;t over-engineer &hellip;',
    });
    expect(linkCardTitle(preB1Page)).toBe(`Notes – What we've learned`);
    expect(scoreLink(preB1Page, ["we've", "don't"])).toBeGreaterThan(0);
  });
});

describe('per-card answers at 20,000 cards', () => {
  it('reads an X address the same through the fast path, the slow path and the memo', () => {
    const forms = [
      'https://x.com/lee_sample/status/1234567890',
      'https://twitter.com/lee_sample/status/1234567890?s=20',
      'https://X.COM/lee_sample/status/1234567890',
      'https://x.com/lee_sample/status/1234567890'.replace('x.com', 'x%2Ecom'),
      'https://example.test/x.com/lee_sample/status/1',
      'https://example.test/a-page',
      'not a url',
    ];
    for (const url of forms) expect(xPostRef(url)).toEqual(xPostRef(url));
    expect(xPostRef('https://x.com/lee_sample/status/1234567890')).toEqual({ handle: 'lee_sample', id: '1234567890' });
    expect(xPostRef('https://example.test/a-page')).toBeNull();
    // The parser drops tabs and line breaks, so the fast path must not skip them
    expect(xPostRef('https://x\t.com/lee_sample/status/12')).toEqual({ handle: 'lee_sample', id: '12' });
    // an answer handed out twice can't be changed by whoever got it first
    const ref = xPostRef('https://x.com/lee_sample/status/1234567890');
    expect(Object.isFrozen(ref)).toBe(true);
  });

  it('skips parsing an address that can’t be an avatar, and still finds one that is', () => {
    expect(isAvatarUrl('https://img.example.test/profile_images/1/a_normal.jpg')).toBe(false);
    expect(isAvatarUrl(AVATAR)).toBe(true);
    expect(isAvatarUrl(AVATAR)).toBe(true);
    expect(isAvatarUrl(PHOTO)).toBe(false);
  });

  it('answers a card’s text and kind once per row object, and again for a changed row', () => {
    const row = link('l-memo', { url: 'https://x.com/lee_sample/status/77', excerpt: '[test] first words', source: 'x' });
    expect(cardText(row)).toBe('[test] first words');
    expect(isXPost(row)).toBe(true);
    const changed = { ...row, excerpt: '[test] second words' };
    expect(cardText(changed)).toBe('[test] second words');
    expect(cardText(row)).toBe('[test] first words');
  });

  it('keeps a bounded memo, oldest out first', () => {
    let calls = 0;
    const memo = memoByString(2, (value) => {
      calls += 1;
      return value.length;
    });
    memo('a');
    memo('bb');
    memo('a');
    expect(calls).toBe(2);
    memo('ccc');
    memo('a');
    expect(calls).toBe(4);
  });

  it('parses no URL for 20,000 ordinary links', () => {
    // Core has no DOM types: URL is the class src/runtime.d.ts declares
    const scope = globalThis as unknown as { URL: typeof URL };
    const real = scope.URL;
    let parsed = 0;
    scope.URL = class extends real {
      constructor(url: string, base?: string) {
        parsed += 1;
        super(url, base);
      }
    };
    try {
      for (let i = 0; i < 20_000; i += 1) {
        const url = `https://example.test/articles/${i}`;
        xPostRef(url);
        isAvatarUrl(`https://img.example.test/${i}.jpg`);
      }
    } finally {
      scope.URL = real;
    }
    expect(parsed).toBe(0);
  });
});
