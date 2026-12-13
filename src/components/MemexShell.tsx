import { useEffect, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { DECKS_PATH, EVERYTHING_PATH, INBOX_PATH, TASKS_PATH, VIEW_PARAM } from '../constants/modules';
import GoToPalette from './GoToPalette';
import ShellNotices from './ShellNotices';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { useItemDragSource } from '../hooks/useItemDragSource';
import CardsTopBar from './cards/CardsTopBar';
import DropTray from './cards/DropTray';
import PhoneCapture from './cards/PhoneCapture';
import LaunchSheet from './decks/LaunchSheet';
import { notices } from '../utils/notices';
import { useDensityKey } from '../utils/density';
import { usePhone } from '../hooks/usePhone';

/**
 * The signed-in frame: the top bar over the current page (an Outlet, or the
 * Everything), one scrolling column. Also hosts what works on every page:
 * ⌘/Ctrl K (Go to), item drags (and the drop tray they open), the offline line, and what to say about changes that didn't save
 * (ShellNotices).
 */
const MemexShell = ({ children }: { children?: ReactNode }) => {
  useItemDragSource();
  useKeyboardInset();
  useDensityKey();

  const { pathname, search } = useLocation();
  const phone = usePhone();

  useEffect(() => {
    // The Decks page names itself (the deck that's open)
    if (pathname === DECKS_PATH || pathname.startsWith(`${DECKS_PATH}/`)) return;
    const timeline = pathname === EVERYTHING_PATH && new URLSearchParams(search).get(VIEW_PARAM) === 'timeline';
    const name =
      pathname === TASKS_PATH ? 'Tasks' : pathname === INBOX_PATH ? 'Inbox' : pathname === EVERYTHING_PATH ? (timeline ? 'Timeline' : 'Everything') : null;
    document.title = name ? `${name} · memex` : 'memex';
  }, [pathname, search]);

  // Memory Cards (x01): a top bar over one scrolling column, no sidebar
  return (
    <div className="mc-shell">
      <a className="mc-btn is-primary mc-skip" href="#mc-main">
        Skip to content
      </a>
      <div className="mc-shell-main" id="mc-main" tabIndex={-1}>
        <CardsTopBar />
        {children ?? <Outlet />}
        <ShellNotices />
      </div>
      <GoToPalette />
      <DropTray />
      <LaunchSheet say={notices.publish} />
      {phone && <PhoneCapture />}
    </div>
  );
};

export default MemexShell;
