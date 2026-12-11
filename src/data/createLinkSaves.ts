/*
 * Saving a link, off the keyboard's path. `save()` puts the link in an
 * outbox on this device (core's createOutbox) and returns at once: the card
 * is on screen in the same frame, as a pending row laid over the links list
 * (`pending()`). The writes happen behind it, oldest first and one at a
 * time, so quick saves land in order:
 *
 *   1. insert the link, under the id its card already has
 *   2. file it in its spaces
 *   3. when the page's title and picture arrive, show them and store them
 *
 * Nothing is lost on the way: the outbox lives in browser storage until the
 * insert is confirmed, a try that fails (offline) is tried again, and one
 * the server refuses waits on its card for Retry or Remove. The id is
 * chosen here, so trying twice can't make two links.
 *
 * Confirmed links go straight into the cached list; no list is fetched
 * again. A fetch that was already under way when a link was confirmed would
 * put a list without it on screen, so fetches go through `fetchLinks` /
 * `fetchMembership`, which add what the server hadn't seen yet.
 *
 * Plain TS over ports (no React, no DOM), tested in linkSaves.test.ts;
 * linkSaves.ts wires it to the app. docs/instant-save.md.
 */
import {
  createOutbox,
  getErrorMessage,
  getUrlTitle,
  hostOf,
  isTransientError,
  WEB_CLIENT,
  withAppProvenance,
  type CreateLinkData,
  type Link,
  type LinkWithTag,
  type OutboxItem,
  type OutboxSpace,
  type OutboxStorage,
  type ProfileLinkMembership,
  type UpdateLinkData,
} from '@memex/core';

/** What the scraper knows about a page. */
export interface PageDetails {
  title?: string;
  description?: string;
  image?: string | null;
  logo?: string | null;
}

/** A link with its title and picture still to be stored. */
export interface PendingFill {
  id: string;
  url: string;
  owner: string | null;
}

export interface LinkSavePorts {
  createLink: (data: CreateLinkData) => Promise<Link>;
  updateLink: (id: string, updates: UpdateLinkData) => Promise<unknown>;
  addToSpace: (spaceId: string, linkIds: string[]) => Promise<void>;
  /** The page's details; `{}` when they can't be had. Must not throw. */
  scrape: (url: string) => Promise<PageDetails>;
  /** The cached links list (undefined: not loaded yet). */
  readLinks: () => LinkWithTag[] | undefined;
  /** Change the cached links list; does nothing while there isn't one. */
  writeLinks: (change: (rows: LinkWithTag[]) => LinkWithTag[]) => void;
  writeMembership: (change: (rows: ProfileLinkMembership[]) => ProfileLinkMembership[]) => void;
  /** Where unsent saves are kept between visits. */
  storage?: OutboxStorage;
  /** Where links still missing their title and picture are kept. */
  fillStorage?: { read: () => PendingFill[]; add: (fill: PendingFill) => void; remove: (id: string) => void };
  newId: () => string;
  now?: () => number;
  /** Run the sending after the frame that shows the card (default: a timeout). */
  defer?: (run: () => void) => void;
  /** The link saved but couldn't be filed in these spaces (they're gone). */
  onNotFiled?: (spaces: OutboxSpace[]) => void;
  /** The server refused the link: its card now offers Retry. */
  onRefused?: (url: string) => void;
}

/** A save not on the server yet: its row for the links list, and the spaces it's going to. */
export interface PendingLink {
  row: LinkWithTag;
  spaceIds: string[];
}

interface RecentLink {
  row: LinkWithTag;
  /** When it was confirmed, on this module's own clock (`tick`). */
  confirmedAt: number;
  filed: { spaceId: string; at: number }[];
  /** When its details were stored; null while they're still to come. */
  filledAt: number | null;
}

/** A request that never answers must not hold up the saves behind it. */
const SEND_TIMEOUT_MS = 30_000;
const MIN_RETRY_MS = 1_000;

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('Timed out'), { name: 'TimeoutError' })), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

const placeholderFavicon = (url: string) => {
  const host = hostOf(url);
  return host ? `https://www.google.com/s2/favicons?domain=${host}&sz=32` : undefined;
};

const detailsOf = (page: PageDetails): UpdateLinkData => ({
  ...(page.title ? { title: page.title } : {}),
  ...(page.description ? { description: page.description } : {}),
  ...(page.logo ? { favicon_url: page.logo } : {}),
  ...(page.image ? { preview_image_url: page.image } : {}),
});

