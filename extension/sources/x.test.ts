import { describe, expect, it } from 'vitest';
import { xCapture } from './x';

describe('xCapture', () => {
  it('sends the post’s text as the excerpt with its author, and leaves the description alone', () => {
    const payload = xCapture({ id: '1860000000000000001', handle: 'lee_sample', name: 'Lee Sample', text: '  Limewash wants three thin coats.\nMist the wall first.  ' });
    expect(payload).toEqual({
      url: 'https://x.com/lee_sample/status/1860000000000000001',
      source: 'x',
      sourceId: '1860000000000000001',
      list: 'bookmarked',
      title: 'Lee Sample (@lee_sample) on X',
      excerpt: 'Limewash wants three thin coats.\nMist the wall first.',
      authorName: 'Lee Sample',
      authorHandle: 'lee_sample',
      image: undefined,
    });
    expect('description' in payload).toBe(false);
  });

  it('keeps the post’s own picture and never sends an avatar as one', () => {
    const photo = 'https://pbs.twimg.com/media/InventedKiln01?format=jpg&name=large';
    expect(xCapture({ id: '1', handle: 'kiln_notes', image: photo }).image).toBe(photo);
    expect(xCapture({ id: '1', handle: 'kiln_notes', image: 'https://pbs.twimg.com/profile_images/1000000000000000001/kiln_normal.jpg' }).image).toBeUndefined();
    expect(xCapture({ id: '1', handle: 'kiln_notes', image: 'https://pbs.twimg.com/default_profile_images/default_profile_400x400.png' }).image).toBeUndefined();
  });

  it('still saves a post it could read nothing of', () => {
    expect(xCapture({ id: '42' })).toEqual({
      url: 'https://x.com/i/web/status/42',
      source: 'x',
      sourceId: '42',
      list: 'bookmarked',
      title: undefined,
      excerpt: undefined,
      authorName: undefined,
      authorHandle: undefined,
      image: undefined,
    });
    expect(xCapture({ id: '42', handle: 'lee_sample', text: '   ' })).toMatchObject({ title: '@lee_sample on X', excerpt: undefined });
  });

  it('decodes HTML entities (including hex and one level of double encoding) in post text and author name', () => {
    const payload = xCapture({
      id: '1860000000000000002',
      handle: 'lee_sample',
      name: 'Lee &amp; Co&#x27;s',
      text: 'Don&#x27;t skip the first coat &amp; don&amp;#x27;t rush &mdash; &quot;patience&quot;.',
    });
    expect(payload).toMatchObject({
      title: `Lee & Co's (@lee_sample) on X`,
      excerpt: `Don't skip the first coat & don't rush — "patience".`,
      authorName: `Lee & Co's`,
      authorHandle: 'lee_sample',
    });
  });
});
