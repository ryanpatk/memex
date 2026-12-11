import type { SaveState } from '@memex/core';

/** Whether there's anything to say about a save (saving normally says nothing). */
export const isUnsaved = (state: SaveState | undefined): state is SaveState => state === 'retrying' || state === 'failed';