/** The links list with what's still being saved on top. The same array back when there's nothing to add. */
export const withPendingLinks = (rows: LinkWithTag[], pending: readonly PendingLink[]): LinkWithTag[] => {
  if (pending.length === 0) return rows;
  const pendingIds = new Set(pending.map(({ row }) => row.id));
  const saved = new Set(rows.filter((row) => pendingIds.has(row.id)).map((row) => row.id));
  const fresh = pending.filter(({ row }) => !saved.has(row.id)).map(({ row }) => row);
  return fresh.length === 0 ? rows : [...fresh.reverse(), ...rows];
};

/** Which spaces hold which links, counting what's still being filed. */
export const withPendingMembership = (
  rows: ProfileLinkMembership[],
  pending: readonly PendingLink[],
): ProfileLinkMembership[] => {
  if (pending.length === 0) return rows;
  const pendingIds = new Set(pending.map(({ row }) => row.id));
  const have = new Set(rows.filter((r) => pendingIds.has(r.link_id)).map((r) => `${r.profile_id} ${r.link_id}`));
  const extra = pending.flatMap(({ row, spaceIds }) =>
    spaceIds.filter((id) => !have.has(`${id} ${row.id}`)).map((id) => ({ profile_id: id, link_id: row.id })),
  );
  return extra.length === 0 ? rows : [...rows, ...extra];
};

