import { describe, expect, it } from 'vitest';
import { decodeHtmlEntities } from './entities';

describe('decodeHtmlEntities', () => {
  it.each([
    ['don&#39;t', "don't"],
    ['don&#x27;t', "don't"],
    ['don&#X27;t', "don't"],
    ['don&apos;t', "don't"],
    ['a &amp; b', 'a & b'],
    ['&lt;b&gt;', '<b>'],
    ['&quot;hi&quot;', '"hi"'],
    ['a&nbsp;b', 'a\u00a0b'],
    ['wait&hellip;', 'wait…'],
    ['a &mdash; b &ndash; c', 'a — b – c'],
    ['&lsquo;a&rsquo; &ldquo;b&rdquo;', '‘a’ “b”'],
    ['caf&eacute; &copy; 5&deg; &euro;3 &rarr;', 'café © 5° €3 →'],
    ['&#128512;', '😀'],
    ['&#x1F600;', '😀'],
    ['&#150;', '–'],
    ['A &AMP; B &QUOT;ok&QUOT;', 'A & B "ok"'],
    ['path&sol;to&num;one', 'path/to#one'],
  ])('%s → %s', (input, output) => {
    expect(decodeHtmlEntities(input)).toBe(output);
  });

  it('unwinds one level of double encoding, and stops there', () => {
    expect(decodeHtmlEntities('don&amp;#x27;t')).toBe("don't");
    expect(decodeHtmlEntities('don&amp;#39;t')).toBe("don't");
    expect(decodeHtmlEntities('Tom &amp;amp; Jerry')).toBe('Tom & Jerry');
    expect(decodeHtmlEntities('&amp;quot;quoted&amp;quot;')).toBe('"quoted"');
    expect(decodeHtmlEntities('&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;')).toBe('<script>alert(1)</script>');
    // Triple encoding stops after two passes (never loops unboundedly)
    expect(decodeHtmlEntities('&amp;amp;#x27;')).toBe('&#x27;');
  });

  it('replaces invalid code points with U+FFFD', () => {
    expect(decodeHtmlEntities('&#0;')).toBe('\ufffd');
    expect(decodeHtmlEntities('&#xD800;')).toBe('\ufffd');
    expect(decodeHtmlEntities('&#x110000;')).toBe('\ufffd');
    expect(decodeHtmlEntities('&#99999999;')).toBe('\ufffd');
  });

  it('leaves non-entities and prototype keys untouched', () => {
    expect(decodeHtmlEntities('AT&T; R&D &notathing; &#; &#x; & &amp')).toBe('AT&T; R&D &notathing; &#; &#x; & &amp');
    expect(decodeHtmlEntities('')).toBe('');
    expect(decodeHtmlEntities('plain text with no ampersand')).toBe('plain text with no ampersand');
    expect(decodeHtmlEntities('&constructor; &toString;')).toBe('&constructor; &toString;');
  });
});
