import { beforeAll, describe, expect, it } from 'vitest';
import { handle } from '../handler';
import {
  AVATAR, AVATAR_BIG, LONG_TEXT, PHOTO_1, PHOTO_2, POST_ID, POST_URL, VIDEO_THUMB,
  fxtwitterAnswer, oembedAnswer, syndicationAnswer, xPageHtml,
} from '../testing/fixtures';
import { installHTMLRewriter } from '../testing/htmlRewriter';
import { htmlResponse, jsonResponse, mockFetch } from '../testing/mockFetch';
import type { Answer } from '../testing/mockFetch';
import type { Env, ScrapedData } from '../types';
import { chainFrom, runChain, scrapeXPost } from './chain';
import { xPostRef } from './ref';
import { readEmbedHtml, syndicationText } from './sources';

beforeAll(installHTMLRewriter);

const ENV: Env = { ALLOWED_ORIGINS: '*' };
const FX = 'api.fxtwitter.com';
const SYN = 'cdn.syndication.twimg.com';
const OEMBED = 'publish.twitter.com';
const PAGE = 'x.com';
const FAST = { stepTimeoutMs: 40, budgetMs: 200 };

const post = async (table: Record<string, Answer | undefined>, known?: Parameters<typeof scrapeXPost>[3], env: Env = ENV, url = POST_URL) => {
  const net = mockFetch(table);
  const target = new URL(url);
  const data = await scrapeXPost(target, xPostRef(target)!, env, known, { fetch: net.fetch, ...FAST });
  return { data, net };
};

/** No count of likes, reposts, replies, views or followers, under any name, at any depth. */
const expectNoEngagement = (data: unknown) => {
  const body = JSON.stringify(data);
  expect(body).not.toMatch(/"(likes|retweets|replies|bookmarks|quotes|views|followers|following|favorite_count|conversation_count|reposts|view_count)"/i);
  for (const count of ['159', '26535', '4321']) expect(body).not.toContain(count);
};

