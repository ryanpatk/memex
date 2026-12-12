import { useState, type MouseEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Keyboard, LogOut, Settings } from 'lucide-react';
import { DECKS_PATH, INBOX_PATH, JOURNAL_PATH, LIBRARY_PATH, SPACES_PATH, TASKS_PATH } from '../../constants/modules';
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
 * The Memory Cards top bar (x01, decision 3 A): the wordmark, four words of
 * navigation (Journal · Cards · Decks · Tasks; Decks since Milestone 1), the gold Pinned button (it opens the
 * launcher of pinned sites; PinnedButton), the Inbox with its count, and the
 * account button (Settings, Keys, Sign out). Space pills live on the Cards
 * page under the hero. On phones the words become a bottom tab bar.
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
  const cardsActive = pathname === LIBRARY_PATH || pathname.startsWith(`${SPACES_PATH}/`);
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
      <Link to={JOURNAL_PATH} className="mc-wm" aria-label="memex, Journal">
        <Wordmark />
      </Link>
      <nav className="mc-seg" aria-label="Main">
        <NavLink to={JOURNAL_PATH} end className={({ isActive }) => (isActive ? 'is-on' : '')} onClick={toTopIfHere(JOURNAL_PATH)}>
          Journal
        </NavLink>
        <NavLink
          to={LIBRARY_PATH}
          className={cardsActive ? 'is-on' : ''}
          aria-current={cardsActive ? 'page' : undefined}
          onClick={toTopIfHere(LIBRARY_PATH)}
        >
          Cards
        </NavLink>
        <NavLink
          to={DECKS_PATH}
          className={decksActive ? 'is-on' : ''}
          aria-current={decksActive ? 'page' : undefined}
          onClick={toTopIfHere(DECKS_PATH)}
        >
          Decks
        </NavLink>
        <NavLink to={TASKS_PATH} className={({ isActive }) => (isActive ? 'is-on' : '')} onClick={toTopIfHere(TASKS_PATH)}>
          Tasks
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
