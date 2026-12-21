import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react';
import {
  boxAt,
  boxesInRange,
  carryPins,
  columnAnchors,
  easeShifts,
  EMPTY_LAYOUT,
  freePins,
  holdAnchors,
  itemSpan,
  layoutFromHeights,
  pinThrough,
  spanWidth,
  type MasonryEntry,
  type MasonryGeometry,
  type MasonryResult,
} from '../../utils/masonry';
import { heightBucket, heightsIn, openHeights, setHeight, subscribeHeights, tokenHash, type MeasuredHeight } from '../../utils/gridHeights';
import { scrollRailFeed } from '../cards/scrollRailFeed';
import { useGridGeometry } from './useGridGeometry';

export type MasonryItem = MasonryEntry;

interface MasonryLayoutProps {
  items: readonly MasonryItem[];
  /** Renders one card. Called only for the cards near the viewport. */
  renderItem: (key: string) => ReactNode;
  /** A card's height before it has been measured (used until it mounts). */
  estimateHeight: (key: string, width: number) => number;
  /**
   * What a card's size depends on besides its width (its content version,
   * its picture's ratio). A remembered height counts only while this matches.
   */
  sizeToken?: (key: string) => string;
  /**
   * True while a card's final size isn't known yet (its picture hasn't
   * reported its size). The first screen waits briefly for these, so it
   * appears settled instead of shuffling.
   */
  isPending?: (key: string) => boolean;
  /**
   * Lets estimates change (an image ratio learned off-screen) re-lay out the
   * grid: with the keys whose estimate changed, only those are worked out
   * again; with none, every card is.
   */
  subscribeEstimates?: (onChange: (keys?: readonly string[]) => void) => () => void;
  /** Cards near (but not yet in) the render window, for warming their pictures. */
  onPrefetch?: (keys: string[]) => void;
  /**
   * Identity of what the grid shows (filters, search, sort). Scroll position
   * is remembered per key; a new key starts at the top, or where it was
   * left when `restoreOnKeyChange` (Back/Forward).
   */
  scrollKey?: string;
  restoreOnKeyChange?: boolean;
  /** Where a new query starts (default the top). On a phone, Cards starts it under the hero while you type. */
  queryTop?: () => number;
  /** Columns are added while each can stay at least this wide. */
  minColumnWidth?: number;
  /**
   * What else decides a card's size (the density): measured heights are kept
   * per scope and width (utils/gridHeights), so each density finds its own.
   */
  measureScope?: string;
  /** Changing this value animates every card to its new position (e.g. the expanded key). */
  animateKey?: string | null;
  /**
   * Hears each new layout (every card's position, measured or estimated) and
   * the grid's element, e.g. for the scroll rail. At most once a frame.
   */
  onLayout?: (layout: MasonryResult, container: HTMLDivElement) => void;
  className?: string;
}

const ANIMATION_WINDOW_MS = 900;
/** How long the first screen may wait for pictures to report their size. */
const SETTLE_TIMEOUT_MS = 450;
/** Render window around the viewport, in viewport heights, with pixel floors so a short phone screen still keeps a deep buffer for flicks. */
const OVERSCAN_BEHIND = 1;
const OVERSCAN_AHEAD = 1.5;
const MIN_BEHIND_PX = 800;
const MIN_AHEAD_PX = 1400;
/** Pictures further out than the window are warmed this far ahead. */
const PREFETCH_AHEAD = 4;
/**
 * Scrubbed by the scroll rail a screen or more a frame, nothing drawn is ever
 * scrolled to: only the screen and this margin are, until the leaps stop for
 * LEAP_REST_MS. (A wheel or a finger scrolls ahead of the page, so it always
 * gets the full window.)
 */
const LEAP_MARGIN_PX = 120;
const LEAP_REST_MS = 140;

/* Scroll positions per grid identity, for coming back from a note, another
   page, a reload, or Back/Forward. Session-scoped like browser history. */
