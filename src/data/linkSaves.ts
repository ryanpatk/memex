import type { LinkWithTag, OutboxStorage, ProfileLinkMembership } from '@memex/core';
import { repository } from './repository';
import { QUERY_CACHE_KEY, queryClient } from './queryClient';
import { createLinkSaves, type PendingFill } from './createLinkSaves';
import { urlScraperApi } from '../hooks/useUrlScraper';
import { notices } from '../utils/notices';

/*
 * The app's link saves (createLinkSaves.ts) wired to the repository, the
 * React Query cache and this browser's storage. Saves not yet sent are kept
 * one storage entry each, so two open tabs never overwrite each other's.
 */

const SAVE_PREFIX = 'memex.link-save:';
const FILL_PREFIX = 'memex.link-fill:';

const keysWith = (prefix: string) => {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
};

/** A save matters more than the cached lists: if storage is full, those go. */
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    localStorage.removeItem(QUERY_CACHE_KEY);
    localStorage.setItem(key, value);
  }
};

const parse = <T>(value: string | null): T | null => {
  try {
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
};

const ours = new Set<string>();

const saveStorage: OutboxStorage = {
  async read() {
    const items = keysWith(SAVE_PREFIX).flatMap((key) => {
      ours.add(key);
      return parse(localStorage.getItem(key)) ?? [];
    });
    return JSON.stringify({ version: 1, items });
  },
  async write(value) {
    const { items } = JSON.parse(value) as { items: { id: string }[] };
    const now = new Set(items.map((item) => SAVE_PREFIX + item.id));
    items.forEach((item) => keep(SAVE_PREFIX + item.id, JSON.stringify(item)));
    ours.forEach((key) => {
      if (now.has(key)) return;
      localStorage.removeItem(key);
      ours.delete(key);
    });
    now.forEach((key) => ours.add(key));
  },
};

const LINKS = ['links', 'list'];
const MEMBERSHIP = ['profile-links', 'list', 'membership'];

export const linkSaves = createLinkSaves({
  createLink: repository.links.create,
  updateLink: repository.links.update,
  addToSpace: repository.spaceLinks.addLinks,
  scrape: urlScraperApi.tryScrape,
  readLinks: () => queryClient.getQueryData<LinkWithTag[]>(LINKS),
  writeLinks: (change) => queryClient.setQueryData<LinkWithTag[]>(LINKS, (rows) => (rows ? change(rows) : rows)),
  writeMembership: (change) =>
    queryClient.setQueryData<ProfileLinkMembership[]>(MEMBERSHIP, (rows) => (rows ? change(rows) : rows)),
  storage: saveStorage,
  fillStorage: {
    read: () => keysWith(FILL_PREFIX).flatMap((key) => parse<PendingFill>(localStorage.getItem(key)) ?? []),
    add: (fill) => {
      try {
        keep(FILL_PREFIX + fill.id, JSON.stringify(fill));
      } catch {
        /* storage unavailable: it's still filled in, unless this tab closes first */
      }
    },
    remove: (id) => localStorage.removeItem(FILL_PREFIX + id),
  },
  newId: () => crypto.randomUUID(),
  onNotFiled: (spaces) => notices.publish(`Saved, but couldn’t file it in ${spaces.map((space) => space.name).join(', ')}.`),
  onRefused: () => notices.publish('A link didn’t save. It’s still here: press Retry on its card.'),
});

if (typeof window !== 'undefined') window.addEventListener('online', () => linkSaves.retryAll());
