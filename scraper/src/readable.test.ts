import { describe, expect, it } from 'vitest';
import { extractReadable } from './readable';

const P = 'Lime cures by taking carbon from the air, and it does that at its own pace.';
const text = (html: string, cap = 20_000, title = '') => extractReadable(html, cap, title).text;

describe('extractReadable', () => {
  it('is not fooled by markup that only looks like text, or text that looks like markup', () => {
    expect(text(`<p title="a > b" data-x='</p>'>${P}</p>`)).toBe(P);
    expect(text(`<!-- <p>A paragraph inside a comment, long enough to count.</p> --><p>${P}</p>`)).toBe(P);
    expect(text(`<P CLASS="x">${P}</P><SCRIPT>if (a < b) { document.write("<p>No, this is script, not a paragraph.</p>"); }</SCRIPT>`)).toBe(P);
    expect(text('<p>When a < b and b > c, then 1 <3 is still text, all of it, as in a browser.</p>')).toBe('When a < b and b > c, then 1 <3 is still text, all of it, as in a browser.');
    expect(text(`<style>p > a { color: red }</style><textarea><p>typed text is not page text at all</p></textarea><p>${P}</p>`)).toBe(P);
    expect(text('<p>An unclosed <b attribute="never ends')).toBe('');
    expect(text('')).toBe('');
  });

  it('reads `hidden` and `role` as attributes, not as words', () => {
    expect(text(`<div class="hidden lg:flex" data-role="main"><p>${P}</p></div>`)).toBe(P);
    expect(text(`<div hidden><p>${P}</p></div>`)).toBe('');
    expect(text(`<div HIDDEN=""><div><p>${P}</p></div></div><p>Shown, and long enough to be a paragraph.</p>`)).toBe('Shown, and long enough to be a paragraph.');
    expect(text(`<div aria-hidden='true'><p>${P}</p></div>`)).toBe('');
    expect(text(`<div aria-hidden="false"><p>${P}</p></div>`)).toBe(P);
    expect(extractReadable(`<p>Outside the main part, but long enough to count.</p><div role=main><div><p>${P}</p></div></div>`, 20_000).from).toBe('main');
  });

  it('follows a skipped region to its own end tag, through the same tag nested inside', () => {
    expect(text(`<nav><nav><p>Inner menu text that is long enough to count.</p></nav><p>Outer menu text that is long enough to count.</p></nav><p>${P}</p>`)).toBe(P);
    expect(text(`<table><tr><td><table><tr><td><p>Nested cell text, long enough to count here.</p></td></tr></table><p>Outer cell text, long enough to count here.</p></td></tr></table><p>${P}</p>`)).toBe(P);
    expect(text(`<form><input hidden><img hidden src="x"><p>A form's paragraph is long enough but skipped.</p></form><p>${P}</p>`)).toBe(P);
  });

  it('ends a paragraph at the next block even with no end tag, and turns <br> into a space', () => {
    expect(text(`<p>${P}<div>Loose text in a div is not a paragraph and is not read.</div><p>Line one of the next<br>line two of the same paragraph.`)).toBe(`${P}\n\nLine one of the next line two of the same paragraph.`);
  });

  it('stops at the cap', () => {
    const many = `<article>${`<p>${P}</p>`.repeat(1000)}</article>`;
    const got = extractReadable(many, 500);
    expect(got.capTripped).toBe(true);
    expect(got.text.length).toBeLessThan(700);
  });

  it('drops a first heading that repeats the title, and headings left at the end', () => {
    expect(text(`<main><h1>Limewash &amp; notes</h1><p>${P}</p><h2>Related</h2></main>`, 20_000, 'Limewash &amp; notes | A blog')).toBe(P);
    expect(text(`<main><h1>Another heading</h1><p>${P}</p></main>`, 20_000, 'Limewash notes')).toBe(`Another heading\n\n${P}`);
  });
});
