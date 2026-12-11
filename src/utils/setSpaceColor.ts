import type { Profile } from '@memex/core';
import { updateSpace } from '../data/writes';
import { hasColorColumn, writeLocalSpaceColor } from './spaceColorFallback';

/**
 * Saves a space's chosen colour (decision x11 B). With the `profiles.color`
 * column it goes to the database; without it (migration not applied) it is
 * kept in this browser only, so the picker still works locally. `null` goes
 * back to the automatic colour. Returns where the colour was kept.
 */
export const setSpaceColor = (space: Profile, color: string | null): 'database' | 'browser' => {
  if (!hasColorColumn(space)) {
    writeLocalSpaceColor(space.id, color);
    return 'browser';
  }
  updateSpace(space.id, { color });
  writeLocalSpaceColor(space.id, null);
  return 'database';
};
