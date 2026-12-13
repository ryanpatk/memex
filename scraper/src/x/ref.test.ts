import { describe, expect, it } from 'vitest';
import { canonicalPostUrl, normalizeHandle, syndicationToken, xPostRef } from './ref';

const ref = (url: string) => xPostRef(new URL(url));

describe('xPostRef', () => {
  it.each([
    ['https://x.com/lee_sample/status/1860000000000000001', 'lee_sample', '1860000000000000001'],
    ['https://twitter.com/lee_sample/status/1860000000000000001?s=20', 'lee_sample', '1860000000000000001'],
    ['https://www.x.com/lee_sample/status/12/photo/1', 'lee_sample', '12'],
    ['https://www.twitter.com/lee_sample/statuses/12', 'lee_sample', '12'],
    ['https://mobile.twitter.com/lee_sample/status/12', 'lee_sample', '12'],
    ['https://x.com/i/web/status/1860000000000000001', null, '1860000000000000001'],
    ['https://x.com/i/status/1860000000000000001', null, '1860000000000000001'],
  ])('%s', (url, handle, id) => {
    expect(ref(url)).toEqual({ handle, id });
  });

  it.each([
    'https://x.com/lee_sample',
    'https://x.com/home',
    'https://x.com/lee_sample/status/',
    'https://x.com/lee_sample/status/12abc',
    'https://x.com/lee_sample/status/123456789012345678901', // 21 digits
    'https://x.com/lee_sample/status/1%2F..%2F..%2Fadmin',
    'https://x.com/lee-sample/status/12', // not a handle
    'https://x.com/a_handle_that_is_too_long/status/12',
    'https://x.com/lee%2Fsample/status/12',
    'https://x.com/..%2F..%2Fetc/status/12',
    'https://x.com/i/web/status/12%3Fx=1',
    'https://x.com.evil.example/lee_sample/status/12',
    'https://notx.com/lee_sample/status/12',
    'https://user:pass@x.com/lee_sample/status/12',
    'https://x.com:8443/lee_sample/status/12',
    'https://example.com/x.com/lee_sample/status/12',
  ])('refuses %s', (url) => {
    expect(ref(url)).toBeNull();
  });

  it('builds the one address every source is asked about', () => {
    expect(canonicalPostUrl({ handle: 'lee_sample', id: '12' })).toBe('https://x.com/lee_sample/status/12');
    expect(canonicalPostUrl({ handle: null, id: '12' })).toBe('https://x.com/i/status/12');
  });
});

describe('normalizeHandle', () => {
  it('takes an @ or none, and nothing that is not a handle', () => {
    expect(normalizeHandle('@lee_sample')).toBe('lee_sample');
    expect(normalizeHandle(' lee_sample ')).toBe('lee_sample');
    expect(normalizeHandle('lee sample')).toBeUndefined();
    expect(normalizeHandle('lee/../sample')).toBeUndefined();
    expect(normalizeHandle(12)).toBeUndefined();
  });
});

describe('syndicationToken', () => {
  // The values react-tweet's getToken gives for these ids (same formula: id / 1e15 * π, base 36, zeros and the dot removed).
  it('matches the formula', () => {
    expect(syndicationToken('1860000000000000001')).toBe(((Number('1860000000000000001') / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, ''));
    // An id X's endpoint accepted with this token in a local check.
    expect(syndicationToken('463440424141459456')).toBe('14fxvks611f');
    expect(syndicationToken('463440424141459456')).toMatch(/^[a-z1-9]+$/);
    expect(syndicationToken('20')).not.toContain('.');
    expect(syndicationToken('20')).not.toContain('0');
  });
});
