/**
 * Light or dark: one switch for the whole app. The `data-theme` attribute on
 * <html> is the truth (index.html sets it before the first frame from
 * localStorage `darkMode`); everything that wears the theme follows the
 * attribute, so the tokens, the fluid light (fluidCanvas.ts), the favicon and
 * theme-color (canvasColor.ts) all change on the same frame. Every control that
 * flips it (the top bar's key, Settings → Dark mode, the styleguide) reads and
 * writes it here, so they never disagree.
 */

export const DARK_MODE_STORAGE_KEY = 'darkMode';

export const isDarkNow = (root: HTMLElement = document.documentElement): boolean => root.getAttribute('data-theme') === 'dark';

/** Wears the theme and remembers it. */
export const setDarkMode = (dark: boolean, root: HTMLElement = document.documentElement): void => {
  if (isDarkNow(root) !== dark) {
    // Every surface changes at once: 200ms colour transitions, each starting
    // on its own, would read as the page falling apart
    root.classList.add('is-theming');
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('is-theming')));
    if (dark) root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
  }
  try {
    localStorage.setItem(DARK_MODE_STORAGE_KEY, JSON.stringify(dark));
  } catch {
    // Private mode or storage full: the theme still changes for this visit
  }
};

export const toggleDarkMode = (): void => setDarkMode(!isDarkNow());

/** The words a switch uses: it names what pressing it will do. */
export const themeSwitchLabel = (dark: boolean): string => (dark ? 'Switch to light mode' : 'Switch to dark mode');

/** Calls `onChange` whenever the theme changes, here or in another tab. */
export const subscribeTheme = (onChange: () => void, root: HTMLElement = document.documentElement): (() => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const onStorage = (event: StorageEvent) => {
    if (event.key === DARK_MODE_STORAGE_KEY && event.newValue !== null) setDarkMode(event.newValue === 'true', root);
  };
  window.addEventListener('storage', onStorage);
  return () => {
    observer.disconnect();
    window.removeEventListener('storage', onStorage);
  };
};
