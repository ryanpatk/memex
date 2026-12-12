import { describe, expect, it, vi } from 'vitest';
import { launchNext, launchStore, openAll, openEvery, openOne, openOrder } from './openAll';

/* Open all (docs/open-tabs.md): one handler, every link, blocked ones known. */

const fakeOpen = (allow: number) => {
  const calls: string[] = [];
  const open = (url: string) => {
    calls.push(url);
    return calls.length <= allow ? ({ opener: {} } as unknown as Window) : null;
  };
  return { calls, open };
};
const links = ['https://a.test/', 'https://b.test/', 'javascript:alert(1)', 'https://c.test/'].map((url) => ({ url }));

describe('open all', () => {
  it('calls every http(s) link once, in order, and cuts each opener', () => {
    const opened: { opener: unknown }[] = [];
    const result = openEvery(links, (url) => {
      const w = { opener: {} as unknown, url };
      opened.push(w);
      return w as unknown as Window;
    }, 'forward');
    expect(opened.map((w) => (w as unknown as { url: string }).url)).toEqual(['https://a.test/', 'https://b.test/', 'https://c.test/']);
    expect(opened.every((w) => w.opener === null)).toBe(true);
    expect(result.blocked).toEqual([]);
  });

  it('Safari opens last to first, so its tabs end up in order; blocked ones keep the deck’s order', () => {
    const { calls, open } = fakeOpen(1);
    const result = openEvery(links, open, 'reverse');
    expect(calls).toEqual(['https://c.test/', 'https://b.test/', 'https://a.test/']);
    expect(result.opened.map((l) => l.url)).toEqual(['https://c.test/']);
    expect(result.blocked.map((l) => l.url)).toEqual(['https://a.test/', 'https://b.test/']);
  });

  it('opens first to last (measured in Chrome; docs/open-tabs.md)', () => {
    expect(openOrder()).toBe('forward');
  });

  it('on a computer, a blocked batch closes the one tab that got through and lists them all, in order', () => {
    const closed: number[] = [];
    let n = 0;
    const open = () => {
      n += 1;
      const me = n;
      return n === 1 ? ({ opener: {}, close: () => closed.push(me) } as unknown as Window) : null;
    };
    openAll(links, { name: 'D', say: () => {}, open, behind: true });
    const state = launchStore.get();
    expect(closed).toEqual([1]);
    expect(state.phase === 'launch' && state.remaining.map((l) => l.url)).toEqual(['https://a.test/', 'https://b.test/', 'https://c.test/']);
    expect(state.phase === 'launch' && state.opened).toBe(0);
    launchStore.close();
  });

  it('never opens anything but http(s)', () => {
    const open = vi.fn(() => ({ opener: {} }) as unknown as Window);
    for (const url of ['javascript:alert(1)', 'data:text/html,x', ' JaVaScRiPt:x', 'file:///etc/passwd', 'vbscript:x']) expect(openOne(url, open)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('all open: says so; some blocked: the launch sheet, which walks the rest', () => {
    const say = vi.fn();
    openAll(links, { name: 'D', say, open: fakeOpen(9).open });
    expect(say).toHaveBeenCalledWith('Opened 3 tabs.');
    expect(launchStore.get().phase).toBe('idle');

    openAll(links, { name: 'D', say, open: fakeOpen(1).open });
    const state = launchStore.get();
    expect(state.phase === 'launch' && state.opened).toBe(1);
    if (state.phase !== 'launch') return;
    const { open } = fakeOpen(9);
    expect(launchNext(state.remaining[0], { open })).toBe(true);
    const after = launchStore.get();
    expect(after.phase === 'launch' && after.remaining.length).toBe(1);
    launchStore.close();
  });

  it('more than 20 asks first', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ url: `https://x.test/${i}` }));
    const { calls, open } = fakeOpen(99);
    openAll(many, { name: 'Big', say: () => {}, open });
    expect(calls).toEqual([]);
    expect(launchStore.get().phase).toBe('confirm');
    openAll(many, { name: 'Big', say: () => {}, open, confirmed: true });
    expect(calls).toHaveLength(21);
    launchStore.close();
  });
});
