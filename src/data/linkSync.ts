import { syncLinks, type LinkWithTag } from '@memex/core';
import { repository } from './repository';
import { localCache, queryClient } from './queryClient';
import { markTimeline } from './localCache';
import { CACHE_KEYS, ITEM_COUNTS_KEY } from './cacheKeys';
import { linkLoad } from './linkLoad';

/*
 * The links list's read (hooks/useLinks.ts → useRows): this device's copy
 * first (localCache.ts), then only what changed since it was made (core
 * linkSync.ts). A first visit, a copy without a watermark, a database
 * without tombstones yet (migration 20261219120000 not applied), a copy
 * older than three days, or a count that disagrees with the server's: every
 * link, pages in parallel, with its progress on the bar (data/linkLoad.ts).
 */

let forceFull = false;

/** The next read takes everything (a reset). */
export const readAllLinksNext = () => {
  forceFull = true;
};

export const syncLinksNow = async (): Promise<LinkWithTag[]> => {
  await localCache.ready();
  const owner = localCache.owner();
  const rows = queryClient.getQueryData<LinkWithTag[]>(CACHE_KEYS.links);
  const meta = localCache.linkMeta();
  const force = forceFull;
  forceFull = false;
  const reporter = linkLoad.begin(!rows);
  try {
    const result = await syncLinks(
      { rows, watermark: meta?.watermark ?? null, lastFullSyncAt: meta?.lastFullSyncAt ?? null },
      {
        links: repository.links,
        // The self-heal check costs five count queries (no rows), and keeps the hero's totals fresh too
        countLinks: async () => {
          const counts = await repository.counts.get();
          queryClient.setQueryData(ITEM_COUNTS_KEY, counts);
          return counts.links;
        },
        onProgress: (progress) => reporter.progress(progress),
        force,
      },
    );
    // Written with the rows this produced (an account switch meanwhile: not ours)
    if (localCache.owner() === owner) localCache.noteLinkSync({ watermark: result.watermark, lastFullSyncAt: result.lastFullSyncAt });
    markTimeline('hypergarden:links-synced', { mode: result.mode, reason: result.reason ?? null, rows: result.rows.length, changed: result.changed, removed: result.removed, fromCache: Boolean(rows) });
    return result.rows;
  } finally {
    reporter.end();
  }
};
