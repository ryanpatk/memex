import { useEffect, useRef, useState, type RefObject } from 'react';
import { prefersReducedMotion } from '../../utils/phone';
import { scrollRailFeed } from './scrollRailFeed';
import {
  ANCHOR_CLEAR,
  chooseAnchors,
  fractionAt,
  fractionOf,
  indexAt,
  leastGap,
  lensStrength,
  lensY,
  linearToVisual,
  markNear,
  markOpacity,
  railFormat,
  railGrab,
  railPillChars,
  railPillDate,
  railPosition,
  railShown,
  railTimeline,
  railY,
  scrollAt,
  scrollFor,
  visualToLinear,
  type RailBucket,
  type RailLens,
  type RailTimeline,
} from './scrollRailRules';

/** The thumb's height and the rail's width, px (shell.css → Scroll rail sets the same). */
export const RAIL_THUMB = 24;
export const RAIL_WIDTH = 24;
/** The narrowest the rail fills a gutter (a system scrollbar beside it takes room), px. */
const RAIL_MIN_WIDTH = 16;
/** A period's start counts as reached within this many px (cards settle a little once drawn). */
const STEP_SLACK = 24;
/** How long the rail stays awake (labels and the date pill) after the last scroll, hover or drag, ms. */
const AWAKE_MS = 1100;
/** While the cards keep moving (pictures reporting their size), the marks are placed again at most this often, ms. */
const PLACE_EVERY_MS = 200;
/** After a drag or a press, how long the rail takes to settle around where you landed, ms. */
const SETTLE_MS = 320;
/** While the page moves, its value for screen readers is written at most this often, ms. */
const SAY_EVERY_MS = 250;
/** A head that stays at the top while the page scrolls: the rail starts under it, and so does “the top of the screen”. */
const STICKY_HEADS = '.mc-ev-head';
/** The Deck Builder's panel on the right: the rail stands between it and the cards. */
const BUILDER = '.mc-builder-panel';

/** One of the few periods the rail names, on the page. */
interface Mark {
  bucket: RailBucket;
  li: HTMLLIElement;
  /** The scroll fraction that brings its first card to the top of the screen, and how far down the rail that is now, px. */
  t: number;
  y: number;
}

/**
 * The scroll rail: where you are in a long list (Everything's grid, a deck's
 * page, To-Read), so 20,000 cards have a sense of place. It is a blue notch
 * and, once you scroll, a pill with the date under it; the rest is a hairline
 * and a mark for a handful of years (months, weeks or days on a shorter
 * list), named only while you hover, drag or tab to the rail, and never near
 * the pill. Press anywhere on it to jump, or drag along it to scrub; the pill
 * is a handle too while it shows (take it and drag; a press alone stays put,
 * and nothing under it is clicked), and keeps the rail awake while the
 * pointer rests on it. It is a slider to the keyboard (arrows step a period,
 * Page Up/Down a screen, Home/End the ends).
 *
 * On a long list it is a fisheye (`linearToVisual`): stretched around where
 * you are, tightened towards both ends. The stretch follows the scroll, so
 * the notch itself moves evenly down the rail; a press or a drag holds it
 * still (every place under the pointer stays what it was, and a drag near
 * where it was taken is fine), and letting go settles it around the new place.
 *
 * The page publishes its order and where its cards sit (`scrollRailFeed`);
 * the marks follow the cards, not the calendar (`scrollRailRules`), and are
 * chosen once for a list, not as it scrolls. An order that isn't by date gets
 * the position alone. It shows only past three screens of content. One
 * passive scroll listener read once a frame moves the notch, the pill and the
 * marks by writing their transforms, in fractions of a pixel, with no
 * transition on them; held, the pill goes where the pointer goes, whatever
 * the page is doing. React re-renders only when the rail comes or goes. Where
 * it sits is CSS (shell.css → Scroll rail), its look hypergarden/rail.css.
 */
