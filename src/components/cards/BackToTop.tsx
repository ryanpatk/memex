import { useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowUp } from 'lucide-react';
import { backToTopShown, planBackToTop } from './backToTopRules';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** The page's own scroll, for a view that scrolls the window rather than the shell */
const pageScroller = (): Element | null => document.scrollingElement;

const scrollTopOf = (scroller: HTMLElement): number => Math.max(scroller.scrollTop, pageScroller()?.scrollTop ?? 0);

/**
 * Back to top: a quiet key at the bottom right once a page has scrolled about
 * a screen (Everything, To-Read, a deck's details), and up to the top in a
 * short glide when pressed. It watches the shell's scroll area (`scroller`,
 * and the window in case a view scrolls that instead) with one passive
 * listener read once a frame, so scrolling a long grid stays at 60 fps; React
 * hears about it only when the button shows or goes. Out of the tab order and
 * hidden from screen readers while it isn't there. Where it sits (clear of the
 * Deck Builder, the selection bar, a phone's bottom field and +) is CSS:
 * shell.css → Back to top.
 */
const BackToTop = ({ scroller }: { scroller: RefObject<HTMLElement | null> }) => {
  const [shown, setShown] = useState(false);
  const shownRef = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = backToTopShown(scrollTopOf(el), el.clientHeight || window.innerHeight);
      if (next === shownRef.current) return;
      // Going while it has focus (scrolled back up some other way): focus stays in the page, before inert would drop it
      if (!next && document.activeElement === button.current) el.focus({ preventScroll: true });
      shownRef.current = next;
      setShown(next);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    schedule();
    el.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      el.removeEventListener('scroll', schedule);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [scroller]);

  const toTop = () => {
    const el = scroller.current;
    if (!el) return;
    const viewport = el.clientHeight || window.innerHeight;
    const plan = planBackToTop(scrollTopOf(el), viewport, window.matchMedia(REDUCED_MOTION).matches);
    for (const area of [el, pageScroller()]) {
      if (!area || area.scrollTop <= 0) continue;
      if (plan.jumpTo !== null && area.scrollTop > plan.jumpTo) area.scrollTo({ top: plan.jumpTo, behavior: 'instant' });
      area.scrollTo({ top: 0, behavior: plan.behavior });
    }
    // Keyboard and screen reader users land at the top of the page (its heading), not on a button that's about to go
    const heading = el.querySelector<HTMLElement>('.mc-page h1[tabindex="-1"]');
    (heading ?? el).focus({ preventScroll: true });
  };

  return (
    <button
      ref={button}
      type="button"
      className={`mc-rb mc-back-top${shown ? ' is-shown' : ''}`}
      aria-label="Back to top"
      title="Back to top"
      aria-hidden={shown ? undefined : true}
      tabIndex={shown ? undefined : -1}
      inert={!shown}
      onClick={toTop}
    >
      <ArrowUp aria-hidden="true" />
    </button>
  );
};

export default BackToTop;
