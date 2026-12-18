/*
 * Saving a link (docs/instant-save.md). The link and where it's filed are
 * changes like any other: in the log, on screen, sent behind it. What's
 * particular to links is here: the page is read for its title, favicon and
 * picture, which show the moment they arrive, wherever the save has got to,
 * and are stored in the order the links were saved (storing them moves a
 * link to the top of “Updated”, so out of order they'd shuffle the cards).
 *
 * Plain TS over ports (no React, no DOM), tested in linkSaves.test.ts;
 * linkSaves.ts wires it to the app.
 */
import {
  contentFromScrape,
  filingKey,
  getUrlTitle,
  hostOf,
  isAvatarUrl,
  normalizeUrlKey,
  WEB_CLIENT,
  withAppProvenance,
  type ChangeLog,
  type LinkWithTag,
  type ScrapedContent,
  type UpdateLinkData,
} from '@memex/core';

/**
 * What the scraper knows about a page: its title and picture, and what it
 * says (a post's words, a page's first readable text; docs/link-content.md).
 */
export type PageDetails = Omit<ScrapedContent, 'image'> & { image?: string | null };

/** A link with its title and picture still to be stored. */
export interface PendingFill {
  id: string;
  url: string;
  owner: string | null;
}

export interface LinkSavePorts {
  changes: Pick<ChangeLog, 'create' | 'update' | 'release' | 'stamp' | 'isNew' | 'view' | 'stateOf'>;
  /** The page's details; `{}` when they can't be had. Must not throw. */
  scrape: (url: string) => Promise<PageDetails>;
  /** The links as the screen shows them (undefined: not loaded yet). */
  links: () => LinkWithTag[] | undefined;
  /** Where links still missing their title and picture are kept between visits. */
  fills?: { read: () => PendingFill[]; add: (fill: PendingFill) => void; remove: (id: string) => void };
  newId: () => string;
  /** Read pages after the frame that shows the card (default: a timeout). */
  defer?: (run: () => void) => void;
}

const placeholderFavicon = (url: string) => {
  const host = hostOf(url);
  return host ? `https://www.google.com/s2/favicons?domain=${host}&sz=32` : undefined;
};

const detailsOf = (page: PageDetails): UpdateLinkData => ({
  ...(page.title ? { title: page.title } : {}),
  // A post's words are its excerpt; the description stays free for yours
  ...(page.description && !(page.kind === 'x-post' && page.excerpt) ? { description: page.description } : {}),
  ...(page.logo ? { favicon_url: page.logo } : {}),
  // An author's avatar is never a card's picture
  ...(page.image && !isAvatarUrl(page.image) ? { preview_image_url: page.image } : {}),
});

/** What the page says, as the link stores it: the excerpt, who wrote it, and how the read went. */
const contentOf = (page: PageDetails | null, row: LinkWithTag | undefined): UpdateLinkData =>
  contentFromScrape(page as ScrapedContent | null, { now: new Date().toISOString(), fetchedBy: 'app', previous: row });

const sameValue = (a: unknown, b: unknown) => {
  if (a === b) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
};

/**
 * Preview fields the row still doesn't show. A create that was confirmed
 * from the placeholder (the page answered while that request was in flight,
 * or the saved row came back without the picture) leaves these empty; the
 * fill writes them. A field the row already has is left out, so a title you
 * typed and a preview already stored are not sent again.
 */
export const previewGap = (row: LinkWithTag, patch: UpdateLinkData): UpdateLinkData => {
  const gap: UpdateLinkData = {};
  (Object.keys(patch) as (keyof UpdateLinkData)[]).forEach((key) => {
    const next = patch[key];
    if (next == null || next === '') return;
    if (sameValue(row[key as keyof LinkWithTag], next)) return;
    (gap as Record<string, unknown>)[key] = next;
  });
  return gap;
};

