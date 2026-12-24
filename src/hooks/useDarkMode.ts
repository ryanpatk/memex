import { useSyncExternalStore } from 'react';
import { isDarkNow, subscribeTheme, toggleDarkMode } from '../utils/theme';

/**
 * The app's light or dark mode, shared: the top bar's key and Settings →
 * Dark mode read the same `data-theme` attribute, so flipping one moves the
 * other (utils/theme.ts).
 */
export const useDarkMode = () => {
  const isDark = useSyncExternalStore(subscribeTheme, () => isDarkNow(), () => false);
  return { isDark, toggleDarkMode };
};
