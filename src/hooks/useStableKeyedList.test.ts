import { describe, expect, it } from 'vitest';
import { stabilizeList } from './useStableKeyedList';

describe('stabilizeList', () => {
  it('returns the previous array reference when ordered elements are unchanged', () => {
    const a = { id: '1' };
    const b = { id: '2' };
    const first = [a, b];

    expect(stabilizeList(first, [a, b])).toBe(first);

    const reordered = [b, a];
    expect(stabilizeList(first, reordered)).toBe(reordered);

    const shortened = [b];
    expect(stabilizeList(first, shortened)).toBe(shortened);
  });

  it('supports a custom item comparator', () => {
    const first = [{ key: 'link:1' }, { key: 'link:2' }];
    const same = [{ key: 'link:1' }, { key: 'link:2' }];
    const changed = [{ key: 'link:2' }, { key: 'link:1' }];

    expect(stabilizeList(first, same, (a, b) => a.key === b.key)).toBe(first);
    expect(stabilizeList(first, changed, (a, b) => a.key === b.key)).toBe(changed);
  });
});
