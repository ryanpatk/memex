import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { scrollRailFeed } from '../../components/cards/scrollRailFeed';
import { easeIn, linearToVisual, markOpacity, mix, railBuckets, railFormat, visualToLinear } from '../../components/cards/scrollRailRules';
import { prefersReducedMotion } from '../../utils/phone';
import { flowerOf, type Specimen } from './data';
import { GrowthRings } from './GrowthRings';
import { growthRings, seasonOf, type Ring } from './life';
import { FLOWERS, type Flower } from './petals';

/** How far the fisheye opens under the pointer: rows there stand this many times (and one) further apart. */
const LENS = 2.4;
const ZOOM_MS = 220;
const AWAKE_MS = 1200;
const PAD = 8;

interface Row {
  key: number;
  /** The month's first card, and one past its last. */
  from: number;
  to: number;
  flowers: (Flower | null)[];
  season: Ring | undefined;
  /** The season's name, on the first month of it going down. */
  label: string | null;
}

/**
 * The timeline rail, in flower: the app's rail (ScrollRail) read as growth.
 * Each month is a row of petals, one a link, in its bed's colour, longest where
 * you planted most; the bracket on the line is what is on screen. Under the
 * pointer the months spread apart (the same fisheye as the app's rail,
 * scrollRailRules), a press goes there and a drag scrubs. A slider to the
 * keyboard: arrows step a month, Page Up and Down a screen, Home and End the ends.
 */
