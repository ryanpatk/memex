import { useEffect, type ReactNode } from 'react';
import { Outlet, useLocation, useParams } from 'react-router-dom';
import { DECKS_PATH, TASKS_PATH } from '../constants/modules';
import GoToPalette from './GoToPalette';
import ShellNotices from './ShellNotices';
import { useProfiles } from '../hooks/useProfiles';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { useItemDragSource } from '../hooks/useItemDragSource';
import CardsTopBar from './cards/CardsTopBar';
import DropTray from './cards/DropTray';
import EditSpacesSheet from './cards/EditSpacesSheet';
import PhoneCapture from './cards/PhoneCapture';
import LaunchSheet from './decks/LaunchSheet';
import { notices } from '../utils/notices';
import { useDensityKey } from '../utils/density';
import { usePhone } from '../hooks/usePhone';

/**
 * The signed-in frame: the top bar over the current page (an Outlet, or the
 * Journal at `/`), one scrolling column. Also hosts what works on every
 * page: ⌘/Ctrl K (Go to), item drags (and the drop tray they open), Edit
 * spaces, the offline line, and what to say about changes that didn't save
 * (ShellNotices).
 */
const MemexShell = ({ children }: { children?: ReactNode }) => {
  const { spaceId } = useParams<{ spaceId?: string }>();
  const { data: profiles } = useProfiles();
  useItemDragSource();
  useKeyboardInset();
  useDensityKey();

  const { pathname } = useLocation();
  const phone = usePhone();

  useEffect(() => {
    // The Decks page names itself (the deck that's open)
    if (pathname === DECKS_PATH || pathname.startsWith(`${DECKS_PATH}/`)) return;
    const space = spaceId ? profiles?.find((p) => p.id === spaceId) : undefined;
    document.title = space ? `${space.name} · memex` : pathname === TASKS_PATH ? 'Tasks · memex' : 'memex';
  }, [pathname, profiles, spaceId]);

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
      <EditSpacesSheet />
      <LaunchSheet say={notices.publish} />
      {phone && <PhoneCapture />}
    </div>
  );
};

export default MemexShell;
