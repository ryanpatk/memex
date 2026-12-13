import { beforeAll, describe, expect, it } from 'vitest';
import { handle, scrapePageResponse } from './handler';
import { readPage, TEXT_CAP, TEXT_SCAN_BYTES } from './page';
import { installHTMLRewriter } from './testing/htmlRewriter';
import { htmlResponse, jsonResponse, mockFetch } from './testing/mockFetch';
import type { ScrapedData } from './types';

beforeAll(installHTMLRewriter);

const P1 = 'Lime cures by taking carbon from the air, and it does that at its own pace.';
const P2 = 'Mist the wall before every coat, or the coat dusts off a week later.';
const NAV = 'Home About Pricing Sign in to your account to continue reading this';
const page = (body: string, head = '<title>Limewash notes</title>') => htmlResponse(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`);
const read = (body: string, head?: string, textCap?: number) => readPage(page(body, head), textCap === undefined ? undefined : { textCap });
const scrapeHtml = (body: string, head?: string) => scrapePageResponse(page(body, head), 'https://example.org/notes');

describe('readable text', () => {
  it('prefers <article>, then <main>, then [role=main], then the body', async () => {
    const outside = `<p>${NAV} outside everything.</p>`;
    const inArticle = await read(`${outside}<main><p>In main only, long enough to count as text.</p><article><p>${P1}</p></article></main>`);
    expect(inArticle).toMatchObject({ text: P1, textFrom: 'article' });
    const inMain = await read(`${outside}<main><p>${P1}</p></main>`);
    expect(inMain).toMatchObject({ text: P1, textFrom: 'main' });
    const inRole = await read(`${outside}<div role="main"><p>${P2}</p></div>`);
    expect(inRole).toMatchObject({ text: P2, textFrom: 'main' });
    const inBody = await read(`<div><p>${P1}</p><p>${P2}</p></div>`);
    expect(inBody).toMatchObject({ text: `${P1}\n\n${P2}`, textFrom: 'body' });
  });

  it('an <article> with no paragraphs does not hide the text beside it', async () => {
    const got = await read(`<article><h2>Card</h2></article><main><p>${P1}</p></main>`);
    expect(got).toMatchObject({ text: P1, textFrom: 'main' });
  });

  it('reads paragraphs, h1–h4, list items and quotes, and skips the page’s furniture', async () => {
    const got = await read(`
      <nav><p>${NAV} nav</p></nav>
      <header><p>${NAV} header</p></header>
      <article>
        <h1>Limewash notes</h1>
        <h2>Coats</h2>
        <p>${P1}</p>
        <ul><li>${P2}</li><li>short</li></ul>
        <blockquote>Three coats you can nearly see through beat one that looks finished.</blockquote>
        <h5>An h5 is not read, however long the heading text might be.</h5>
        <div>Loose text in a div is not a paragraph and is not read at all.</div>
        <table><tr><td><p>A table cell paragraph that is long enough to count.</p></td></tr></table>
        <aside><p>${NAV} aside</p></aside>
        <form><p>${NAV} form</p><button>Subscribe to the newsletter right now please</button><select><option>An option that is long enough to count as text</option></select></form>
        <script>var p = "<p>A paragraph inside a script that is long enough.</p>";</script>
        <style>p::after { content: "A paragraph inside a style that is long enough."; }</style>
        <noscript><p>Please enable JavaScript to view this page properly, thanks.</p></noscript>
        <template><p>A paragraph inside a template that is long enough to count.</p></template>
        <svg><title>An svg title</title><text>Some svg text that is long enough to count as text.</text></svg>
        <p aria-hidden="true">Hidden from assistive technology and long enough to count.</p>
        <p hidden>Hidden outright and still long enough to count as text here.</p>
        <input hidden><br hidden>
        <p>After the hidden parts the text goes on as it should, to the end.</p>
      </article>
      <footer><p>${NAV} footer</p></footer>`);
    expect(got.text).toBe([
      'Coats', // the h1 repeats the title and is dropped
      P1,
      P2,
      'Three coats you can nearly see through beat one that looks finished.',
      'After the hidden parts the text goes on as it should, to the end.',
    ].join('\n\n'));
    expect(got.titleText).toBe('Limewash notes');
  });

  it('collapses whitespace, decodes entities (including one level of double encoding), and drops short paragraphs and trailing headings', async () => {
    const got = await read(`<main>
      <p>  Tools &amp;   trowels:\n\t three thin   coats &gt; one&nbsp;thick &#x27;always&#39; &amp;#x27;twice&amp;#x27;. </p>
      <p>Too short.</p>
      <p>&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt; stays plain text, however it was escaped.</p>
      <h3>Nothing follows this</h3></main>`);
    expect(got.text).toBe("Tools & trowels: three thin coats > one thick 'always' 'twice'.\n\n<script>alert(1)</script> stays plain text, however it was escaped.");
  });

  it('handles paragraphs with no end tags and paragraphs inside list items', async () => {
    const got = await read(`<main><p>${P1}<p>${P2}<ul><li><p>A paragraph inside a list item is read exactly once.</p></li></ul></main>`);
    expect(got.text).toBe(`${P1}\n\n${P2}\n\nA paragraph inside a list item is read exactly once.`);
  });

  it('stops at the cap, and the metadata read goes on to the end of the page', async () => {
    const many = Array.from({ length: 6000 }, (_, index) => `<p>Paragraph ${index}: ${P1}</p>`).join('\n');
    const late = '<meta property="og:site_name" content="Late Meta">';
    const got = await read(`<article>${many}</article>${late}`);
    expect(got).toMatchObject({ capTripped: true, textFrom: 'article' });
    expect(got.text.length).toBeGreaterThanOrEqual(TEXT_CAP);
    expect(got.text.length).toBeLessThan(TEXT_CAP + 1000);
    expect(many.length).toBeGreaterThan(TEXT_SCAN_BYTES);
    expect(got.textBytes).toBe(TEXT_SCAN_BYTES);
    expect(got.meta.get('og:site_name')).toBe('Late Meta'); // past where the text pass stopped
    expect(got.bytesRead).toBeGreaterThan(many.length);
    const small = await read(`<article>${many}</article>`, undefined, 300);
    expect(small.text.length).toBeLessThan(600);
    const data = await scrapeHtml(`<article>${many}</article>`);
    expect(data.excerpt!.length).toBeLessThanOrEqual(1500);
    expect(data.excerpt!.endsWith('…')).toBe(true);
    expect(data.excerpt!.startsWith(`Paragraph 0: ${P1}`)).toBe(true);
    expect(data).toMatchObject({ kind: 'page', source: 'page' });
  });

  it('looks a set distance into the page and no further', async () => {
    const filler = `<div>${'<span>x</span>'.repeat(20000)}</div>`;
    const html = `<html><head><title>T</title><meta name="description" content="Described."></head><body>${filler}<main><p>${P1}</p></main></body></html>`;
    const got = await readPage(htmlResponse(html), { textScanBytes: 50_000 });
    expect(got).toMatchObject({ text: '', textBytes: 50_000 });
    expect(got.meta.get('description')).toBe('Described.'); // the fallback is still there
    const far = await readPage(htmlResponse(html), { textScanBytes: 1_000_000 });
    expect(far.text).toBe(P1);
  });

  it('a long menu before the text costs nothing but its bytes', async () => {
    const menu = Array.from({ length: 3000 }, (_, index) => `<li><a href="/${index}">Menu item number ${index} in a long menu</a></li>`).join('');
    const got = await read(`<nav><ul>${menu}</ul></nav><div class="hidden md:block"><p>A class named hidden hides nothing from this reader.</p></div><main><p>${P1}</p></main>`);
    expect(got).toMatchObject({ text: P1, textFrom: 'main' });
  });

  it('leaves out scripts, styles and controls that sit inside a paragraph', async () => {
    const got = await read(`<main><p>Before the junk, <script>var secret = "not text";</script><style>.x{}</style><button>Press</button> and after it, the text goes on.</p><ul><li>An item with <svg><title>icon</title></svg> an icon reads as text only.</li></ul></main>`);
    expect(got.text).toBe('Before the junk, and after it, the text goes on.\n\nAn item with an icon reads as text only.');
  });

  it('textCap 0 reads the metadata only', async () => {
    const got = await read(`<main><p>${P1}</p></main>`, '<title>T</title><meta property="og:title" content="OG">', 0);
    expect(got.text).toBe('');
    expect(got.meta.get('og:title')).toBe('OG');
  });
});

describe('a page’s answer', () => {
  const HEAD = `<title>Limewash notes &amp; more</title>
    <meta property="og:description" content="What I learned &amp; kept.">
    <meta property="og:image" content="/img/wall.jpg">
    <link rel="icon" href="/favicon.png" sizes="32x32">`;

  it('keeps the six old fields exactly and adds the text', async () => {
    const data = await scrapeHtml(`<main><p>${P1}</p></main>`, HEAD);
    expect(data).toMatchObject({
      title: 'Limewash notes & more',
      description: 'What I learned & kept.',
      image: 'https://example.org/img/wall.jpg',
      logo: 'https://example.org/favicon.png',
      url: 'https://example.org/notes',
      excerpt: P1,
      kind: 'page',
      source: 'page',
    });
    expect(typeof data.scrapedAt).toBe('string');
    expect(data.author).toBeUndefined();
  });

  it('falls back to the JSON-LD description, then the meta description', async () => {
    const ld = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"x"},{"@type":"Article","description":"The article, described &amp; structured."}]}</script>`;
    const fromLd = await scrapeHtml('<div id="app"></div>', HEAD + ld);
    expect(fromLd).toMatchObject({ excerpt: 'The article, described & structured.', source: 'meta', kind: 'page' });
    const broken = await scrapeHtml('<div id="app"></div>', `${HEAD}<script type="application/ld+json">{not json</script>`);
    expect(broken).toMatchObject({ excerpt: 'What I learned & kept.', source: 'meta' });
    const fromMeta = await scrapeHtml('<div id="app"></div>', HEAD);
    expect(fromMeta).toMatchObject({ excerpt: 'What I learned & kept.', source: 'meta' });
  });

  it('no text and no description: an empty excerpt and no source (the caller marks it skipped)', async () => {
    const data = await scrapeHtml('<div id="app"></div><script src="/app.js"></script>');
    expect(data.excerpt).toBe('');
    expect(data.source).toBeUndefined();
    expect(data.kind).toBe('page');
    expect(data.title).toBe('Limewash notes');
  });

  it('never gives an X avatar as a page’s picture', async () => {
    const data = await scrapeHtml(`<main><p>${P1}</p></main>`, '<title>T</title><meta property="og:image" content="https://pbs.twimg.com/profile_images/1000000000000000001/someone_normal.jpg">');
    expect(data.image).toBeUndefined();
  });

  it('through the handler: GET and POST give the same page answer; a non-200 is still a failed scrape', async () => {
    const table = { 'example.org': page(`<article><p>${P1}</p></article>`, HEAD) };
    const viaGet = await handle(new Request('https://scraper.example/api/scrape?url=https%3A%2F%2Fexample.org%2Fnotes'), { ALLOWED_ORIGINS: '*' }, { fetch: mockFetch(table).fetch });
    const viaPost = await handle(new Request('https://scraper.example/api/scrape', { method: 'POST', body: JSON.stringify({ url: 'https://example.org/notes', known: { text: 'ignored for a page' } }) }), { ALLOWED_ORIGINS: '*' }, { fetch: mockFetch(table).fetch });
    const a = ((await viaGet.json()) as { data: ScrapedData }).data;
    const b = ((await viaPost.json()) as { data: ScrapedData }).data;
    expect(a).toMatchObject({ title: 'Limewash notes & more', excerpt: P1, source: 'page' });
    expect({ ...b, scrapedAt: '' }).toEqual({ ...a, scrapedAt: '' });
    expect(viaGet.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const failed = await handle(new Request('https://scraper.example/api/scrape?url=https%3A%2F%2Fexample.org%2Fnotes'), { ALLOWED_ORIGINS: '' }, { fetch: mockFetch({ 'example.org': jsonResponse({}, 403) }).fetch });
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ success: false, error: 'Upstream responded 403' });
  });
});
