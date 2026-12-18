import { useMemo, useState, type MouseEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, CheckSquare, History, Keyboard, Layers, LayoutGrid, LogOut, Settings } from 'lucide-react';
import { isToRead } from '@memex/core';
import {
  DECKS_PATH,
  EVERYTHING_PATH,
  INBOX_PATH,
  LIST_PARAM,
  TASKS_PATH,
  TIMELINE_PATH,
  TO_READ_PATH,
  VIEW_PARAM,
} from '../../constants/modules';
import { useInboxSummary } from '../../hooks/useJournal';
import { useAllLinks } from '../../hooks/useLinks';
import { useDeckData } from '../../hooks/useDecks';
import { useSession } from '../../context/SessionContext';
import { repository } from '../../data/repository';
import { useAppStore } from '../../store';
import { writeBuilderOpen } from '../../utils/deckBuilder';
import { userDisplayName } from '../../utils/userDisplay';
import Wordmark from '../ui/Wordmark';
import AccountAvatar from '../AccountAvatar';
import Menu from './Menu';
import PinnedButton from './PinnedButton';
import { scrollPageHome } from './stickyScroll';
import SettingsSheet from './SettingsSheet';
import ShortcutsSheet from './ShortcutsSheet';
import { useShortcutsKey } from './useShortcutsKey';
import { useNotNow } from './journal/notNow';

/**
 * Hypergarden unified one-layout top bar:
 * - Pixel-botanical Hypergarden wordmark (returns to Everything)
 * - Mode strip inside the unified workspace: Everything · To-Read · Timeline
 *   (the separate Decks tab is retired into the live Decks drawer toggle)
 * - Right utility controls: Decks drawer toggle, Pinned launcher, Inbox, Account
 */
const CardsTopBar = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { inbox, proposals } = useInboxSummary();
  const { notNow } = useNotNow();
  const { data: links } = useAllLinks();
  const { decks } = useDeckData();
  const decksPanelOpen = useAppStore((state) => state.decksPanelOpen);
  const setDecksPanelOpen = useAppStore((state) => state.setDecksPanelOpen);

  const inboxCount = proposals.length + inbox.filter((item) => !notNow.has(item.entry.id)).length;
  const toReadCount = useMemo(() => (links ?? []).filter((link) => isToRead(link)).length, [links]);
  const { session } = useSession();
  const user = session?.user ?? null;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  useShortcutsKey(() => setKeysOpen(true));

  const name = userDisplayName(user);
  const params = new URLSearchParams(search);
  const onEverythingRoute = pathname === EVERYTHING_PATH;
  const toReadActive = onEverythingRoute && params.get(LIST_PARAM) === 'to-read';
  const timelineActive = onEverythingRoute && !toReadActive && params.get(VIEW_PARAM) === 'timeline';
  const everythingActive = onEverythingRoute && !toReadActive && !timelineActive;
  const onDecksRoute = pathname === DECKS_PATH || pathname.startsWith(`${DECKS_PATH}/`);

  const toTopIfHere = (active: boolean) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!active || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (scrollPageHome(event.currentTarget) || !search) event.preventDefault();
  };

  const handleToggleDecks = () => {
    if (!onEverythingRoute) {
      setDecksPanelOpen(true);
      writeBuilderOpen(true);
      navigate(EVERYTHING_PATH);
      return;
    }
    const next = !decksPanelOpen;
    setDecksPanelOpen(next);
    writeBuilderOpen(next);
  };

  const signOut = async () => {
    try {
      await repository.auth.signOut();
      navigate('/');
    } catch (error) {
      console.error('Error signing out:', error);
    }
  };

  return (
    <header className="mc-top">
      <Link to={EVERYTHING_PATH} className="mc-wm" aria-label="Hypergarden, Everything">
        <Wordmark />
      </Link>
      <nav className="mc-seg" aria-label="Workspace modes">
        <NavLink
          to={EVERYTHING_PATH}
          className={everythingActive ? 'is-on' : ''}
          aria-current={everythingActive ? 'page' : undefined}
          onClick={toTopIfHere(everythingActive)}
        >
          <LayoutGrid aria-hidden="true" />
          <span>Everything</span>
        </NavLink>
        <Link
          to={TO_READ_PATH}
          className={toReadActive ? 'is-on' : ''}
          aria-current={toReadActive ? 'page' : undefined}
          onClick={toTopIfHere(toReadActive)}
        >
          <BookOpen aria-hidden="true" />
          <span>To-Read</span>
          {toReadCount > 0 && (
            <span className="hg-nav-count" aria-label={`${toReadCount} queued`}>
              {toReadCount}
            </span>
          )}
        </Link>
        <Link
          to={TIMELINE_PATH}
          className={timelineActive ? 'is-on' : ''}
          aria-current={timelineActive ? 'page' : undefined}
          onClick={toTopIfHere(timelineActive)}
        >
          <History aria-hidden="true" />
          <span>Timeline</span>
        </Link>
      </nav>
      <div className="mc-top-right">
        <button
          type="button"
          className="mc-btn hg-decks-toggle"
          aria-pressed={decksPanelOpen || onDecksRoute}
          aria-label={decksPanelOpen ? 'Hide Decks drawer' : 'Show Decks drawer'}
          title={decksPanelOpen ? 'Hide Decks drawer' : 'Show Decks drawer'}
          onClick={handleToggleDecks}
        >
          <Layers aria-hidden="true" />
          <span className="hg-decks-word">Decks</span>
          {decks.length > 0 && (
            <span className="hg-nav-count" aria-hidden="true">
              {decks.length}
            </span>
          )}
        </button>
        <PinnedButton />
        <NavLink
          to={INBOX_PATH}
          className={({ isActive }) => `mc-btn mc-inbox-btn${isActive ? ' is-primary' : ''}`}
          aria-label={inboxCount > 0 ? `Inbox, ${inboxCount} waiting` : 'Inbox'}
        >
          Inbox
          {inboxCount > 0 && (
            <span className="mc-badge" aria-hidden="true">
              {inboxCount > 99 ? '99+' : inboxCount}
            </span>
          )}
        </NavLink>
        <Menu
          label="Account"
          entries={[
            { kind: 'header', id: 'who', label: name },
            { id: 'decks-index', label: 'All decks', icon: <Layers />, onSelect: () => navigate(DECKS_PATH) },
            { id: 'tasks', label: 'Tasks', icon: <CheckSquare />, onSelect: () => navigate(TASKS_PATH) },
            { kind: 'separator', id: 'sep0' },
            { id: 'settings', label: 'Settings…', icon: <Settings />, onSelect: () => setSettingsOpen(true) },
            { id: 'keys', label: 'Keys', icon: <Keyboard />, shortcut: '?', onSelect: () => setKeysOpen(true) },
            { kind: 'separator', id: 'sep1' },
            { id: 'out', label: 'Sign out', icon: <LogOut />, onSelect: () => void signOut() },
          ]}
          trigger={(props) => (
            <button {...props} type="button" className="mc-rb mc-avatar" aria-label={`Account: ${name}`}>
              <AccountAvatar user={user} size={56} className="mc-avatar-img" />
            </button>
          )}
        />
      </div>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ShortcutsSheet open={keysOpen} onClose={() => setKeysOpen(false)} />
    </header>
  );
};

export default CardsTopBar;
