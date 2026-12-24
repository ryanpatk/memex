import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DARK_MODE_STORAGE_KEY, isDarkNow, setDarkMode, themeSwitchLabel, toggleDarkMode } from './theme';

/** Just enough of <html> for the theme: its attributes and classes. */
const fakeRoot = () => {
  const attrs = new Map<string, string>();
  const classes = new Set<string>();
  return {
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => void attrs.set(name, value),
    removeAttribute: (name: string) => void attrs.delete(name),
    classList: { add: (name: string) => void classes.add(name), remove: (name: string) => void classes.delete(name) },
    classes,
  };
};

describe('the theme switch', () => {
  let store: Map<string, string>;
  let frames: FrameRequestCallback[];
  let root: ReturnType<typeof fakeRoot>;

  beforeEach(() => {
    store = new Map();
    frames = [];
    root = fakeRoot();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('document', { documentElement: root });
  });
  afterEach(() => vi.unstubAllGlobals());

  const el = () => root as unknown as HTMLElement;
  const flushFrames = () => {
    while (frames.length) frames.shift()!(0);
  };

  it('wears dark on <html> and remembers it under darkMode, as index.html reads it', () => {
    setDarkMode(true, el());
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(isDarkNow(el())).toBe(true);
    expect(store.get(DARK_MODE_STORAGE_KEY)).toBe('true');
    setDarkMode(false, el());
    expect(root.getAttribute('data-theme')).toBeNull();
    expect(store.get(DARK_MODE_STORAGE_KEY)).toBe('false');
  });

  it('changes every surface at once, then lets transitions back in two frames later', () => {
    setDarkMode(true, el());
    expect(root.classes.has('is-theming')).toBe(true);
    flushFrames();
    expect(root.classes.has('is-theming')).toBe(false);
  });

  it('toggles from whatever the page wears now', () => {
    toggleDarkMode();
    expect(isDarkNow(el())).toBe(true);
    toggleDarkMode();
    expect(isDarkNow(el())).toBe(false);
  });

  it('still switches when storage refuses', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('quota');
      },
    });
    expect(() => setDarkMode(true, el())).not.toThrow();
    expect(isDarkNow(el())).toBe(true);
  });

  it('names what pressing it will do', () => {
    expect(themeSwitchLabel(false)).toBe('Switch to dark mode');
    expect(themeSwitchLabel(true)).toBe('Switch to light mode');
  });
});
