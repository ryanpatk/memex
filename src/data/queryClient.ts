import { QueryClient } from "@tanstack/react-query";
import { CACHE_KEYS, PERSISTED_LIST_KEYS } from "./cacheKeys";
import { createLocalCache, LEGACY_CACHE_KEY } from "./localCache";

/** Where the cached lists used to be kept (localStorage). Removed on start (localCache.ts). */
export const QUERY_CACHE_KEY = LEGACY_CACHE_KEY;

// Create a client instance. It only reads: every write goes through the
// change log (changes.ts).
// The cache kept on this device (localCache.ts) exists for instant paint on
// load, not as a source of truth. Keep staleTime short and revalidate on
// focus so a tab (or another device) never sits on old data: restored
// queries refetch right away (the links as a delta, linkSync.ts), and
// switching back to a memex tab picks up writes made elsewhere.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000, // 30 seconds — dedupes rapid remounts only
      gcTime: 10 * 60 * 1000, // 10 minutes (formerly cacheTime)
      refetchOnWindowFocus: true,
    },
  },
});

/**
 * This browser's copy of the library lists, in IndexedDB, per account. The
 * session names the owner (SessionContext); a hard refresh starts reading the
 * last owner's copy at once.
 */
export const localCache = createLocalCache({
  queryClient,
  linksKey: CACHE_KEYS.links,
  listKeys: PERSISTED_LIST_KEYS,
  // Tests import this without a browser
  indexedDB: typeof indexedDB === "undefined" ? null : indexedDB,
});