const ScrollRail = ({ scroller }: { scroller: RefObject<HTMLElement | null> }) => {
  const [shown, setShown] = useState(false);
  const [dated, setDated] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const ticksRef = useRef<HTMLOListElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const pillTextRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = scroller.current;
    const root = rootRef.current;
    const track = trackRef.current;
    const list = ticksRef.current;
    const thumb = thumbRef.current;
    const pill = pillRef.current;
    const pillText = pillTextRef.current;
    if (!el || !root || !track || !list || !thumb || !pill || !pillText) return;
    const format = railFormat();
    const st = {
      frame: 0,
      placeTimer: 0,
      awakeTimer: 0,
      sayTimer: 0,
      shown: false,
      dated: false,
      measureDue: true,
      timelineDue: true,
      startsDue: true,
      marksDue: true,
      /** The scroll area's height, its content's, and how far it scrolls. */
      viewport: 0,
      content: 0,
      max: 0,
      /** The sticky head's height (Everything's search bar), and where the cards start in the scroll. */
      lead: 0,
      containerTop: 0,
      /** The rail's own height, and where its top is on screen. */
      height: 0,
      trackTop: 0,
      /** The system's scrollbars float over the page (they take no room): the rail stands in for them. */
      overlay: false,
      head: null as HTMLElement | null,
      timeline: null as RailTimeline | null,
      /** The few periods named, on the page. */
      marks: [] as Mark[],
      /** The fisheye: how strong the list's length makes it, and as it is drawn now. */
      strength: 0,
      lens: { anchor: 0, strength: 0 } as RailLens,
      /** Where the notch and the pill are drawn, 0 to 1 down the rail. */
      visual: 0,
      /** Settling: how far the stretch and the notch were from their places when let go, and when. */
      settling: null as { at: number; anchor: number; visual: number } | null,
      awake: false,
      awakeUntil: 0,
      hover: false,
      focus: false,
      dragging: false,
      grab: RAIL_THUMB / 2,
      thumbY: NaN,
      pointerY: NaN,
      pill: '',
      valueText: '',
      saidAt: 0,
      now: -1,
    };
    track.setAttribute('aria-valuenow', '0');

    /* ---------- Reading the page (only when something changed) ---------- */

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === track) {
          const height = entry.contentRect.height;
          if (Math.abs(height - st.height) < 0.5) continue;
          st.height = height;
          // Another granularity, or other marks, may fit better
          st.timelineDue = true;
        }
        st.measureDue = true;
        st.startsDue = true;
      }
      schedule();
    });
    observer.observe(el);
    observer.observe(track);

    const measure = () => {
      st.measureDue = false;
      st.viewport = el.clientHeight;
      st.content = el.scrollHeight;
      st.max = Math.max(0, st.content - st.viewport);
      st.strength = lensStrength(st.content, st.viewport);
      if (!el.classList.contains('has-rail')) st.overlay = el.offsetWidth - el.clientWidth === 0;
      const place = scrollRailFeed.place();
      if (!place || !place.container.isConnected) return;
      const box = el.getBoundingClientRect();
      let lead = 0;
      let head: HTMLElement | null = null;
      for (const candidate of el.querySelectorAll<HTMLElement>(STICKY_HEADS)) {
        const style = getComputedStyle(candidate);
        if (style.position !== 'sticky') continue;
        head = candidate;
        lead = Math.max(lead, (parseFloat(style.top) || 0) + candidate.offsetHeight);
      }
      if (head !== st.head) {
        if (st.head) observer.unobserve(st.head);
        if (head) observer.observe(head);
        st.head = head;
      }
      st.lead = lead;
      const cards = place.container.getBoundingClientRect();
      st.containerTop = cards.top - box.top + el.scrollTop;
      // In the gutter beside the cards, between them and the scroll area's
      // edge (a system scrollbar's room left out); filling a narrow one. With
      // the Deck Builder's panel on the right, just left of it, over the
      // cards' edge, as Back to top stands. (A phone: on the edge, by CSS.)
      const panel = document.querySelector<HTMLElement>(BUILDER);
      const panelLeft = panel ? panel.getBoundingClientRect().left : Infinity;
      const beside = panelLeft >= cards.right - 1;
      const edge = Math.min(box.left + el.clientWidth, beside ? panelLeft : Infinity);
      const room = edge - cards.right;
      let width = RAIL_WIDTH;
      let x = edge - RAIL_WIDTH - 4;
      if (room >= RAIL_WIDTH) x = cards.right + (room - RAIL_WIDTH) / 2;
      else if (room >= RAIL_MIN_WIDTH && !beside) {
        width = Math.floor(room);
        x = cards.right;
      }
      root.style.setProperty('--mc-rail-x', `${Math.round(x)}px`);
      root.style.setProperty('--mc-rail-w', `${width}px`);
      root.style.setProperty('--mc-rail-top', `${Math.round(box.top + lead + 12)}px`);
    };

    const retime = () => {
      st.timelineDue = false;
      st.startsDue = true;
      const order = scrollRailFeed.order();
      const timeline = order?.dateAt && order.count > 1 ? railTimeline(order.count, order.dateAt, st.height, format) : null;
      st.timeline = timeline && timeline.steps.length > 0 ? timeline : null;
      st.marksDue = true;
      pillText.style.minWidth = `${railPillChars(st.timeline?.granularity ?? null, order?.count ?? 0, format)}ch`;
      const nextDated = st.timeline !== null;
      if (nextDated !== st.dated) {
        st.dated = nextDated;
        setDated(nextDated);
      }
    };

    /** Card `index`'s top in the scroll area's content. */
    const topOf = (index: number) => st.containerTop + (scrollRailFeed.place()?.topAt(index) ?? 0);

    const startOf = (bucket: RailBucket) => fractionOf(scrollFor(topOf(bucket.index), st.lead, st.max), st.max);

    /** Picks the periods to name, keeping the element of any already named (nothing blinks when the list changes a little). */
    const choose = () => {
      st.marksDue = false;
      const periods = st.timeline?.periods ?? [];
      const starts = periods.map(startOf);
      const before = new Map(st.marks.map((mark) => [`${mark.bucket.start} ${mark.bucket.label}`, mark]));
      st.marks = chooseAnchors(periods, starts, st.strength, st.height, RAIL_THUMB).map((index) => {
        const bucket = periods[index];
        const key = `${bucket.start} ${bucket.label}`;
        let li = before.get(key)?.li;
        before.delete(key);
        if (!li) {
          li = document.createElement('li');
          li.className = 'mc-rail-tick';
          const label = document.createElement('span');
          label.className = 'mc-rail-label';
          label.textContent = bucket.label;
          li.append(label);
          list.append(li);
        }
        return { bucket, li, t: starts[index], y: NaN };
      });
      for (const { li } of before.values()) li.remove();
    };

    /** The cards moved: the same marks, where their cards are now. Others are picked only if two no longer fit, and not under way. */
    const restart = () => {
      st.startsDue = false;
      const { marks } = st;
      for (const mark of marks) mark.t = startOf(mark.bucket);
      if (marks.some((mark, i) => i > 0 && leastGap(marks[i - 1].t, mark.t, st.strength, st.height, RAIL_THUMB) < ANCHOR_CLEAR * 0.75)) st.marksDue = true;
    };

    /* ---------- The fisheye ---------- */

    /**
     * Where the stretch and the notch are this frame: held while dragging
     * (the notch under the pointer); settling, on their way to where the page
     * is (scrolling meanwhile carries them along); else where the page is.
     */
    const focusLens = (fraction: number) => {
      if (st.dragging) return;
      let anchor = fraction;
      let ease = 0;
      if (st.settling) {
        const along = (performance.now() - st.settling.at) / SETTLE_MS;
        if (along < 1) {
          ease = 1 - along * along * (3 - 2 * along);
          anchor = Math.min(1, Math.max(0, fraction + st.settling.anchor * ease));
          schedule();
        } else st.settling = null;
      }
      if (anchor !== st.lens.anchor || st.strength !== st.lens.strength) st.lens = { anchor, strength: st.strength };
      st.visual = linearToVisual(fraction, anchor, st.strength) + (st.settling?.visual ?? 0) * ease;
    };

    /** The marks, through the stretch, giving way to the pill as it nears. */
    const drawMarks = (thumbY: number) => {
      for (const mark of st.marks) {
        const y = lensY(mark.t, st.lens, st.height, RAIL_THUMB);
        if (Math.abs(y - mark.y) < 0.01 && thumbY === st.thumbY) continue;
        mark.y = y;
        mark.li.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
        mark.li.style.opacity = markOpacity(y - thumbY).toFixed(3);
      }
    };

    /* ---------- Awake: hovered, scrolled, dragged or focused ---------- */

    const setAwake = (on: boolean) => {
      if (on === st.awake) return;
      st.awake = on;
      root.classList.toggle('is-active', on);
      schedule();
    };
    /** In hand (hovered, dragged, tabbed to), the marks have their names; scrolling past, only the pill speaks. */
    const setOpen = () => root.classList.toggle('is-open', st.shown && (st.hover || st.dragging || st.focus));
    const doze = () => {
      st.awakeTimer = 0;
      const left = st.awakeUntil - performance.now();
      if (st.hover || st.dragging || st.focus || left > 16) {
        st.awakeTimer = window.setTimeout(doze, st.hover || st.dragging || st.focus ? AWAKE_MS : left);
        return;
      }
      setAwake(false);
    };
    const wake = () => {
      if (!st.shown) return;
      st.awakeUntil = performance.now() + AWAKE_MS;
      setAwake(true);
      if (!st.awakeTimer) st.awakeTimer = window.setTimeout(doze, AWAKE_MS);
    };

    /* ---------- Once a frame ---------- */

    const paint = (top: number) => {
      const y = railY(st.visual, st.height, RAIL_THUMB);
      drawMarks(y);
      if (y !== st.thumbY) {
        st.thumbY = y;
        thumb.style.transform = `translate3d(0, ${(y - RAIL_THUMB / 2).toFixed(2)}px, 0)`;
        pill.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
      }
      const now = Math.round(fractionOf(top, st.max) * 100);
      const order = scrollRailFeed.order();
      const place = scrollRailFeed.place();
      let text = '';
      let valueText = `${now}%`;
      if (order && place && order.count > 0) {
        const index = Math.max(0, indexAt(order.count, place.topAt, top + st.lead - st.containerTop));
        const date = st.timeline && order.dateAt ? railPillDate(order.dateAt(index), st.timeline.granularity, format) : '';
        const position = railPosition(index, order.count, format);
        text = date || position;
        valueText = date ? `${date}, ${position}` : position;
      }
      if (text !== st.pill) {
        st.pill = text;
        pillText.textContent = text;
      }
      // Its value read out: at once from the keyboard, else now and then, and where it comes to rest
      const at = performance.now();
      if (!st.focus && at - st.saidAt < SAY_EVERY_MS) {
        if (!st.sayTimer) {
          st.sayTimer = window.setTimeout(() => {
            st.sayTimer = 0;
            schedule();
          }, SAY_EVERY_MS);
        }
        return;
      }
      st.saidAt = at;
      if (now !== st.now) {
        st.now = now;
        track.setAttribute('aria-valuenow', String(now));
      }
      if (valueText !== st.valueText) {
        st.valueText = valueText;
        track.setAttribute('aria-valuetext', valueText);
      }
    };

    const frame = () => {
      st.frame = 0;
      if (st.measureDue) measure();
      const order = scrollRailFeed.order();
      const place = scrollRailFeed.place();
      const next = Boolean(order && order.count > 0 && place?.container.isConnected) && railShown(st.content, st.viewport);
      if (next !== st.shown) {
        st.shown = next;
        setShown(next);
        el.classList.toggle('has-rail', next && st.overlay);
        if (!next) {
          stopDrag();
          st.hover = false;
          setOpen();
          setAwake(false);
          return;
        }
        st.timelineDue = true;
      }
      if (!st.shown) return;
      if (st.timelineDue) retime();
      if (st.startsDue) restart();
      if (st.marksDue && (!st.awake || st.marks.length === 0 || !st.timeline?.periods.includes(st.marks[0].bucket))) choose();
      // (Where a drag puts the page is known: reading it back would lay the page out again)
      const top = (st.dragging ? scrub() : null) ?? el.scrollTop;
      focusLens(fractionOf(top, st.max));
      paint(top);
    };
    function schedule() {
      if (!st.frame) st.frame = requestAnimationFrame(frame);
    }

    /**
     * Scrubbing: the notch goes where the pointer is, and the page to what
     * that stands for (once a frame while it moves). The new scroll offset,
     * or null when the pointer hasn't moved.
     */
    const scrub = (): number | null => {
      if (Number.isNaN(st.pointerY)) return null;
      st.visual = fractionAt(st.pointerY, st.height, RAIL_THUMB, st.grab);
      st.pointerY = NaN;
      const top = scrollAt(visualToLinear(st.visual, st.lens.anchor, st.lens.strength), st.max);
      el.scrollTop = top;
      return top;
    };

    const onScroll = () => {
      wake();
      schedule();
    };
    el.addEventListener('scroll', onScroll, { passive: true });

    const unsubscribe = scrollRailFeed.subscribe((change) => {
      if (change === 'order') {
        st.timelineDue = true;
        st.measureDue = true;
        st.startsDue = true;
        schedule();
        return;
      }
      // The cards moved: at most every PLACE_EVERY_MS while they keep moving
      if (st.placeTimer) return;
      st.placeTimer = window.setTimeout(
        () => {
          st.placeTimer = 0;
          st.measureDue = true;
          st.startsDue = true;
          schedule();
        },
        st.shown ? PLACE_EVERY_MS : 0,
      );
    });

    /* ---------- Pointer: press to jump, drag to scrub ---------- */

    const stopDrag = (pointerId?: number) => {
      if (!st.dragging) return;
      // A move still waiting for its frame lands first
      if (st.shown) scrub();
      st.dragging = false;
      st.pointerY = NaN;
      scrollRailFeed.scrubbing = false;
      // The stretch, and the notch with it, settle around where the page is now
      const fraction = fractionOf(el.scrollTop, st.max);
      const { anchor, strength } = st.lens;
      st.settling = prefersReducedMotion() ? null : { at: performance.now(), anchor: anchor - fraction, visual: st.visual - linearToVisual(fraction, anchor, strength) };
      setOpen();
      schedule();
      root.classList.remove('is-dragging');
      document.documentElement.classList.remove('mc-rail-scrubbing');
      if (pointerId !== undefined && track.hasPointerCapture(pointerId)) track.releasePointerCapture(pointerId);
      wake();
    };
    const down = (event: PointerEvent) => {
      if (!st.shown || event.button !== 0) return;
      const target = event.target instanceof Node ? event.target : null;
      // The date pill takes the pointer only while it shows (rail.css), so a press on it is meant
      const hold = target && pill.contains(target) ? 'pill' : target && thumb.contains(target) ? 'thumb' : 'track';
      // A finger works the thumb and the pill only: the rest of the edge still scrolls the page
      if (event.pointerType === 'touch' && hold === 'track') return;
      // No text selection, no focus moving off the search field, nothing under the pill pressed
      event.preventDefault();
      if (hold === 'pill') event.stopPropagation();
      track.setPointerCapture(event.pointerId);
      // The stretch holds still from here to the end of the drag, as it is on
      // screen: around the thumb (nothing jumps, and near it a drag is fine),
      // or, for a press off it, around where the page was (the pointer gets
      // the place it sees)
      st.settling = null;
      st.dragging = true;
      scrollRailFeed.scrubbing = true;
      setOpen();
      root.classList.add('is-dragging');
      document.documentElement.classList.add('mc-rail-scrubbing');
      const rect = track.getBoundingClientRect();
      st.trackTop = rect.top;
      const thumbTop = railY(st.visual, st.height, RAIL_THUMB) - RAIL_THUMB / 2;
      // Held where it was taken; pressed off it, the thumb's middle jumps to the pointer
      st.grab = railGrab(hold, event.clientY - rect.top - thumbTop, RAIL_THUMB);
      if (hold === 'track') {
        st.pointerY = event.clientY - rect.top;
        // On a mark (or a hair off it), that period exactly: at the tight ends a pixel is hundreds of cards
        const mark = markNear(st.marks, st.pointerY);
        if (mark) st.grab = st.pointerY - (mark.y - RAIL_THUMB / 2);
        // The press jumps at once, however quick the click
        scrub();
      } else {
        // The thumb or the pill taken: the page stays put until the pointer moves
        st.pointerY = NaN;
      }
      wake();
      schedule();
    };
    /* The pill is drawn over the cards: a click on it (pressed and let go
       without moving, or the end of a drag) never reaches anything else */
    const swallow = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const move = (event: PointerEvent) => {
      if (!st.dragging) return;
      st.pointerY = event.clientY - st.trackTop;
      schedule();
    };
    const up = (event: PointerEvent) => stopDrag(event.pointerId);
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      st.hover = true;
      setOpen();
      wake();
    };
    const leave = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      st.hover = false;
      setOpen();
      wake();
    };
    track.addEventListener('pointerdown', down);
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', up);
    track.addEventListener('pointercancel', up);
    track.addEventListener('lostpointercapture', up);
    track.addEventListener('pointerenter', enter);
    track.addEventListener('pointerleave', leave);
    pill.addEventListener('click', swallow);

    /* ---------- Keyboard: a slider ---------- */

    /** The scroll offset of the next period's start below (1) or above (-1) the current one. */
    const periodStep = (direction: 1 | -1): number | null => {
      const timeline = st.timeline;
      if (!timeline) return null;
      const top = el.scrollTop;
      const stops = timeline.steps.map((bucket) => scrollFor(topOf(bucket.index), st.lead, st.max));
      if (direction > 0) return stops.find((stop) => stop > top + STEP_SLACK) ?? st.max;
      for (let i = stops.length - 1; i >= 0; i -= 1) if (stops[i] < top - STEP_SLACK) return stops[i];
      return 0;
    };
    const key = (event: KeyboardEvent) => {
      if (!st.shown || event.altKey || event.ctrlKey || event.metaKey) return;
      const top = el.scrollTop;
      const screen = Math.max(40, st.viewport - st.lead - 48);
      const nudge = Math.max(40, st.max * 0.02);
      let target: number;
      switch (event.key) {
        case 'Home':
          target = 0;
          break;
        case 'End':
          target = st.max;
          break;
        case 'PageDown':
          target = top + screen;
          break;
        case 'PageUp':
          target = top - screen;
          break;
        case 'ArrowDown':
        case 'ArrowRight':
          target = periodStep(1) ?? top + nudge;
          break;
        case 'ArrowUp':
        case 'ArrowLeft':
          target = periodStep(-1) ?? top - nudge;
          break;
        default:
          return;
      }
      event.preventDefault();
      el.scrollTo({ top: Math.min(st.max, Math.max(0, target)), behavior: 'instant' });
      wake();
      schedule();
    };
    const focus = () => {
      st.focus = track.matches(':focus-visible');
      setOpen();
      wake();
      schedule();
    };
    const blur = () => {
      st.focus = false;
      setOpen();
      wake();
    };
    track.addEventListener('keydown', key);
    track.addEventListener('focus', focus);
    track.addEventListener('blur', blur);

    schedule();
    return () => {
      el.removeEventListener('scroll', onScroll);
      track.removeEventListener('pointerdown', down);
      track.removeEventListener('pointermove', move);
      track.removeEventListener('pointerup', up);
      track.removeEventListener('pointercancel', up);
      track.removeEventListener('lostpointercapture', up);
      track.removeEventListener('pointerenter', enter);
      track.removeEventListener('pointerleave', leave);
      pill.removeEventListener('click', swallow);
      track.removeEventListener('keydown', key);
      track.removeEventListener('focus', focus);
      track.removeEventListener('blur', blur);
      unsubscribe();
      observer.disconnect();
      if (st.frame) cancelAnimationFrame(st.frame);
      window.clearTimeout(st.placeTimer);
      window.clearTimeout(st.awakeTimer);
      window.clearTimeout(st.sayTimer);
      list.replaceChildren();
      scrollRailFeed.scrubbing = false;
      el.classList.remove('has-rail');
      document.documentElement.classList.remove('mc-rail-scrubbing');
    };
  }, [scroller]);

  return (
    <div
      ref={rootRef}
      className={`mc-rail${shown ? ' is-shown' : ''}${dated ? ' has-dates' : ''}`}
      aria-hidden={shown ? undefined : true}
      inert={!shown}
    >
      <div
        ref={trackRef}
        className="mc-rail-track"
        role="slider"
        tabIndex={shown ? 0 : -1}
        aria-label="Scroll through the cards"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {/* Drawn by the effect: they move on the scroll's frames, not React's */}
        <ol ref={ticksRef} className="mc-rail-ticks" aria-hidden="true" />
        <div ref={thumbRef} className="mc-rail-thumb" aria-hidden="true" />
        <div ref={pillRef} className="mc-rail-pill" aria-hidden="true">
          <span ref={pillTextRef} />
        </div>
      </div>
    </div>
  );
};

export default ScrollRail;
