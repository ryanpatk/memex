import { describe, expect, it } from 'vitest';
import { createLinkLoadStore } from './linkLoad';

describe('the links’ read, for the bar', () => {
  it('is idle until a read starts, loading on a cold start, syncing behind cached cards', () => {
    const store = createLinkLoadStore(() => 100);
    expect(store.get().phase).toBe('idle');
    const cold = store.begin(true);
    expect(store.get()).toMatchObject({ phase: 'loading', loaded: 0, total: null, startedAt: 100 });
    cold.end();
    store.begin(false);
    expect(store.get().phase).toBe('syncing');
  });

  it('counts up and never goes backwards when pages land out of order', () => {
    const store = createLinkLoadStore();
    const read = store.begin(true);
    read.progress({ loaded: 1000, total: 23_694, mode: 'full' });
    read.progress({ loaded: 6000, total: 23_694, mode: 'full' });
    read.progress({ loaded: 5000, total: 23_694, mode: 'full' });
    expect(store.get()).toMatchObject({ loaded: 6000, total: 23_694, mode: 'full' });
    // A delta that fell back to a full read starts again from its first page
    const sync = store.begin(false);
    sync.progress({ loaded: 3, total: 3, mode: 'delta' });
    sync.progress({ loaded: 1000, total: 23_700, mode: 'full' });
    expect(store.get()).toMatchObject({ loaded: 1000, mode: 'full' });
  });

  it('follows the newest read: an older one finishing doesn’t end it', () => {
    const store = createLinkLoadStore();
    const first = store.begin(true);
    const second = store.begin(false);
    first.progress({ loaded: 999, total: 1000, mode: 'full' });
    expect(store.get().loaded).toBe(0);
    first.end();
    expect(store.get().phase).toBe('syncing');
    second.end();
    expect(store.get().phase).toBe('idle');
  });

  it('tells listeners, and stops when they unsubscribe', () => {
    const store = createLinkLoadStore();
    let heard = 0;
    const stop = store.subscribe(() => {
      heard += 1;
    });
    const read = store.begin(true);
    read.progress({ loaded: 1, total: 2, mode: 'full' });
    stop();
    read.end();
    expect(heard).toBe(2);
  });
});