describe('the X chain', () => {
  it('fxtwitter answers first: the whole long post, its author, pictures, quoted post and thread flag', async () => {
    const { data, net } = await post({ [FX]: jsonResponse(fxtwitterAnswer()) });
    expect(net.hosts()).toEqual([FX]);
    expect(net.calls[0].url).toBe(`https://api.fxtwitter.com/lee_sample/status/${POST_ID}`);
    expect(data).toMatchObject({
      title: 'Lee Sample (@lee_sample) on X',
      description: LONG_TEXT,
      excerpt: LONG_TEXT,
      kind: 'x-post',
      source: 'fxtwitter',
      image: PHOTO_1,
      url: POST_URL,
      author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR.replace('_normal', '_200x200') },
      media: [{ type: 'photo', url: PHOTO_1 }, { type: 'photo', url: PHOTO_2 }, { type: 'video', url: VIDEO_THUMB, thumb: VIDEO_THUMB }],
      thread: true,
      lang: 'en',
      created_at: '2024-11-22T16:00:00.000Z',
    });
    expect(data?.quoted).toMatchObject({ author_name: 'Dana Example', author_handle: 'dana_example', url: 'https://x.com/dana_example/status/1850000000000000009' });
    expect(data?.quoted?.text.length).toBeLessThanOrEqual(300);
    expect(data?.truncated).toBeUndefined();
    expectNoEngagement(data);
  });

  it('identifies itself to the JSON sources, sends no cookies and follows nothing by itself', async () => {
    const { net } = await post({ [FX]: jsonResponse(fxtwitterAnswer()) });
    const init = net.calls[0].init as RequestInit & { headers: Record<string, string> };
    expect(init.headers['User-Agent']).toContain('memex-scraper');
    expect(init.redirect).toBe('manual');
    expect(Object.keys(init).sort()).toEqual(['headers', 'method', 'redirect', 'signal']);
    expect(JSON.stringify(init.headers).toLowerCase()).not.toContain('cookie');
    expect(JSON.stringify(init.headers).toLowerCase()).not.toContain('authorization');
  });

  it('caps a post at 4,000 characters and at four pictures, and tolerates missing fields', async () => {
    const photos = Array.from({ length: 6 }, (_, index) => ({ type: 'photo', url: `https://pbs.twimg.com/media/Invented${index}.jpg` }));
    const { data } = await post({ [FX]: jsonResponse({ tweet: { text: 'word '.repeat(2000), media: { all: photos } } }) });
    expect(data?.excerpt?.length).toBeLessThanOrEqual(4000);
    expect(data?.media).toHaveLength(4);
    expect(data?.title).toBe('@lee_sample on X');
    expect(data?.author).toEqual({ handle: 'lee_sample' });
    expect(data?.quoted).toBeUndefined();
  });

  it.each([
    ['a 5xx', jsonResponse({ code: 500, message: 'API_FAIL' }, 500)],
    ['a time-out', 'hang' as const],
    ['a network error', new Error('connection reset')],
    ['something that is not JSON', htmlResponse('<html>oops</html>')],
    ['JSON of the wrong shape', jsonResponse({ code: 200, tweet: { text: 42 } })],
    ['an empty post', jsonResponse({ tweet: { text: '   ' } })],
    ['a 404', jsonResponse({ code: 404, message: 'NOT_FOUND' }, 404)],
  ])('fxtwitter gives %s: syndication answers', async (_, answer) => {
    const { data, net } = await post({ [FX]: answer, [SYN]: jsonResponse(syndicationAnswer()) });
    expect(net.hosts()).toEqual([FX, SYN]);
    expect(new URL(net.calls[1].url).searchParams.get('id')).toBe(POST_ID);
    expect(new URL(net.calls[1].url).searchParams.get('token')).toMatch(/^[a-z1-9]+$/);
    expect(data).toMatchObject({
      source: 'syndication',
      // entities decoded once, the short link written out, the post's own picture link gone
      excerpt: 'Tools & trowels: three thin coats > one thick. Notes https://example.org/limewash-notes',
      author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR_BIG },
      image: PHOTO_1,
      media: [{ type: 'photo', url: PHOTO_1 }],
      quoted: { text: 'Every option you add is a decision you handed to someone else.', author_handle: 'dana_example', url: 'https://x.com/dana_example/status/1850000000000000009' },
      created_at: '2024-11-22T16:00:00.000Z',
    });
    expectNoEngagement(data);
  });

  it('syndication: a deleted post is no answer; a long post is marked shortened; a self-reply is a thread', async () => {
    const gone = await post({ [SYN]: jsonResponse({ __typename: 'TweetTombstone', tombstone: { text: { text: 'This Post was deleted.' } } }) }, undefined, { ...ENV, X_CHAIN: 'syndication' });
    expect(gone.data).toBeNull();
    const long = await post({ [SYN]: jsonResponse(syndicationAnswer({ note_tweet: { id: 'x' }, in_reply_to_screen_name: 'Lee_Sample' })) }, undefined, { ...ENV, X_CHAIN: 'syndication' });
    expect(long.data).toMatchObject({ truncated: true, thread: true });
  });

  it('syndicationText drops a reply’s leading mentions and survives bad indices', () => {
    expect(syndicationText({ text: '@dana_example agreed &amp; noted', display_text_range: [14, 32] })).toBe('agreed & noted');
    expect(syndicationText({ text: 'short', entities: { urls: [{ indices: [3, 99], expanded_url: 'https://example.org' }], media: [{ indices: 'x' }] } })).toBe('short');
    expect(syndicationText({ text: '😀 see https://t.co/abcdefghij', entities: { urls: [{ indices: [6, 29], expanded_url: 'https://example.org/a' }] } })).toBe('😀 see https://example.org/a');
    expect(syndicationText({})).toBe('');
  });

  it('both fail: the official embed answers, and says it may be shortened', async () => {
    const { data, net } = await post({ [FX]: jsonResponse({}, 503), [SYN]: 'hang', [OEMBED]: jsonResponse(oembedAnswer()) });
    expect(net.hosts()).toEqual([FX, SYN, OEMBED]);
    expect(new URL(net.calls[2].url).searchParams.get('url')).toBe(POST_URL);
    expect(new URL(net.calls[2].url).searchParams.get('omit_script')).toBe('1');
    expect(new URL(net.calls[2].url).searchParams.get('dnt')).toBe('true');
    expect(data).toMatchObject({
      source: 'oembed',
      truncated: true,
      excerpt: "Limewash wants three thin coats & a wet edge.\n\nDon't rush it, @dana_example #lime",
      author: { name: 'Lee Sample', handle: 'lee_sample' },
      title: 'Lee Sample (@lee_sample) on X',
      lang: 'en',
    });
    expect(data?.image).toBeUndefined();
  });

  it('the embed’s redirect to X’s other publish host is followed; one that leaves is not', async () => {
    const moved = new Response(null, { status: 301, headers: { Location: `https://publish.x.com/oembed?url=${encodeURIComponent(POST_URL)}` } });
    const ok = await post({ [OEMBED]: moved, 'publish.x.com': jsonResponse(oembedAnswer()) }, undefined, { ...ENV, X_CHAIN: 'oembed' });
    expect(ok.net.hosts()).toEqual([OEMBED, 'publish.x.com']);
    expect(ok.data?.source).toBe('oembed');

    const away = new Response(null, { status: 302, headers: { Location: 'https://evil.example/oembed' } });
    const no = await post({ [OEMBED]: away, 'evil.example': jsonResponse(oembedAnswer()) }, undefined, { ...ENV, X_CHAIN: 'oembed' });
    expect(no.net.hosts()).toEqual([OEMBED]);
    expect(no.data).toBeNull();
  });

  it('no source follows a redirect off its own host', async () => {
    const away = () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/steal' } });
    const { data, net } = await post({ [FX]: away, [SYN]: away, [OEMBED]: away, [PAGE]: away, 'evil.example': jsonResponse(fxtwitterAnswer()) });
    expect(net.hosts()).toEqual([FX, SYN, OEMBED, PAGE]);
    expect(data).toBeNull();
  });

  it('readEmbedHtml reads the first paragraph only, as text', async () => {
    const read = await readEmbedHtml('<blockquote><p lang="und">one &lt;script&gt;alert(1)&lt;/script&gt;<br>two</p><p>second paragraph</p>&mdash; A &amp; B (@a_b) <a href="#">2024</a></blockquote>');
    expect(read.text).toBe('one <script>alert(1)</script>\ntwo');
    expect(read.tail).toContain('— A & B (@a_b)');
    expect(read.lang).toBeUndefined();
  });

  it('all three fail: the page’s meta tags answer, and an avatar is the author’s, never the picture', async () => {
    const { data, net } = await post({ [FX]: jsonResponse({}, 500), [SYN]: jsonResponse({}, 404), [OEMBED]: jsonResponse({}, 404), [PAGE]: htmlResponse(xPageHtml()) });
    expect(net.hosts()).toEqual([FX, SYN, OEMBED, PAGE]);
    expect(data).toMatchObject({
      source: 'meta',
      kind: 'x-post',
      title: 'Lee Sample (@lee_sample) on X',
      excerpt: "Limewash wants three thin coats, never one thick one. Don't rush it.",
      description: "Limewash wants three thin coats, never one thick one. Don't rush it.",
      author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR_BIG },
    });
    expect(data?.image).toBeUndefined();
    expect(data?.media).toBeUndefined();
  });

  it('the meta source keeps a real picture of the post', async () => {
    const { data } = await post({ [PAGE]: htmlResponse(xPageHtml(PHOTO_1)) }, undefined, { ...ENV, X_CHAIN: 'meta' });
    expect(data).toMatchObject({ image: PHOTO_1, media: [{ type: 'photo', url: PHOTO_1 }], author: { name: 'Lee Sample', handle: 'lee_sample' } });
    expect(data?.author?.avatar).toBeUndefined();
  });

  it('every source fails: no answer, and nothing is thrown', async () => {
    const { data, net } = await post({ [FX]: new Error('down'), [SYN]: 'hang', [OEMBED]: htmlResponse('nope'), [PAGE]: htmlResponse('<html><head></head></html>') });
    expect(data).toBeNull();
    expect(net.calls).toHaveLength(4); // one attempt each, no retry
  });

  it('a source that throws is skipped', async () => {
    const boom = { name: 'fxtwitter' as const, resolve: async () => { throw new Error('bug'); } };
    const fine = { name: 'syndication' as const, resolve: async () => ({ text: 'still here' }) };
    const found = await runChain({ handle: 'lee_sample', id: POST_ID }, { ...ENV, X_CHAIN: 'fxtwitter,syndication' }, { sources: { fxtwitter: boom, syndication: fine }, ...FAST });
    expect(found).toEqual({ post: { text: 'still here' }, source: 'syndication' });
  });

  it('the whole chain has a budget: once it is spent no further source is asked', async () => {
    let clock = 0;
    const slow = (name: 'fxtwitter' | 'syndication' | 'oembed') => ({ name, resolve: async () => { clock += 3000; return null; } });
    const asked: string[] = [];
    const last = { name: 'meta' as const, resolve: async () => { asked.push('meta'); return { text: 'late' }; } };
    const found = await runChain({ handle: null, id: POST_ID }, ENV, {
      now: () => clock, budgetMs: 8000, stepTimeoutMs: 3000,
      sources: { fxtwitter: slow('fxtwitter'), syndication: slow('syndication'), oembed: slow('oembed'), meta: last },
    });
    expect(asked).toEqual([]); // 9 s gone before the fourth
    expect(found).toBeNull();
  });
});