export const createLinkSaves = (ports: LinkSavePorts) => {
  const { now = Date.now, defer = (run) => void setTimeout(run, 0) } = ports;

  let owner: string | null = null;
  /** This module's clock: counts confirmations and fetches, so their order is certain. */
  let tick = 0;
  let lastQueuedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const recent = new Map<string, RecentLink>();
  /** Page details asked for, by link id. */
  const scraping = new Map<string, Promise<UpdateLinkData>>();
  /** Page details that have arrived, by link id. */
  const details = new Map<string, UpdateLinkData>();

  /* ---------- The cached list ---------- */

  const patchCached = (id: string, changes: Partial<LinkWithTag>) => {
    const entry = recent.get(id);
    if (entry) entry.row = { ...entry.row, ...changes };
    ports.writeLinks((rows) => (rows.some((row) => row.id === id) ? rows.map((row) => (row.id === id ? { ...row, ...changes } : row)) : rows));
  };

  /* ---------- Page details (title, description, favicon, picture) ---------- */

  const scrapeFor = (id: string, url: string): Promise<UpdateLinkData> => {
    let work = scraping.get(id);
    if (!work) {
      work = ports
        .scrape(url)
        .catch(() => ({}))
        .then((page) => {
          const found = detailsOf(page);
          if (Object.keys(found).length === 0) {
            scraping.delete(id); // nothing (offline, or the page said no): worth asking again later
            return found;
          }
          // Renamed while we were waiting: your title stays
          const current = ports.readLinks()?.find((row) => row.id === id) ?? recent.get(id)?.row;
          if (current?.title && current.title !== getUrlTitle(url)) delete found.title;
          details.set(id, found);
          // Show them now, whether the link is confirmed yet or not
          patchCached(id, found as Partial<LinkWithTag>);
          refresh();
          return found;
        });
      scraping.set(id, work);
    }
    return work;
  };

  // One at a time, in the order the links were saved: each write moves its
  // link to the top of “Updated”, so out of order they'd shuffle the cards
  let fills: Promise<void> = Promise.resolve();
  const fill = (id: string, url: string) => {
    fills = fills.then(async () => {
      let keep = false;
      try {
        const found = await scrapeFor(id, url);
        // Nothing found: still written (the same URL), so it keeps its place among the others
        await withTimeout(ports.updateLink(id, Object.keys(found).length ? found : { url }), SEND_TIMEOUT_MS);
      } catch (error) {
        keep = isTransientError(error); // the next visit tries again
        if (!keep) console.error('Couldn’t store a link’s title and picture:', error);
      }
      if (!keep) ports.fillStorage?.remove(id);
      const entry = recent.get(id);
      tick += 1;
      if (entry) entry.filledAt = tick;
      scraping.delete(id);
      details.delete(id);
    });
  };

  /* ---------- Sending ---------- */

  const send = async (item: OutboxItem): Promise<void> => {
    if (item.draft.kind !== 'link') return;
    const { url, spaces } = item.draft;
    if (!recent.has(item.id)) {
      const known = details.get(item.id);
      const order = (ports.readLinks() ?? []).reduce<number | null>(
        (min, row) => (row.order_index != null && (min === null || row.order_index < min) ? row.order_index : min),
        null,
      );
      const saved = await ports.createLink({
        ...withAppProvenance({ url }, WEB_CLIENT),
        id: item.id,
        created_at: item.queuedAt,
        ...(order === null ? {} : { order_index: Math.min(order, 1) - 1 }),
        title: getUrlTitle(url),
        favicon_url: placeholderFavicon(url),
        ...known,
      });
      tick += 1;
      const row: LinkWithTag = { ...saved, ...details.get(item.id), created_at: item.queuedAt, updated_at: item.queuedAt };
      recent.set(item.id, { row, confirmedAt: tick, filed: [], filledAt: null });
      ports.writeLinks((rows) => (rows.some((r) => r.id === row.id) ? rows : [row, ...rows]));
      if (known) {
        // They were in before the link was: nothing left to store
        recent.get(item.id)!.filledAt = tick;
        scraping.delete(item.id);
        details.delete(item.id);
      } else {
        ports.fillStorage?.add({ id: item.id, url, owner: item.owner });
        fill(item.id, url);
      }
    }
    const refused: OutboxSpace[] = [];
    for (const space of spaces) {
      const entry = recent.get(item.id);
      if (entry?.filed.some((f) => f.spaceId === space.id)) continue;
      try {
        await ports.addToSpace(space.id, [item.id]);
      } catch (error) {
        if (isTransientError(error)) throw error;
        console.error('Couldn’t file a new link:', error);
        refused.push(space);
        continue;
      }
      tick += 1;
      entry?.filed.push({ spaceId: space.id, at: tick });
      ports.writeMembership((rows) =>
        rows.some((r) => r.profile_id === space.id && r.link_id === item.id) ? rows : [...rows, { profile_id: space.id, link_id: item.id }],
      );
    }
    if (refused.length) ports.onNotFiled?.(refused);
  };

  const outbox = createOutbox<void>({
    storage: ports.storage,
    now,
    onStorageError: (error) => console.error('Couldn’t keep a save on this device:', error),
    send: async (item) => {
      try {
        await withTimeout(send(item), SEND_TIMEOUT_MS);
      } catch (error) {
        if (!isTransientError(error) && item.draft.kind === 'link') {
          console.error('A link didn’t save:', getErrorMessage(error));
          ports.onRefused?.(item.draft.url);
        }
        throw error;
      }
    },
  });

  const mine = (item: OutboxItem) => owner !== null && (item.owner === null || item.owner === owner);

  const run = () => {
    if (owner === null) return;
    clearTimeout(timer);
    // Always from the oldest (`force`): a newer save mustn't overtake one that's backing off
    void outbox.flush({ owner, force: true }).then(() => {
      clearTimeout(timer);
      const next = outbox.items().find((item) => item.status === 'waiting' && mine(item));
      if (next) timer = setTimeout(run, Math.max(MIN_RETRY_MS, next.nextAttemptAt - now()));
    });
  };

  /* ---------- What's pending, for the screen ---------- */

  let snapshot: readonly PendingLink[] = [];
  const made = new Map<string, { pending: PendingLink; from: string }>();
  const listeners = new Set<() => void>();

  const refresh = () => {
    const next: PendingLink[] = [];
    const ids = new Set<string>();
    /** One that's waiting to be tried again holds up those after it. */
    let stalled = false;
    for (const item of outbox.items()) {
      if (item.draft.kind !== 'link' || !mine(item)) continue;
      ids.add(item.id);
      if (item.status !== 'failed' && item.attempts > 0) stalled = true;
      const state = item.status === 'failed' ? 'failed' : stalled ? 'retrying' : 'saving';
      const found = details.get(item.id);
      const from = `${state} ${found ? JSON.stringify(found) : ''}`;
      const known = made.get(item.id);
      if (known?.from === from) {
        next.push(known.pending);
        continue;
      }
      const { url, spaces } = item.draft;
      const pending: PendingLink = {
        spaceIds: spaces.map((space) => space.id),
        row: {
          id: item.id,
          user_id: item.owner ?? '',
          project_id: '',
          url,
          title: getUrlTitle(url),
          favicon_url: placeholderFavicon(url),
          ...(found as Partial<LinkWithTag> | undefined),
          captured_by: 'app',
          captured_client: WEB_CLIENT,
          created_at: item.queuedAt,
          updated_at: item.queuedAt,
          order_index: 0,
          is_super_favorite: false,
          save_state: state,
        },
      };
      made.set(item.id, { pending, from });
      next.push(pending);
    }
    for (const id of made.keys()) if (!ids.has(id)) made.delete(id);
    if (next.length === snapshot.length && next.every((p, i) => p === snapshot[i])) return;
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  outbox.subscribe(refresh);

  /* ---------- Fetches ---------- */

  const mergeLinks = (rows: LinkWithTag[], startedAt: number): LinkWithTag[] => {
    if (recent.size === 0) return rows;
    const entries = [...recent.entries()];
    const filling = entries.some(([, entry]) => entry.filledAt === null || entry.filledAt > startedAt);
    const at = new Map(rows.map((row, i) => [row.id, i]));
    const out = rows.slice();
    const missing: LinkWithTag[] = [];
    for (const [id, entry] of entries) {
      const index = at.get(id);
      if (index === undefined) {
        if (entry.confirmedAt > startedAt) missing.unshift(entry.row);
      } else if (filling) {
        // Until every title is stored, the server's “updated” times are
        // mid-shuffle and its titles may be older than what's on screen
        const { title, description, favicon_url, preview_image_url, updated_at } = entry.row;
        out[index] = { ...out[index], title, description, favicon_url, preview_image_url, updated_at };
      } else {
        recent.delete(id);
      }
    }
    return missing.length ? [...missing, ...out] : out;
  };

  return {
    /** Puts the saves left from last time back on the list. Call once. */
    load: () => outbox.load(),

    /**
     * Save a link. Returns at once; the card is already in `pending()`.
     * Saving a URL that's still on its way again is one save, not two.
     */
    save(url: string, spaces: OutboxSpace[]): { id: string } {
      const same = outbox.items().find((item) => item.draft.kind === 'link' && item.draft.url === url && mine(item));
      if (same) return { id: same.id };
      const id = ports.newId();
      // Never two saves in one millisecond: their times are their order
      lastQueuedAt = Math.max(now(), lastQueuedAt + 1);
      outbox.enqueue({ kind: 'link', url, spaces }, { id, owner, queuedAt: new Date(lastQueuedAt).toISOString() });
      defer(() => {
        void scrapeFor(id, url);
        run();
      });
      return { id };
    },

    /** The signed-in user. Only their saves are shown and sent. */
    setOwner(next: string | null) {
      if (next === owner) return;
      owner = next;
      refresh();
      if (owner === null) return clearTimeout(timer);
      void outbox.load().then(() => {
        run();
        (ports.fillStorage?.read() ?? [])
          .filter((left) => left.owner === owner && !recent.has(left.id))
          .forEach((left) => fill(left.id, left.url));
      });
    },

    /** Try everything that's waiting now (the connection came back). */
    retryAll: run,

    /** Try one save again, a refused one too. */
    retry(id: string) {
      void outbox.retry(id, { owner }).then(run);
    },

    /** Give up on a save. True if it was still pending (nothing on the server to delete). */
    discard(id: string): boolean {
      const item = outbox.discard(id);
      return item !== null && !recent.has(id);
    },

    isPending: (id: string) => snapshot.some(({ row }) => row.id === id),
    pending: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** The links list from the server, plus anything confirmed while it was on its way. */
    async fetchLinks(getAll: () => Promise<LinkWithTag[]>): Promise<LinkWithTag[]> {
      const startedAt = tick;
      return mergeLinks(await getAll(), startedAt);
    },

    async fetchMembership(listMembership: () => Promise<ProfileLinkMembership[]>): Promise<ProfileLinkMembership[]> {
      const startedAt = tick;
      const rows = await listMembership();
      const have = new Set(rows.map((row) => `${row.profile_id} ${row.link_id}`));
      const missing = [...recent.entries()].flatMap(([id, entry]) =>
        entry.filed.filter((f) => f.at > startedAt && !have.has(`${f.spaceId} ${id}`)).map((f) => ({ profile_id: f.spaceId, link_id: id })),
      );
      return missing.length ? [...rows, ...missing] : rows;
    },

    /** You edited or deleted a link: what was remembered about its save no longer counts. */
    forget(id: string) {
      recent.delete(id);
    },

    /** Everything sent and stored so far (tests). */
    settled: () => fills,
  };
};

export type LinkSaves = ReturnType<typeof createLinkSaves>;