export const createLinkSaves = ({ changes, scrape, links, fills, newId, defer = (run) => void setTimeout(run, 0) }: LinkSavePorts) => {
  let owner: string | null = null;
  /** Links saved since the page opened → when, while their details may still be on the way. */
  const savedAt = new Map<string, string>();
  /** Links whose details aren't stored yet → their URL. */
  const toFill = new Map<string, string>();
  const reading = new Map<string, Promise<void>>();
  /** Links whose page has answered. */
  const answered = new Set<string>();
  /** What the page said, so a confirmed row that came back without it can be filled. */
  const scraped = new Map<string, UpdateLinkData>();

  /** Read the page and show what it says. */
  const read = (id: string, url: string): Promise<void> => {
    let work = reading.get(id);
    if (!work) {
      work = scrape(url)
        .catch((): PageDetails => ({}))
        .then((page) => {
          const found = detailsOf(page);
          const row = links()?.find((link) => link.id === id);
          // Renamed while we were waiting: your title stays. Deleted: nothing to say
          if (row?.title && row.title !== getUrlTitle(url)) delete found.title;
          // Words you wrote meanwhile stay too
          if (row?.description?.trim()) delete found.description;
          if (Object.keys(found).length === 0 && !page.excerpt && !page.kind && !page.url) {
            reading.delete(id); // nothing (offline, or the page said no): worth asking again later
            return;
          }
          answered.add(id);
          const patch = { ...found, ...contentOf(page, row) };
          scraped.set(id, patch);
          // One quiet change: the details and what the page says, no “updated” bump, no list read again.
          // Held until the link itself is on the server, and shown all the same.
          if (!links() || row) changes.update('links', id, patch, { quiet: true, hold: true });
        });
      reading.set(id, work);
    }
    return work;
  };

  let order: Promise<void> = Promise.resolve();
  const fill = (id: string, url: string) => {
    order = order.then(async () => {
      await read(id, url);
      const waiting = changes.view('links').some((change) => change.key === id && change.kind === 'update');
      if (waiting) changes.release('links', id);
      // Nothing still held (the page said it before the link was sent, and
      // that create may have been stored without it): write whatever the row
      // doesn't show yet. The URL goes too, so the link keeps its place.
      else {
        const row = links()?.find((link) => link.id === id);
        const patch = scraped.get(id);
        const gap = row && patch ? previewGap(row, patch) : null;
        if (row && gap && Object.keys(gap).length) changes.update('links', id, { url, ...gap }, { quiet: true });
        // Asked twice and no answer: marked failed (it stays so until a later retry; docs/link-content.md)
        else if (row) changes.update('links', id, { url, ...(answered.has(id) ? {} : contentOf(null, row)) }, { quiet: true });
      }
      answered.delete(id);
      reading.delete(id);
      scraped.delete(id);
      toFill.delete(id);
      fills?.remove(id);
    });
  };

  return {
    /**
     * Save a link. It's on screen when this returns. Saving a URL that's
     * still on its way again is one save, not two.
     */
    save(url: string, spaces: readonly { id: string }[]): { id: string } {
      const key = normalizeUrlKey(url) ?? url;
      const same = changes.view('links').find((change) => change.kind === 'create' && (normalizeUrlKey(String(change.fields.url)) ?? change.fields.url) === key);
      if (same) return { id: same.key };
      const id = newId();
      const at = changes.stamp();
      const top = (links() ?? []).reduce((min, link) => Math.min(min, link.order_index ?? min), 1) - 1;
      const row: LinkWithTag = {
        ...withAppProvenance({ url }, WEB_CLIENT),
        id,
        user_id: '',
        project_id: '',
        title: getUrlTitle(url),
        favicon_url: placeholderFavicon(url),
        lists: [],
        // Its words are on their way (the page is read after the card shows)
        content_status: 'pending',
        is_super_favorite: false,
        order_index: top,
        created_at: at,
        updated_at: at,
      };
      changes.create('links', id, { ...row }, { at });
      spaces.forEach((space) => changes.create('spaceLinks', filingKey(space.id, id), { profile_id: space.id, link_id: id }));
      savedAt.set(id, at);
      toFill.set(id, url);
      defer(() => {
        fills?.add({ id, url, owner });
        void read(id, url);
      });
      return { id };
    },

    /** A link made it to the server: its details can be stored. */
    onSaved(id: string) {
      const url = toFill.get(id);
      if (url !== undefined) fill(id, url);
    },

    /** The signed-in user: finish what their last visit left. */
    setOwner(next: string | null) {
      if (next === owner) return;
      owner = next;
      if (owner === null) return;
      (fills?.read() ?? [])
        .filter((left) => left.owner === owner && !toFill.has(left.id))
        .forEach(({ id, url }) => {
          toFill.set(id, url);
          if (!changes.isNew('links', id)) fill(id, url); // else when it's saved
        });
    },

    /**
     * The links list from the server. Until every title is stored, its
     * “updated” times are mid-shuffle: links just saved keep theirs.
     */
    async fetch(getAll: () => Promise<LinkWithTag[]>): Promise<LinkWithTag[]> {
      const settled = () => [...savedAt.keys()].every((id) => !toFill.has(id) && !changes.stateOf('links', id));
      const before = settled();
      const rows = await getAll();
      if (before && settled()) {
        savedAt.clear();
        return rows;
      }
      return rows.map((row) => (savedAt.has(row.id) ? { ...row, updated_at: savedAt.get(row.id)! } : row));
    },

    /** Resolves when every page read so far is dealt with (tests). */
    settled: () => order,

    /** This visit is still reading the page. An external pending row is not. */
    filling: (id: string) => toFill.has(id),
  };
};
