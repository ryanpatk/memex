import type { LibraryLayout } from '@memex/core';
import { isPhone } from './phone';

const VIEW_STORAGE_KEY = 'memex.stream-view';

export type StreamView = LibraryLayout;

export const isStreamView = (value: string | null): value is StreamView =>
  value === 'grid' || value === 'list' || value === 'table' || value === 'timeline';

/** A device with no layout chosen yet: the Timeline on a phone, the grid on anything wider. */
export const defaultView = (): StreamView => (isPhone() ? 'timeline' : 'grid');

export const readStoredView = (): StreamView => {
  try {
    const stored = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return isStreamView(stored) ? stored : defaultView();
  } catch {
    return defaultView();
  }
};

export const storeView = (next: StreamView) => {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, next);
  } catch {
    /* storage unavailable — URL still carries it */
  }
};