describe('X_CHAIN', () => {
  const names = (value: string | undefined) => chainFrom({ ...ENV, X_CHAIN: value }).map((source) => source.name);

  it('gives the order, and leaving a name out switches that source off', () => {
    expect(names(undefined)).toEqual(['fxtwitter', 'syndication', 'oembed', 'meta']);
    expect(names('oembed, fxtwitter')).toEqual(['oembed', 'fxtwitter']);
    expect(names('syndication,syndication,nonsense,META')).toEqual(['syndication', 'meta']);
    expect(names('')).toEqual([]);
    expect(names('off')).toEqual([]);
    expect(names('constructor,__proto__')).toEqual([]);
  });

  it('is honoured: order', async () => {
    const { data, net } = await post({ [FX]: jsonResponse(fxtwitterAnswer()), [OEMBED]: jsonResponse(oembedAnswer()) }, undefined, { ...ENV, X_CHAIN: 'oembed,fxtwitter' });
    expect(net.hosts()).toEqual([OEMBED]);
    expect(data?.source).toBe('oembed');
  });

  it('is honoured: a source left out is never asked', async () => {
    const { data, net } = await post({ [FX]: jsonResponse(fxtwitterAnswer()), [SYN]: jsonResponse(syndicationAnswer()) }, undefined, { ...ENV, X_CHAIN: 'syndication,oembed,meta' });
    expect(net.hosts()).toEqual([SYN]);
    expect(data?.source).toBe('syndication');
  });

  it('off: no request leaves at all', async () => {
    const { data, net } = await post({ [FX]: jsonResponse(fxtwitterAnswer()) }, undefined, { ...ENV, X_CHAIN: 'off' });
    expect(net.calls).toEqual([]);
    expect(data).toBeNull();
  });

  it('FXTWITTER_BASE moves the fxtwitter source, and only to an https origin', async () => {
    const moved = await post({ 'fx.example.org': jsonResponse(fxtwitterAnswer()) }, undefined, { ...ENV, X_CHAIN: 'fxtwitter', FXTWITTER_BASE: 'https://fx.example.org/ignored/path' });
    expect(moved.net.calls[0].url).toBe(`https://fx.example.org/lee_sample/status/${POST_ID}`);
    expect(moved.data?.source).toBe('fxtwitter');
    const bad = await post({ [FX]: jsonResponse(fxtwitterAnswer()) }, undefined, { ...ENV, X_CHAIN: 'fxtwitter', FXTWITTER_BASE: 'http://10.0.0.1' });
    expect(bad.net.hosts()).toEqual([FX]);
  });

  it('a post without a handle asks fxtwitter under /i/', async () => {
    const { net, data } = await post({ [FX]: jsonResponse(fxtwitterAnswer()) }, undefined, ENV, `https://twitter.com/i/web/status/${POST_ID}`);
    expect(net.calls[0].url).toBe(`https://api.fxtwitter.com/i/status/${POST_ID}`);
    expect(data?.url).toBe(POST_URL);
  });

  it('decodes HTML entities (including hex and one level of double encoding) across fxtwitter, syndication, oembed and known text', async () => {
    const fx = fxtwitterAnswer({
      text: 'Don&#x27;t rush limewash &amp; plaster &amp;#x27;notes&amp;#x27; &mdash; &quot;thin coats&quot;',
      author: { name: 'Lee &amp; Co&#x27;s Studio', screen_name: 'lee_sample', avatar_url: AVATAR },
      quote: { text: 'It&#39;s &amp;amp; better wet', author: { name: 'Dana &amp; Sons', screen_name: 'dana_example' }, url: 'https://x.com/dana_example/status/1860000000000000009' },
    });
    const gotFx = await post({ [FX]: jsonResponse(fx) }, undefined, { ...ENV, X_CHAIN: 'fxtwitter' });
    expect(gotFx.data?.excerpt).toBe(`Don't rush limewash & plaster 'notes' — "thin coats"`);
    expect(gotFx.data?.author?.name).toBe(`Lee & Co's Studio`);
    expect(gotFx.data?.title).toBe(`Lee & Co's Studio (@lee_sample) on X`);
    expect(gotFx.data?.quoted).toMatchObject({ text: `It's & better wet`, author_name: 'Dana & Sons' });

    const syn = syndicationAnswer({
      text: 'It&#x27;s &amp;amp; plain',
      user: { name: 'Lee &amp; Co', screen_name: 'lee_sample', profile_image_url_https: AVATAR },
      quoted_tweet: { id_str: '1860000000000000009', text: 'Don&amp;#x27;t quit', user: { name: 'Dana &#x27;D&#x27;', screen_name: 'dana_example' } },
    });
    const gotSyn = await post({ [SYN]: jsonResponse(syn) }, undefined, { ...ENV, X_CHAIN: 'syndication' });
    expect(gotSyn.data?.excerpt).toBe(`It's & plain`);
    expect(gotSyn.data?.author?.name).toBe('Lee & Co');
    expect(gotSyn.data?.quoted).toMatchObject({ text: `Don't quit`, author_name: `Dana 'D'` });

    const oe = {
      ...oembedAnswer('<blockquote><p lang="en">Don&amp;#x27;t skip the primer.</p>&mdash; Lee &amp; Co&#x27;s (@lee_sample) <a href="#">2024</a></blockquote>'),
      author_name: 'Lee &amp; Co&#x27;s',
    };
    const gotOe = await post({ [OEMBED]: jsonResponse(oe) }, undefined, { ...ENV, X_CHAIN: 'oembed' });
    expect(gotOe.data?.excerpt).toBe(`Don't skip the primer.`);
    expect(gotOe.data?.author?.name).toBe(`Lee & Co's`);

    const gotKnown = await post({}, { text: 'Don&#x27;t skip &amp;#x27;known&amp;#x27;', author_name: 'Lee &amp; Co', author_handle: 'lee_sample' }, { ...ENV, X_CHAIN: 'off' });
    expect(gotKnown.data?.excerpt).toBe(`Don't skip 'known'`);
    expect(gotKnown.data?.author?.name).toBe('Lee & Co');
  });
});

