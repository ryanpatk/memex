import { describe, expect, it } from 'vitest';
import { decodeEntities } from './entities';

describe('decodeEntities', () => {
  it.each([
    ['don&#39;t', "don't"],
    ['don&#x27;t', "don't"],
    ['don&#X27;t', "don't"],
    ['don&apos;t', "don't"],
    ['a &amp; b', 'a & b'],
    ['&lt;b&gt;', '<b>'],
    ['&quot;hi&quot;', '"hi"'],
    ['a&nbsp;b', 'a b'],
    ['wait&hellip;', 'wait…'],
    ['a &mdash; b &ndash; c', 'a — b – c'],
    ['&lsquo;a&rsquo; &ldquo;b&rdquo;', '‘a’ “b”'],
    ['caf&eacute; &copy; 5&deg; &euro;3 &rarr;', 'café © 5° €3 →'],
    ['&#128512;', '😀'],
    ['&#x1F600;', '😀'],
    ['&#150;', '–'], // a C1 number means its Windows-1252 character
  ])('%s → %s', (input, output) => {
    expect(decodeEntities(input)).toBe(output);
  });

  it('decodes once: an escaped reference stays text', () => {
    expect(decodeEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
    expect(decodeEntities('&amp;#39;')).toBe('&#39;');
    expect(decodeEntities('&amp;amp;')).toBe('&amp;');
  });

  it('turns a code point that is no character into U+FFFD', () => {
    expect(decodeEntities('&#0;')).toBe('�');
    expect(decodeEntities('&#xD800;')).toBe('�');
    expect(decodeEntities('&#x110000;')).toBe('�');
    expect(decodeEntities('&#99999999;')).toBe('�');
  });

  it('leaves what is not a reference alone', () => {
    expect(decodeEntities('AT&T; R&D &notathing; &#; &#x; & &amp')).toBe('AT&T; R&D &notathing; &#; &#x; & &amp');
    expect(decodeEntities('')).toBe('');
    expect(decodeEntities('&constructor; &toString;')).toBe('&constructor; &toString;');
  });
});
