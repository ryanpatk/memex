import type { LinkWithTag } from '@memex/core';
import { urlScraperApi } from '../hooks/useUrlScraper';
import { changes, rowsNow } from './changes';
import { keep, keysWith, parse } from './changeStorage';
import { createLinkSaves, type PendingFill } from './createLinkSaves';
import { onLinkSaved } from './linkSavedHook';

/* The app's link saves (createLinkSaves.ts), wired to its change log and this browser's storage. */

const FILL_PREFIX = 'memex.link-fill:';

const saves = createLinkSaves({
  changes,
  scrape: urlScraperApi.tryScrape,
  links: () => rowsNow<LinkWithTag>('links'),
  fills: {
    read: () => keysWith(FILL_PREFIX).flatMap((key) => parse<PendingFill>(localStorage.getItem(key)) ?? []),
    add: (fill) => keep(FILL_PREFIX + fill.id, JSON.stringify(fill)),
    remove: (id) => localStorage.removeItem(FILL_PREFIX + id),
  },
  newId: () => crypto.randomUUID(),
});

onLinkSaved.run = saves.onSaved;

/** Save a link: on screen at once, sent behind it. */
export const saveLink = saves.save;

export const fetchLinks = saves.fetch;

/** Whose changes are shown and sent (SessionContext). */
export const setChangesOwner = (userId: string | null) => {
  changes.setOwner(userId);
  // Once what's left from last time is back in the log
  void changes.load().then(() => saves.setOwner(userId));
};
