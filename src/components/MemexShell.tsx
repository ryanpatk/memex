import { useEffect, useRef, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { DECKS_PATH, EVERYTHING_PATH, INBOX_PATH, TASKS_PATH } from '../constants/modules';
import { pageTitle } from '../constants/brand';
import GoToPalette from './GoToPalette';
import ShellNotices from './ShellNotices';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { useItemDragSource } from '../hooks/useItemDragSource';
import CardsTopBar from './cards/CardsTopBar';
import BackToTop from './cards/BackToTop';
import ScrollRail from './cards/ScrollRail';
import StagingTray from './staging/StagingTray';
import PhoneCapture from './cards/PhoneCapture';
import LaunchSheet from './decks/LaunchSheet';
import { notices } from '../utils/notices';
import { useDensityKey } from '../utils/density';
import { usePhone } from '../hooks/usePhone';
import { useExtensionSyncListener } from '../hooks/useExtensionSync';
import Breath from './ui/Breath';
import { pulseCanvas } from './ui/fluidCanvas';

/**
 * The signed-in frame: the top bar over the current page (an Outlet, or the
 * Everything), one scrolling column. Also hosts what works on every page:
 * ⌘/Ctrl K (Go to), item drags (and the drop tray they open), Back to top, the scroll rail down a long list's edge, the offline line, and what to say about changes that didn't save
 * (ShellNotices).
 */
const MemexShell = ({ children }: { children?: ReactNode }) => {
  useItemDragSource();
  useKeyboardInset();
  useDensityKey();
  // Synced items from the extension show in Everything as they arrive (docs/extension-sync.md)
  useExtensionSyncListener();

  const { pathname, search } = useLocation();
  const phone = usePhone();
  const shellRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const onDecks = pathname === DECKS_PATH || pathname.startsWith(`${DECKS_PATH}/`);

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const sync = () => {
      const scrolled = el.scrollTop > 2;
      el.classList.toggle('is-scrolled', scrolled);
      shellRef.current?.classList.toggle('is-scrolled', scrolled);
    };
    sync();
    el.addEventListener('scroll', sync, { passive: true });
    return () => el.removeEventListener('scroll', sync);
  }, [pathname]);

  // A new view (Everything, To-Read, a deck, a layout) sends a swell through the canvas; not the first page
  const params = new URLSearchParams(search);
  const view = `${pathname} ${params.get('show') ?? ''} ${params.get('view') ?? ''}`;
  const firstView = useRef(view);
  useEffect(() => {
    if (view !== firstView.current) pulseCanvas(0.45);
    firstView.current = '';
  }, [view]);

  useEffect(() => {
    // A deck's page names itself (the deck that's open); Everything names itself too (Everything, Timeline or To-Read)
    if (onDecks || pathname === EVERYTHING_PATH) return;
    const name = pathname === TASKS_PATH ? 'Tasks' : pathname === INBOX_PATH ? 'Inbox' : null;
    document.title = pageTitle(name);
  }, [onDecks, pathname]);

  // Memory Cards (x01): a top bar over one scrolling column, no sidebar
  return (
    <div ref={shellRef} className={`mc-shell${onDecks ? ' is-decks' : ''}`}>
      <Breath />
      <a className="mc-btn is-primary mc-skip" href="#mc-main">
        Skip to content
      </a>
      <div ref={mainRef} className="mc-shell-main" id="mc-main" tabIndex={-1}>
        <CardsTopBar />
        {children ?? <Outlet />}
        <ShellNotices />
      </div>
      <GoToPalette />
      <StagingTray />
      <ScrollRail scroller={mainRef} />
      <BackToTop scroller={mainRef} />
      <LaunchSheet say={notices.publish} />
      {phone && <PhoneCapture />}
    </div>
  );
};

export default MemexShell;
