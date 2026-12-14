import { describe, expect, it } from 'vitest';
import { SITE_BRAND_LABELS, siteBrandOf } from './siteBrand';

describe('siteBrandOf', () => {
  it('detects all supported brands from URLs and capture sources', () => {
    expect(siteBrandOf({ url: 'https://x.com/lee_sample/status/123', source: 'x' })).toBe('x');
    expect(siteBrandOf({ url: 'https://mobile.twitter.com/lee_sample/status/123' })).toBe('x');
    expect(siteBrandOf({ url: 'https://www.pinterest.com/pin/12345/', source: 'pinterest' })).toBe('pinterest');
    expect(siteBrandOf({ url: 'https://pin.it/abc123' })).toBe('pinterest');
    expect(siteBrandOf({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', source: 'youtube' })).toBe('youtube');
    expect(siteBrandOf({ url: 'https://youtu.be/dQw4w9WgXcQ' })).toBe('youtube');
    expect(siteBrandOf({ url: 'https://www.instagram.com/p/abc123/' })).toBe('instagram');
    expect(siteBrandOf({ url: 'https://old.reddit.com/r/design/comments/xyz' })).toBe('reddit');
    expect(siteBrandOf({ url: 'https://github.com/org/repo' })).toBe('github');
    expect(siteBrandOf({ url: 'https://www.tiktok.com/@creator/video/123' })).toBe('tiktok');
    expect(siteBrandOf({ url: 'https://bsky.app/profile/sample.bsky.social/post/123' })).toBe('bluesky');
  });

  it('provides accessible labels for every supported brand', () => {
    expect(SITE_BRAND_LABELS.x).toBe('X');
    expect(SITE_BRAND_LABELS.pinterest).toBe('Pinterest');
    expect(SITE_BRAND_LABELS.youtube).toBe('YouTube');
    expect(SITE_BRAND_LABELS.instagram).toBe('Instagram');
    expect(SITE_BRAND_LABELS.reddit).toBe('Reddit');
    expect(SITE_BRAND_LABELS.github).toBe('GitHub');
    expect(SITE_BRAND_LABELS.tiktok).toBe('TikTok');
    expect(SITE_BRAND_LABELS.bluesky).toBe('Bluesky');
  });

  it('returns null for unknown sites', () => {
    expect(siteBrandOf({ url: 'https://example.org/essay', source: 'web' })).toBeNull();
    expect(siteBrandOf({ url: 'https://news.ycombinator.com/item?id=1' })).toBeNull();
  });
});
