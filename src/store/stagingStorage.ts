import { EMPTY_STAGED, parseStagedState, serializeStagedState, type StagedState } from '@memex/core';

/**
 * The Staging Tray's keys and whether it's open, kept in sessionStorage: they
 * survive a reload, scrolling, searching and visiting a deck, and go when the
 * tab closes. Storage can be missing or refuse (a private window, a full
 * quota): the tray then simply lives as long as the page.
 */
export const STAGED_STORAGE_KEY = 'hg-staged-v1';

export const readStaged = (storage: Pick<Storage, 'getItem'> | undefined = safeSession()): StagedState => {
  try {
    return parseStagedState(storage?.getItem(STAGED_STORAGE_KEY));
  } catch {
    return EMPTY_STAGED;
  }
};

export const writeStaged = (state: StagedState, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeSession()) => {
  try {
    if (state.keys.length === 0) storage?.removeItem(STAGED_STORAGE_KEY);
    else storage?.setItem(STAGED_STORAGE_KEY, serializeStagedState(state));
  } catch {
    // Not kept: the tray lasts as long as the page
  }
};

function safeSession(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}