describe('text the extension already has', () => {
  const known = { text: '  Limewash wants three thin coats, never one thick one.  ', author_name: 'Lee S.', author_handle: '@lee_sample' };

  it('is the text; the chain still runs once for the author, pictures and quoted post', async () => {
    const { data, net } = await post({ [FX]: jsonResponse(fxtwitterAnswer({ text: 'Something else entirely.' })) }, known);
    expect(net.hosts()).toEqual([FX]);
    expect(data).toMatchObject({
      source: 'extension',
      excerpt: 'Limewash wants three thin coats, never one thick one.',
      description: 'Limewash wants three thin coats, never one thick one.',
      author: { name: 'Lee Sample', handle: 'lee_sample' },
      image: PHOTO_1,
    });
    expect(data?.quoted?.author_handle).toBe('dana_example');
  });

  it('gives way to the chain’s text only when that is longer and starts with it', async () => {
    const { data } = await post({ [FX]: jsonResponse(fxtwitterAnswer()) }, known);
    expect(data).toMatchObject({ source: 'fxtwitter', excerpt: LONG_TEXT });
  });

  it('stands alone when every source fails or the chain is off', async () => {
    const failed = await post({}, known);
    expect(failed.net.calls).toHaveLength(4);
    expect(failed.data).toMatchObject({ source: 'extension', kind: 'x-post', title: 'Lee S. (@lee_sample) on X', author: { name: 'Lee S.', handle: 'lee_sample' } });
    expect(failed.data?.image).toBeUndefined();
    const off = await post({ [FX]: jsonResponse(fxtwitterAnswer()) }, known, { ...ENV, X_CHAIN: '' });
    expect(off.net.calls).toEqual([]);
    expect(off.data?.excerpt).toBe('Limewash wants three thin coats, never one thick one.');
  });
});

