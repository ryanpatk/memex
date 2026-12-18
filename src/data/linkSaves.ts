import type { LinkWithTag } from '@memex/core';
import { urlScraperApi } from '../hooks/useUrlScraper';
import { changes, rowsNow } from './changes';
import { keep, keysWith, parse } from './changeStorage';
import { createLinkSaves, type PendingFill } from './createLinkSaves';
import { onLinkSaved } from './linkSavedHook';

/* The app's link saves (createLinkSaves.ts), wired to its change log and this browser's storage. */

const FILL_PREFIX = 'memex.link-fill:';

// Fixture mode has no scraper: a stand-in answers (src/dev/demoScraper.ts). Same test as data/repository.ts
const FIXTURES = import.meta.env.DEV || import.meta.env.MODE === 'bench' ? import.meta.env.VITE_MEMEX_FIXTURES : undefined;

const saves = createLinkSaves({
  changes,
  scrape: FIXTURES ? (url) => import('../dev/demoScraper').then((dev) => dev.demoScrape(url)) : urlScraperApi.tryScrape,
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

/** True while this visit is still reading that link's page. */
export const isLinkFill = (id: string) => saves.filling(id);

export const fetchLinks = saves.fetch;

/** Whose changes are shown and sent (SessionContext). */
export const setChangesOwner = (userId: string | null) => {
  changes.setOwner(userId);
  // Once what's left from last time is back in the log
  void changes.load().then(() => saves.setOwner(userId));
};
