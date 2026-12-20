import { describe, expect, it } from 'vitest';
import { link } from '../../packages/core/src/testing/fixtures';
import { dateTitle, postDate, shortDate } from './postDates';

describe('a card’s dates', () => {
  it('reads short: the day, and the year when it isn’t this one', () => {
    const thisYear = new Date(new Date().getFullYear(), 2, 3, 12).toISOString();
    expect(shortDate(thisYear)).not.toMatch(/\d{4}/);
    expect(shortDate('2019-03-03T12:00:00.000Z')).toMatch(/2019/);
  });

  it('says nothing for no date or a bad one', () => {
    expect(shortDate(null)).toBe('');
    expect(shortDate('')).toBe('');
    expect(shortDate('not a date')).toBe('');
    expect(dateTitle('Saved', undefined)).toBe('');
    expect(dateTitle('Saved', 'not a date')).toBe('');
  });

  it('gives a tooltip that says what the date is, in full', () => {
    const iso = '2024-12-03T16:05:00.000Z';
    expect(dateTitle('Saved', iso)).toMatch(/^Saved .*2024/);
    expect(dateTitle('Updated', iso)).toMatch(/^Updated /);
    expect(dateTitle('Posted', iso)).toMatch(/^Posted /);
  });

  it('knows when a post was written, for the open card only (else when it was saved)', () => {
    const written = link('p', { url: 'https://x.com/a/status/1', created_at: '2026-12-01T00:00:00.000Z', content_meta: { created_at: '2019-05-05T00:00:00.000Z' } });
    expect(postDate(written)).toBe('2019-05-05T00:00:00.000Z');
    expect(postDate(link('q', { created_at: '2026-12-01T00:00:00.000Z' }))).toBe('2026-12-01T00:00:00.000Z');
  });
});