describe('the handler', () => {
  const call = async (request: Request, table: Record<string, Answer | undefined>, env: Env = ENV) => {
    const net = mockFetch(table);
    const response = await handle(request, env, { fetch: net.fetch, ...FAST });
    const raw = await response.text();
    return { response, net, body: (raw ? JSON.parse(raw) : {}) as { success: boolean; data?: ScrapedData; error?: string } };
  };
  const get = (url: string) => new Request(`https://scraper.example/api/scrape?url=${encodeURIComponent(url)}`);
  const postJson = (body: unknown) => new Request('https://scraper.example/api/scrape', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  it('GET still answers with the six old fields, now with the post’s text in description', async () => {
    const { response, body } = await call(get(POST_URL), { [FX]: jsonResponse(fxtwitterAnswer()) });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect(body.success).toBe(true);
    for (const key of ['title', 'description', 'image', 'logo', 'url', 'scrapedAt']) expect(body.data).toHaveProperty(key);
    expect(body.data?.title).toBe('Lee Sample (@lee_sample) on X');
    expect(body.data?.description).toBe(LONG_TEXT);
    expectNoEngagement(body);
  });

  it('POST takes { url } as before, and { url, known }', async () => {
    const plain = await call(postJson({ url: POST_URL }), { [FX]: jsonResponse(fxtwitterAnswer()) });
    expect(plain.body.data?.source).toBe('fxtwitter');
    expect(plain.response.headers.get('Cache-Control')).toBe('no-store');
    const withKnown = await call(postJson({ url: POST_URL, known: { text: 'From the page.', author_handle: 'lee_sample', likes: 9 } }), {});
    expect(withKnown.body.data).toMatchObject({ source: 'extension', excerpt: 'From the page.', kind: 'x-post' });
    const junk = await call(postJson({ url: POST_URL, known: 'not an object' }), { [FX]: jsonResponse(fxtwitterAnswer()) });
    expect(junk.body.data?.source).toBe('fxtwitter');
  });

  it('every source failing is a failed scrape (502), not a throw', async () => {
    const { response, body } = await call(get(POST_URL), {});
    expect(response.status).toBe(502);
    expect(body).toEqual({ success: false, error: 'No source answered for this post' });
  });

  it.each([
    `https://x.com/lee_sample/status/${POST_ID}%2F..%2F..%2Fadmin`,
    'https://x.com/lee_sample/status/12abc',
    'https://x.com/lee-sample%3Fa=b/status/12',
    'https://x.com/i/web/status/999999999999999999999',
  ])('a hostile id or handle (%s) never reaches a source', async (url) => {
    const { net } = await call(get(url), { [PAGE]: htmlResponse('<html><head><title>X</title></head></html>') });
    for (const host of net.hosts()) expect([FX, SYN, OEMBED, 'publish.x.com']).not.toContain(host);
    // It is read as an ordinary page, at exactly the address given.
    expect(net.calls.every((one) => new URL(one.url).hostname === PAGE)).toBe(true);
  });

  it('refuses private hosts and other paths as before', async () => {
    expect((await call(get('http://127.0.0.1/admin'), {})).response.status).toBe(400);
    expect((await call(get('http://localhost:8787'), {})).response.status).toBe(400);
    expect((await call(new Request('https://scraper.example/other'), {})).response.status).toBe(404);
    expect((await call(new Request('https://scraper.example/api/scrape', { method: 'OPTIONS' }), {})).response.status).toBe(204);
  });
});