const SCROLL_STORAGE_KEY = 'memex.gridScroll.v1';
let savedScroll: Map<string, number> | null = null;
let saveScrollTimer: ReturnType<typeof setTimeout> | null = null;
const scrollMemory = () => {
  if (savedScroll) return savedScroll;
  savedScroll = new Map();
  try {
    const raw = window.sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (raw) for (const [key, value] of Object.entries(JSON.parse(raw) as Record<string, number>)) savedScroll.set(key, value);
  } catch {
    /* storage unavailable: memory only */
  }
  return savedScroll;
};
const rememberScroll = (key: string, top: number) => {
  const memory = scrollMemory();
  memory.delete(key);
  memory.set(key, top);
  while (memory.size > 50) memory.delete(memory.keys().next().value as string);
  if (saveScrollTimer) return;
  saveScrollTimer = setTimeout(() => {
    saveScrollTimer = null;
    try {
      window.sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(Object.fromEntries(scrollMemory())));
    } catch {
      /* quota or private mode: memory only */
    }
  }, 300);
};

const scrollParentOf = (el: HTMLElement | null): HTMLElement | null => {
  let node = el?.parentElement ?? null;
  while (node) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
    node = node.parentElement;
  }
  return null;
};

interface Viewport {
  /** Viewport top in the grid's own coordinates (negative while content above the grid shows). */
  top: number;
  height: number;
  /** Leaping (LEAP_MARGIN_PX): only what is on screen is drawn. */
  leap?: boolean;
}

/**
 * Virtualized shortest-column masonry. Every card gets a position from its
 * measured (or estimated) height, but only the cards within a generous
 * window around the viewport are in the DOM, so a Library of thousands
 * scrolls like one of dozens. Cards are absolutely placed with transforms.
 * Nothing on screen jumps (docs/library-grid-performance.md → Stable while
 * scrolling): a card keeps the column it was first placed in once the
 * reader reaches it (pins), so a size that settles later moves only the
 * cards under it in its own column; a change above the screen is taken up
 * by that column's offset so the cards on screen hold still (per-column
 * anchoring), and the offsets ease back to 0 on the way up to the top.
 * Gaps come from the container's CSS `column-gap` / `row-gap`, keeping
 * spacing on theme tokens.
 */