export const RingRail = ({ scroller, items, wide }: { scroller: RefObject<HTMLElement | null>; items: readonly Specimen[]; wide: boolean }) => {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const band = useRef<HTMLSpanElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [month, setMonth] = useState(0);

  const rings = useMemo(() => growthRings(items.map((one) => ({ planted: one.planted, flower: flowerOf(one) }))), [items]);
  const rows = useMemo<Row[]>(() => {
    const buckets = railBuckets(items.length, (i) => items[i].planted, 'month', railFormat());
    let before = -1;
    return buckets.map((bucket, i) => {
      const to = buckets[i + 1]?.index ?? items.length;
      const at = seasonOf(bucket.start);
      const label = at.key === before ? null : `${at.season} ’${String(at.year).slice(2)}`;
      before = at.key;
      const flowers = items.slice(bucket.index, to).map(flowerOf);
      const weight = (flower: Flower | null) => flowers.filter((one) => one === flower).length * 10 - (flower ? FLOWERS.indexOf(flower) : 9);
      return { key: bucket.start, from: bucket.index, to, flowers: flowers.sort((a, b) => weight(b) - weight(a)), season: rings.find((ring) => ring.key === at.key), label };
    });
  }, [items, rings]);
  const row = rows[Math.min(month, rows.length - 1)];

  useEffect(() => {
    const el = scroller.current;
    const box = root.current;
    const line = track.current;
    if (!el || !box || !line || rows.length === 0) return;
    let frame = 0;
    let doze = 0;
    /** The lens: where it stands (0 to 1 down the rail), what it is over, and how far in it is. */
    const lens = { anchor: 0.5, at: 0.5, k: 0, from: 0, to: 0, since: 0 };
    let dragging = false;
    let shownMonth = -1;

    const schedule = () => {
      frame ||= requestAnimationFrame(paint);
    };
    const zoom = (to: number) => {
      if (lens.to === to) return;
      lens.from = lens.k;
      lens.to = to;
      lens.since = performance.now();
      schedule();
    };
    const visual = (t: number) => mix(t, linearToVisual(t, lens.anchor, LENS, lens.at), lens.k);
    /** Where the content is, 0 to 1, for a place on the rail. */
    const contentAt = (p: number) => mix(p, visualToLinear(p, lens.anchor, LENS, lens.at), lens.k);

    const paint = () => {
      frame = 0;
      const place = scrollRailFeed.place();
      const height = line.clientHeight - PAD * 2;
      if (!place || height <= 0) return;
      const along = prefersReducedMotion() ? 1 : Math.min(1, (performance.now() - lens.since) / ZOOM_MS);
      lens.k = mix(lens.from, lens.to, easeIn(along));
      if (along < 1) schedule();
      // Content is measured from the first card, so the rail is the grid and nothing above it
      const start = place.container.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      const content = Math.max(1, el.scrollHeight - start);
      const head = el.querySelector<HTMLElement>('.mc-ev-head')?.offsetHeight ?? 0;
      const seenFrom = Math.max(0, el.scrollTop + head - start) / content;
      const seenTo = Math.min(1, Math.max(0.01, el.scrollTop + el.clientHeight - start) / content);
      const y = (t: number) => PAD + visual(Math.max(0, Math.min(1, t))) * height;
      const top = y(seenFrom);
      const bottom = Math.max(top + 14, y(seenTo));
      if (band.current) band.current.style.transform = `translate3d(0, ${top.toFixed(1)}px, 0) scaleY(${((bottom - top) / 100).toFixed(4)})`;
      const middle = Math.max(16, Math.min(line.clientHeight - 16, (top + bottom) / 2));
      if (pill.current) pill.current.style.transform = `translate3d(0, ${middle.toFixed(1)}px, 0)`;
      let now = 0;
      let labelled = -Infinity;
      rows.forEach((one, i) => {
        const node = rowRefs.current[i];
        const first = place.topAt(one.from) / content;
        const last = i + 1 < rows.length ? place.topAt(rows[i + 1].from) / content : 1;
        if (first <= (seenFrom + seenTo) / 2) now = i;
        if (!node) return;
        const at = y((first + last) / 2);
        node.style.transform = `translate3d(0, ${at.toFixed(1)}px, 0)`;
        node.classList.toggle('is-seen', last > seenFrom && first < seenTo);
        // Where the lens squeezes the seasons together, the first of them keeps its word
        const room = !one.label || at - labelled >= 13;
        if (one.label && room) labelled = at;
        node.style.setProperty('--gd-clear', room ? markOpacity((at - middle) * 1.6).toFixed(2) : '0');
      });
      if (now !== shownMonth) {
        shownMonth = now;
        setMonth(now);
      }
      line.setAttribute('aria-valuenow', String(Math.round(((el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)) || 0) * 100)));
    };

    const go = (t: number) => {
      const place = scrollRailFeed.place();
      if (!place) return;
      const start = place.container.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      const head = el.querySelector<HTMLElement>('.mc-ev-head')?.offsetHeight ?? 0;
      el.scrollTop = start + t * (el.scrollHeight - start) - head - (el.clientHeight - head) / 2;
    };
    const placeOf = (event: PointerEvent) => Math.max(0, Math.min(1, (event.clientY - line.getBoundingClientRect().top - PAD) / Math.max(1, line.clientHeight - PAD * 2)));

    const wake = () => {
      box.classList.add('is-awake');
      window.clearTimeout(doze);
      doze = window.setTimeout(() => {
        if (!dragging && lens.to === 0 && document.activeElement !== line) box.classList.remove('is-awake');
      }, AWAKE_MS);
    };
    const onScroll = () => {
      wake();
      schedule();
    };
    const onMove = (event: PointerEvent) => {
      const p = placeOf(event);
      if (dragging) go(contentAt(p));
      else if (event.pointerType === 'mouse') {
        // The lens goes with the pointer: what is under it stays put, its neighbours give way
        lens.anchor = lens.at = p;
        zoom(1);
      }
      wake();
      schedule();
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      line.focus({ preventScroll: true });
      line.setPointerCapture(event.pointerId);
      dragging = true;
      scrollRailFeed.scrubbing = true;
      box.classList.add('is-dragging');
      document.documentElement.classList.add('mc-rail-scrubbing');
      // Held still from here, so the whole drag is as fine as where it began
      lens.anchor = lens.at = placeOf(event);
      zoom(1);
      go(lens.anchor);
      wake();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      scrollRailFeed.scrubbing = false;
      box.classList.remove('is-dragging');
      document.documentElement.classList.remove('mc-rail-scrubbing');
      if (!line.matches(':hover')) zoom(0);
      wake();
    };
    const onLeave = () => {
      if (!dragging) zoom(0);
      wake();
    };
    const onKey = (event: KeyboardEvent) => {
      const page = el.clientHeight * 0.8;
      const step = (by: number) => {
        const next = rows[Math.max(0, Math.min(rows.length - 1, shownMonth + by))];
        const place = scrollRailFeed.place();
        if (place) go(place.topAt(next.from) / Math.max(1, place.container.offsetHeight) + 0.004);
      };
      const acts: Record<string, () => void> = {
        ArrowDown: () => step(1),
        ArrowRight: () => step(1),
        ArrowUp: () => step(-1),
        ArrowLeft: () => step(-1),
        PageDown: () => el.scrollBy(0, page),
        PageUp: () => el.scrollBy(0, -page),
        Home: () => el.scrollTo(0, 0),
        End: () => el.scrollTo(0, el.scrollHeight),
      };
      const act = acts[event.key];
      if (!act) return;
      event.preventDefault();
      event.stopPropagation();
      act();
      wake();
    };

    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    observer.observe(line);
    const unsubscribe = scrollRailFeed.subscribe(schedule);
    el.addEventListener('scroll', onScroll, { passive: true });
    line.addEventListener('pointermove', onMove);
    line.addEventListener('pointerdown', onDown);
    line.addEventListener('pointerup', onUp);
    line.addEventListener('pointercancel', onUp);
    line.addEventListener('pointerleave', onLeave);
    line.addEventListener('keydown', onKey);
    line.addEventListener('focus', wake);
    line.addEventListener('blur', wake);
    schedule();
    return () => {
      onUp();
      observer.disconnect();
      unsubscribe();
      cancelAnimationFrame(frame);
      window.clearTimeout(doze);
      el.removeEventListener('scroll', onScroll);
      line.removeEventListener('pointermove', onMove);
      line.removeEventListener('pointerdown', onDown);
      line.removeEventListener('pointerup', onUp);
      line.removeEventListener('pointercancel', onUp);
      line.removeEventListener('pointerleave', onLeave);
      line.removeEventListener('keydown', onKey);
      line.removeEventListener('focus', wake);
      line.removeEventListener('blur', wake);
    };
  }, [rows, scroller]);

  if (!row) return null;
  const words = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(row.key);
  const most = wide ? 9 : 7;
  const dial = row.season && (
    <div className="gd-dial">
      <GrowthRings rings={rings} current={row.season.key} size={wide ? 128 : 112} />
      <p>
        <b>
          {row.season.season} {row.season.year}
        </b>
        <span>{row.season.count} planted</span>
      </p>
    </div>
  );
  return (
    <div ref={root} className={`gd-rail ${wide ? 'is-wide' : 'is-slim'}`}>
      {dial}
      <div
        ref={track}
        className="gd-rail-track"
        role="slider"
        tabIndex={0}
        aria-label="Timeline"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        aria-valuetext={`${words}, ${row.flowers.length} planted`}
      >
        <ol aria-hidden="true">
          {rows.map((one, i) => (
            <li
              key={one.key}
              ref={(node) => {
                rowRefs.current[i] = node;
              }}
            >
              {one.label && <span className="gd-rail-season">{one.label}</span>}
              <span className="gd-rail-petals">
                {one.flowers.slice(0, most).map((flower, n) => (
                  <i key={n} style={{ background: flower ? `var(--gd-${flower})` : 'var(--sc-line-3)' }} />
                ))}
              </span>
            </li>
          ))}
        </ol>
        <span ref={band} className="gd-rail-band" aria-hidden="true" />
        <span ref={pill} className="gd-rail-pill" aria-hidden="true">
          <span>{words}</span>
        </span>
      </div>
    </div>
  );
};
