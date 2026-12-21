import { useEffect, useLayoutEffect, useMemo, type RefObject } from 'react';

/**
 * What the page on screen tells the scroll rail (`ScrollRail.tsx`, in the
 * shell): its cards' order and dates, and where they sit. One page publishes
 * at a time (Everything's grid, a deck's page, To-Read); the rail hears about
 * changes through `subscribe`, outside React, so a grid re-laid out while it
 * scrolls never re-renders the page.
 */

export interface RailOrder {
  count: number;
  /**
   * The date the order goes by for card `index` (ms; NaN when it has none),
   * or null when the order isn't by date: the rail then shows only where you
   * are, never a date that would mean nothing.
   */
  dateAt: ((index: number) => number) | null;
}

export interface RailPlace {
  /** What the cards sit in: its box sets the rail's side, its top the cards' origin. */
  container: HTMLElement;
  /** Card `index`'s top in `container`, never decreasing down the list. Read only when needed. */
  topAt: (index: number) => number;
}

type Listener = (change: 'order' | 'place') => void;

/**
 * Each publisher's order and place. The rail follows the one that published an
 * order last (To-Read inside Everything, say), so a page that has nothing to
 * show (Everything in the List) can't clear another's.
 */
const pages = new Map<object, { order: RailOrder | null; place: RailPlace | null }>();
let current: object | null = null;
const listeners = new Set<Listener>();
const tell = (change: 'order' | 'place') => listeners.forEach((listener) => listener(change));
const pick = () => {
  let found: object | null = null;
  for (const [key, entry] of pages) if (entry.order) found = key;
  current = found;
};
const entryOf = (from: object) => {
  let entry = pages.get(from);
  if (!entry) {
    entry = { order: null, place: null };
    pages.set(from, entry);
  }
  return entry;
};

export const scrollRailFeed = {
  /**
   * The rail is being pressed or dragged: the page may leap many screens a
   * frame, so a grid draws only what is on screen until it slows down
   * (`MasonryLayout`).
   */
  scrubbing: false,
  order: (): RailOrder | null => (current ? (pages.get(current)?.order ?? null) : null),
  place: (): RailPlace | null => (current ? (pages.get(current)?.place ?? null) : null),
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  setOrder(from: object, next: RailOrder | null) {
    const entry = entryOf(from);
    entry.order = next;
    if (next) {
      // The latest to publish leads
      pages.delete(from);
      pages.set(from, entry);
    }
    pick();
    tell('order');
  },
  setPlace(from: object, next: RailPlace | null) {
    entryOf(from).place = next;
    if (from === current) tell('place');
  },
  /** The cards moved (a re-layout, a row that grew): same order, new tops. */
  moved(from: object) {
    if (from === current) tell('place');
  },
  /** A page going away takes its rail with it. */
  release(from: object) {
    if (!pages.delete(from)) return;
    pick();
    tell('order');
  },
};

export interface RailPublisher {
  setOrder: (next: RailOrder | null) => void;
  setPlace: (next: RailPlace | null) => void;
  moved: () => void;
}

/** A page's handle on the rail, released when the page unmounts. */
export const useScrollRail = (): RailPublisher => {
  const rail = useMemo(() => {
    const self = {};
    return {
      self,
      setOrder: (next: RailOrder | null) => scrollRailFeed.setOrder(self, next),
      setPlace: (next: RailPlace | null) => scrollRailFeed.setPlace(self, next),
      moved: () => scrollRailFeed.moved(self),
    };
  }, []);
  useEffect(() => () => scrollRailFeed.release(rail.self), [rail]);
  return rail;
};

/**
 * The rail for a page of rows in the DOM (a deck's cards, To-Read): `rows`
 * picks them inside `container`, in order. Their tops are read from the page
 * only when the rail needs them, and again after the rows change size.
 */
export const useScrollRailRows = (container: RefObject<HTMLElement | null>, rows: string, order: RailOrder | null) => {
  const rail = useScrollRail();
  useEffect(() => rail.setOrder(order), [order, rail]);
  useLayoutEffect(() => {
    const el = container.current;
    if (!el || !order) {
      rail.setPlace(null);
      return;
    }
    let tops: Float64Array | null = null;
    const read = () => {
      const base = el.getBoundingClientRect().top;
      return Float64Array.from(el.querySelectorAll(rows), (row) => row.getBoundingClientRect().top - base);
    };
    rail.setPlace({
      container: el,
      topAt: (index) => {
        tops ??= read();
        return tops.length ? tops[Math.min(index, tops.length - 1)] : 0;
      },
    });
    const observer = new ResizeObserver(() => {
      tops = null;
      rail.moved();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      rail.setPlace(null);
    };
  }, [container, order, rail, rows]);
};