const MasonryLayout = ({
  items,
  renderItem,
  estimateHeight,
  sizeToken,
  isPending,
  subscribeEstimates,
  onPrefetch,
  scrollKey = '',
  restoreOnKeyChange = false,
  queryTop,
  minColumnWidth = 232,
  measureScope = '',
  animateKey,
  onLayout,
  className,
}: MasonryLayoutProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  /** Bumped when a measured height or an estimate changes. */
  const [version, setVersion] = useState(0);
  const [viewport, setViewport] = useState<Viewport>({ top: 0, height: 0 });
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [animating, setAnimating] = useState(false);
  const [settled, setSettled] = useState(!isPending);

  // Latest callbacks for the observers (the layout itself re-runs when they change)
  const tokenRef = useRef(sizeToken);
  tokenRef.current = sizeToken;
  const pendingRef = useRef(isPending);
  pendingRef.current = isPending;
  const queryTopRef = useRef(queryTop);
  queryTopRef.current = queryTop;
  const scrollKeyRef = useRef(scrollKey);
  scrollKeyRef.current = scrollKey;

  /** Mounted cells by key. */
  const nodes = useRef(new Map<string, HTMLDivElement>());
  const scopeRef = useRef(measureScope);
  scopeRef.current = measureScope;

  /* ---------- Container width + gaps ---------- */

  useLayoutEffect(() => {
    scrollerRef.current = scrollParentOf(containerRef.current);
  }, []);
  const geometry = useGridGeometry(containerRef, minColumnWidth);

  /* ---------- Layout (every card, cheap: no DOM) ---------- */

  // Each card's height as the layout uses it (measured, else estimated),
  // kept between layouts: a measurement or a learned picture size works out
  // only the cards it touched again, then one arithmetic pass places all of
  // them. A new item set, a new width or new estimators start afresh.
  const resolvedRef = useRef<{
    items: readonly MasonryItem[];
    geometry: MasonryGeometry;
    estimate: MasonryLayoutProps['estimateHeight'];
    token: MasonryLayoutProps['sizeToken'];
    scope: string;
    values: Float64Array;
  } | null>(null);
  /** Cards to work out again at the next layout (a measurement, a picture's size); `all`: every card. */
  const dirtyRef = useRef<{ keys: Set<string>; all: boolean }>({ keys: new Set(), all: false });
  const itemsRef = useRef(items);
  itemsRef.current = items;
  /** Item index by key, for the current items (built when first needed). */
  const indexRef = useRef<{ items: readonly MasonryItem[]; map: Map<string, number> } | null>(null);
  const indexOf = useCallback((key: string): number | undefined => {
    const current = itemsRef.current;
    let entry = indexRef.current;
    if (!entry || entry.items !== current) {
      const map = new Map<string, number>();
      for (let i = 0; i < current.length; i += 1) map.set(current[i].key, i);
      entry = { items: current, map };
      indexRef.current = entry;
    }
    return entry.map.get(key);
  }, []);

  // Which column each card keeps, and each column's offset. A new width,
  // density or column count, or a new list for a new query or sort, starts
  // afresh; the same list with a card added or removed keeps every other
  // card's column. `generation` tells a layout from an earlier set of pins.
  const pinRef = useRef<{
    generation: number;
    items: readonly MasonryItem[];
    columns: number;
    columnWidth: number;
    minColumnWidth: number;
    scrollKey: string;
    animateKey: string | null | undefined;
    pins: Int16Array;
    /** Every card up to here is pinned. */
    frontier: number;
    shifts: Float64Array;
  } | null>(null);
  /** The layout on screen, with the offsets and pins it was made with (for per-column anchoring). */
  const committedRef = useRef<{ layout: MasonryResult; shifts: Float64Array; generation: number } | null>(null);
  const settledRef = useRef(settled);
  settledRef.current = settled;
  const animatingRef = useRef(animating);
  animatingRef.current = animating;

  const readViewportRef = useRef<() => Viewport | null>(() => null);

  const layout: MasonryResult = useMemo(() => {
    if (geometry.columnWidth <= 0) return EMPTY_LAYOUT;
    // Measured heights for this density at each width a card takes (one, or two columns)
    const sets = new Map<number, Map<string, MeasuredHeight>>();
    const measuredAt = (itemWidth: number) => {
      let set = sets.get(itemWidth);
      if (!set) {
        set = heightsIn(heightBucket(measureScope, itemWidth));
        sets.set(itemWidth, set);
      }
      return set;
    };
    const heightFor = (key: string, itemWidth: number) => {
      const measured = measuredAt(itemWidth).get(key);
      // A mounted card's measurement is live (its observer keeps it
      // current); a remembered one counts while its token matches
      return measured &&
        Math.abs(measured.width - itemWidth) < 0.5 &&
        (nodes.current.has(key) || measured.token === tokenHash(sizeToken?.(key) ?? ''))
        ? measured.height
        : estimateHeight(key, itemWidth);
    };
    const dirty = dirtyRef.current;
    let cache = resolvedRef.current;
    let heightsChanged = false;
    if (
      !cache ||
      dirty.all ||
      cache.items !== items ||
      cache.geometry !== geometry ||
      cache.estimate !== estimateHeight ||
      cache.token !== sizeToken ||
      cache.scope !== measureScope
    ) {
      const values = new Float64Array(items.length);
      for (let i = 0; i < items.length; i += 1) values[i] = heightFor(items[i].key, spanWidth(geometry, itemSpan(items[i], geometry)));
      heightsChanged = cache !== null;
      cache = { items, geometry, estimate: estimateHeight, token: sizeToken, scope: measureScope, values };
      resolvedRef.current = cache;
    } else if (dirty.keys.size) {
      for (const key of dirty.keys) {
        const i = indexOf(key);
        if (i === undefined) continue;
        const value = heightFor(key, spanWidth(geometry, itemSpan(items[i], geometry)));
        if (Math.abs(cache.values[i] - value) >= 0.5) heightsChanged = true;
        cache.values[i] = value;
      }
    }
    dirty.keys.clear();
    dirty.all = false;

    // Pins: kept, carried to the new list, or started afresh
    let pin = pinRef.current;
    let itemsChanged = false;
    const freshPins =
      !pin ||
      pin.columns !== geometry.columns ||
      Math.abs(pin.columnWidth - geometry.columnWidth) >= 0.5 ||
      pin.minColumnWidth !== minColumnWidth ||
      pin.animateKey !== animateKey ||
      (pin.items !== items && pin.scrollKey !== scrollKeyRef.current);
    if (!freshPins && pin && pin.items !== items) {
      const carried = carryPins(pin.items, pin.pins, items);
      if (carried) {
        pin = { ...pin, items, pins: carried, frontier: -1 };
        itemsChanged = true;
      } else pin = null;
    }
    if (freshPins || !pin) {
      pin = {
        generation: (pinRef.current?.generation ?? 0) + 1,
        items,
        columns: geometry.columns,
        columnWidth: geometry.columnWidth,
        minColumnWidth,
        scrollKey: scrollKeyRef.current,
        animateKey,
        pins: freePins(items.length),
        frontier: -1,
        shifts: new Float64Array(geometry.columns),
      };
    }
    pin.scrollKey = scrollKeyRef.current;
    pinRef.current = pin;
    const placement = { pins: pin.pins, shifts: pin.shifts };
    let next = layoutFromHeights(items, geometry, cache.values, placement);

    // Per-column anchoring: a card that changed size above the screen (or
    // one added above it) leaves every card on screen where it was
    const before = committedRef.current;
    if (
      (heightsChanged || itemsChanged) &&
      before &&
      before.generation === pin.generation &&
      before.layout.y.length > 0 &&
      settledRef.current &&
      !animatingRef.current
    ) {
      const vp = readViewportRef.current();
      if (vp && vp.top > 0) {
        const anchors = columnAnchors(before.layout, geometry.columns, vp.top, vp.top + vp.height);
        // The offsets' own easing since the layout on screen is meant to show
        const expected = new Float64Array(geometry.columns);
        for (let c = 0; c < geometry.columns; c += 1) expected[c] = pin.shifts[c] - (before.shifts[c] ?? 0);
        const previousItems = before.layout.items;
        const indexIn = itemsChanged ? (index: number) => indexOf(previousItems[index].key) : (index: number) => index;
        if (holdAnchors(before.layout, next, anchors, pin.shifts, expected, indexIn)) {
          next = layoutFromHeights(items, geometry, cache.values, placement);
        }
      }
    }
    return next;
    // version: measured heights / estimates / offsets changed (dirtyRef and pinRef say which)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, geometry, version, estimateHeight, sizeToken, indexOf, measureScope, minColumnWidth, animateKey]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const onLayoutRef = useRef(onLayout);
  onLayoutRef.current = onLayout;
  useEffect(() => {
    const el = containerRef.current;
    if (el && layout.y.length > 0) onLayoutRef.current?.(layout, el);
  }, [layout]);

  /** One re-layout per frame at most, however many cards report in it. */
  const frameRef = useRef(0);
  const relayoutSoon = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      setVersion((v) => v + 1);
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  /* ---------- Viewport tracking ---------- */

  const readViewport = useCallback((): Viewport | null => {
    const el = containerRef.current;
    const scroller = scrollerRef.current;
    if (!el || !scroller) return null;
    const top = scroller.getBoundingClientRect().top - el.getBoundingClientRect().top;
    return { top, height: scroller.clientHeight };
  }, []);
  readViewportRef.current = readViewport;

  /** Which way the reader is scrolling: the bigger overscan goes that way. */
  const directionRef = useRef<1 | -1>(1);
  const leapTimer = useRef(0);
  const commitViewport = useCallback((next: Viewport | null, force = false) => {
    if (!next) return;
    setViewport((prev) => {
      if (next.top !== prev.top) directionRef.current = next.top > prev.top ? 1 : -1;
      const moved = Math.abs(prev.top - next.top);
      const leaps = scrollRailFeed.scrubbing && prev.height > 0 && moved >= next.height;
      if (leaps) {
        window.clearTimeout(leapTimer.current);
        leapTimer.current = window.setTimeout(() => setViewport((now) => (now.leap ? { ...now, leap: false } : now)), LEAP_REST_MS);
      }
      // Re-render only every quarter screen: the overscan covers the rest
      // (leaping, there is none to speak of)
      const step = prev.leap ? 1 : Math.max(80, next.height / 4);
      if (!force && prev.height === next.height && moved < step) return prev;
      return leaps || prev.leap ? { ...next, leap: true } : next;
    });
  }, []);
  useEffect(() => () => window.clearTimeout(leapTimer.current), []);

  /** Where the viewport's top was at the last scroll event (grid coordinates), for easing the offsets. */
  const lastTopRef = useRef<number | null>(null);
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onScroll = () => {
      const vp = readViewport();
      commitViewport(vp);
      rememberScroll(scrollKeyRef.current, scroller.scrollTop);
      // On the way up, the columns' offsets ease back to 0, reaching it as the top arrives
      const from = lastTopRef.current;
      lastTopRef.current = vp ? vp.top : null;
      const pin = pinRef.current;
      if (!vp || from === null || !pin || !easeShifts(pin.shifts, from, vp.top)) return;
      const laid = committedRef.current?.shifts;
      for (let c = 0; c < pin.shifts.length; c += 1) {
        const was = laid?.[c] ?? 0;
        if (Math.abs(pin.shifts[c] - was) >= 1 || (pin.shifts[c] === 0 && was !== 0)) {
          relayoutSoon();
          return;
        }
      }
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(() => commitViewport(readViewport(), true));
    ro.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [commitViewport, readViewport, relayoutSoon]);

  /* ---------- Scroll memory ---------- */

  const restoredRef = useRef(false);
  const lastKeyRef = useRef(scrollKey);
  const lastItemsForScrollRef = useRef(items);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || (layout.y.length === 0 && items.length > 0)) return;
    if (!restoredRef.current) {
      // First layout with real geometry: come back to where this grid was left
      restoredRef.current = true;
      lastKeyRef.current = scrollKey;
      lastItemsForScrollRef.current = items;
      const saved = scrollMemory().get(scrollKey);
      if (saved !== undefined) scroller.scrollTop = saved;
    } else if (lastKeyRef.current !== scrollKey) {
      lastKeyRef.current = scrollKey;
      const itemsChanged = lastItemsForScrollRef.current !== items;
      lastItemsForScrollRef.current = items;
      // Consecutive keystrokes returning the exact same ordered items must not
      // jump scroll or churn the viewport window (Back/Forward still restores).
      if (!itemsChanged && !restoreOnKeyChange) return;
      const saved = restoreOnKeyChange ? scrollMemory().get(scrollKey) : undefined;
      scroller.scrollTop = saved ?? queryTopRef.current?.() ?? 0;
    } else {
      lastItemsForScrollRef.current = items;
      return;
    }
    commitViewport(readViewport(), true);
  }, [commitViewport, items, layout, readViewport, restoreOnKeyChange, scrollKey]);

  /* ---------- The layout on screen ---------- */

  // What per-column anchoring compares the next layout with
  useLayoutEffect(() => {
    const pin = pinRef.current;
    if (!pin || layout.items !== pin.items) {
      committedRef.current = null;
      return;
    }
    committedRef.current = { layout, shifts: Float64Array.from(pin.shifts), generation: pin.generation };
  }, [layout]);

  /* ---------- Measuring mounted cards ---------- */

  const keyOfNode = useRef(new WeakMap<Element, string>());
  const cardObserver = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      const current = layoutRef.current;
      for (const entry of entries) {
        const key = keyOfNode.current.get(entry.target);
        if (!key) continue;
        const height = entry.borderBoxSize?.[0]?.blockSize ?? (entry.target as HTMLElement).offsetHeight;
        const cellWidth = entry.borderBoxSize?.[0]?.inlineSize ?? (entry.target as HTMLElement).offsetWidth;
        const token = tokenHash(tokenRef.current?.(key) ?? '');
        const bucket = heightBucket(scopeRef.current, cellWidth);
        const previous = heightsIn(bucket).get(key);
        if (
          previous &&
          previous.token === token &&
          Math.abs(previous.height - height) < 0.5 &&
          Math.abs(previous.width - cellWidth) < 0.5
        ) {
          continue;
        }
        setHeight(bucket, key, { height, width: cellWidth, token });
        // Drawn at this height already (a good estimate, a remembered size): nothing moves
        const index = indexOf(key);
        if (index !== undefined && index < current.heights.length && Math.abs(current.heights[index] - height) < 0.5) continue;
        dirtyRef.current.keys.add(key);
        changed = true;
      }
      // Many cards report in one frame while scrolling: one re-layout for all
      // of them, on the next frame (no synchronous re-render in here)
      if (changed) relayoutSoon();
    });
    cardObserver.current = observer;
    return () => observer.disconnect();
  }, [indexOf, relayoutSoon]);

  const refCallbacks = useRef(new Map<string, (node: HTMLDivElement | null) => void>());
  const setNodeRef = useCallback((key: string) => {
    let callback = refCallbacks.current.get(key);
    if (!callback) {
      callback = (node: HTMLDivElement | null) => {
        const previous = nodes.current.get(key);
        if (previous && previous !== node) cardObserver.current?.unobserve(previous);
        if (node) {
          nodes.current.set(key, node);
          keyOfNode.current.set(node, key);
          cardObserver.current?.observe(node);
        } else {
          nodes.current.delete(key);
          refCallbacks.current.delete(key);
        }
      };
      refCallbacks.current.set(key, callback);
    }
    return callback;
  }, []);

  // Heights measured in an earlier session, read back for this density and
  // width (often before the first layout; when after, off-screen cards take
  // their real size and the per-column anchoring keeps the screen still)
  const bucket = geometry.columnWidth > 0 ? heightBucket(measureScope, geometry.columnWidth) : '';
  useEffect(() => {
    if (!bucket) return;
    const off = subscribeHeights((loaded) => {
      if (loaded !== bucket) return;
      dirtyRef.current.all = true;
      relayoutSoon();
    });
    void openHeights(bucket);
    return off;
  }, [bucket, relayoutSoon]);

  // Estimates that change off-screen (a picture's size learned ahead of the
  // window) re-lay out once per frame at most, working out only those cards
  useEffect(() => {
    if (!subscribeEstimates) return;
    return subscribeEstimates((keys) => {
      if (keys) {
        if (keys.length === 0) return;
        keys.forEach((key) => dirtyRef.current.keys.add(key));
      } else dirtyRef.current.all = true;
      relayoutSoon();
    });
  }, [relayoutSoon, subscribeEstimates]);

  /* ---------- Expand animation ---------- */

  // Animate positions only around deliberate changes, not image loads
  const firstAnimateKey = useRef(animateKey);
  useEffect(() => {
    if (firstAnimateKey.current === animateKey) return;
    firstAnimateKey.current = animateKey;
    setAnimating(true);
    const timer = window.setTimeout(() => setAnimating(false), ANIMATION_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [animateKey]);

  /* ---------- Render window ---------- */

  const screen = viewport.height || (typeof window !== 'undefined' ? window.innerHeight : 800);
  const goingUp = directionRef.current === -1;
  const leaping = viewport.leap === true;
  const ahead = leaping ? LEAP_MARGIN_PX : Math.max(MIN_AHEAD_PX, screen * OVERSCAN_AHEAD);
  const behind = leaping ? LEAP_MARGIN_PX : Math.max(MIN_BEHIND_PX, screen * OVERSCAN_BEHIND);
  const windowTop = viewport.top - (goingUp ? ahead : behind);
  const windowBottom = viewport.top + screen + (goingUp ? behind : ahead);
  const indices = useMemo(() => {
    const inRange = boxesInRange(layout, windowTop, windowBottom);
    // Keep the focused card in the DOM so keyboard focus survives scrolling
    if (focusKey) {
      const focusIndex = indexOf(focusKey);
      if (focusIndex !== undefined && focusIndex < layout.y.length && !inRange.includes(focusIndex)) {
        inRange.push(focusIndex);
        inRange.sort((a, b) => a - b);
      }
    }
    return inRange;
  }, [focusKey, indexOf, layout, windowBottom, windowTop]);

  // The cards the reader has reached (everything up to the last card in the
  // render window) keep their column from now on. Not while the first
  // screen settles: it may still reflow before it is shown.
  useLayoutEffect(() => {
    const pin = pinRef.current;
    if (!settled || !pin || layout.items !== pin.items || indices.length === 0) return;
    const last = indices[indices.length - 1];
    if (last > pin.frontier) pin.frontier = pinThrough(pin.pins, layout, pin.frontier + 1, last);
  }, [indices, layout, settled]);

  // Warm pictures further out, both ways, so they know their size before arriving
  useEffect(() => {
    if (!onPrefetch || leaping || layout.y.length === 0) return;
    const far = screen * PREFETCH_AHEAD;
    const near = screen * PREFETCH_AHEAD * 0.5;
    const below = boxesInRange(layout, windowBottom, windowBottom + (goingUp ? near : far));
    const above = boxesInRange(layout, windowTop - (goingUp ? far : near), windowTop).reverse();
    // Nearest first, the way the reader is heading first
    const keys = (goingUp ? [...above, ...below] : [...below, ...above]).map((index) => layout.items[index].key);
    if (keys.length) onPrefetch(keys);
  }, [goingUp, layout, leaping, onPrefetch, screen, windowBottom, windowTop]);

  /* ---------- First screen settles before it shows ---------- */

  useEffect(() => {
    if (settled || layout.y.length === 0) return;
    const pending = pendingRef.current;
    const onScreen = boxesInRange(layout, Math.max(0, viewport.top), viewport.top + screen);
    if (!pending || !onScreen.some((index) => pending(layout.items[index].key))) setSettled(true);
  }, [layout, screen, settled, viewport.top]);

  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setSettled(true), SETTLE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [settled]);

  /* ---------- Focus ---------- */

  const handleFocus = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('.memex-masonry-cell');
    const key = cell ? keyOfNode.current.get(cell) : undefined;
    if (key) setFocusKey(key);
  }, []);

  const handleBlur = useCallback((event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusKey(null);
  }, []);

  return (
    <div
      ref={containerRef}
      className={`memex-masonry${animating ? ' is-animating' : ''}${settled ? '' : ' is-settling'}${
        className ? ` ${className}` : ''
      }`}
      // Before its width is known, as tall as the placeholder it replaces
      // (CardsSkeleton): a system scrollbar that takes room is already there
      // when the grid measures its columns, so they don't narrow a frame later
      style={{ height: layout.height, minHeight: geometry.columnWidth <= 0 && items.length > 0 ? '120vh' : undefined }}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {indices.map((index) => {
        const box = boxAt(layout, index);
        return (
          <div
            key={box.key}
            ref={setNodeRef(box.key)}
            className={`memex-masonry-cell${box.span === 2 ? ' is-wide' : ''}`}
            style={{ width: box.width, transform: `translate3d(${box.x}px, ${box.y}px, 0)` }}
          >
            {renderItem(box.key)}
          </div>
        );
      })}
    </div>
  );
};

export default memo(MasonryLayout);
