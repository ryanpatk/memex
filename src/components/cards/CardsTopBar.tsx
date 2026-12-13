import { useState, type MouseEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { CheckSquare, History, Keyboard, LogOut, Settings } from 'lucide-react';
import { DECKS_PATH, EVERYTHING_PATH, INBOX_PATH, TASKS_PATH, TIMELINE_PATH } from '../../constants/modules';
import { useInboxSummary } from '../../hooks/useJournal';
import { useSession } from '../../context/SessionContext';
import { repository } from '../../data/repository';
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
 * The top bar (Milestone A): the wordmark, two words of navigation
 * (Everything · Decks), the gold Pinned button (it opens the launcher of
 * pinned sites; PinnedButton), the Inbox with its count, and the account
 * button (Timeline, Tasks, Settings, Keys, Sign out). The Journal is
 * Everything's Timeline layout and Tasks left the bar: both are in the
 * account menu and ⌘K, with no count on either. On phones the two words
 * become a bottom tab bar with + beside it.
 */
const CardsTopBar = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { inbox, proposals } = useInboxSummary();
  const { notNow } = useNotNow();
  // Suggestions put away with “Not now” leave the count, as on the Inbox page
  const inboxCount = proposals.length + inbox.filter((item) => !notNow.has(item.entry.id)).length;
  const { session } = useSession();
  const user = session?.user ?? null;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  useShortcutsKey(() => setKeysOpen(true));

  const name = userDisplayName(user);
  const everythingActive = pathname === EVERYTHING_PATH;
  const decksActive = pathname === DECKS_PATH || pathname.startsWith(`${DECKS_PATH}/`);

  // Pressing the page you're on takes you back to its top, as a tab bar does;
  // the Journal's is its newest entry. Already there, it drops any filter.
  const toTopIfHere = (path: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== path || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (scrollPageHome(event.currentTarget) || !search) event.preventDefault();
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
      <Link to={EVERYTHING_PATH} className="mc-wm" aria-label="memex, Everything">
        <Wordmark />
      </Link>
      <nav className="mc-seg" aria-label="Main">
        <NavLink
          to={EVERYTHING_PATH}
          className={everythingActive ? 'is-on' : ''}
          aria-current={everythingActive ? 'page' : undefined}
          onClick={toTopIfHere(EVERYTHING_PATH)}
        >
          Everything
        </NavLink>
        <NavLink
          to={DECKS_PATH}
          className={decksActive ? 'is-on' : ''}
          aria-current={decksActive ? 'page' : undefined}
          onClick={toTopIfHere(DECKS_PATH)}
        >
          Decks
        </NavLink>
      </nav>
      <div className="mc-top-right">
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
            { id: 'timeline', label: 'Timeline', icon: <History />, onSelect: () => navigate(TIMELINE_PATH) },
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
