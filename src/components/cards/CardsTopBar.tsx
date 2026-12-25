import { useState, type MouseEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { CheckSquare, History, Keyboard, LogOut, Moon, Search, Settings, Sun } from 'lucide-react';
import { EVERYTHING_PATH, INBOX_PATH, SHOW_INBOX, TASKS_PATH, TIMELINE_PATH } from '../../constants/modules';
import { BRAND_NAME } from '../../constants/brand';
import { useInboxSummary } from '../../hooks/useJournal';
import { useSession } from '../../context/SessionContext';
import { repository } from '../../data/repository';
import { userDisplayName } from '../../utils/userDisplay';
import Wordmark from '../ui/Wordmark';
import AccountAvatar from '../AccountAvatar';
import Menu from './Menu';
import { openGoTo } from '../goTo';
import { usePhone } from '../../hooks/usePhone';
import { useDarkMode } from '../../hooks/useDarkMode';
import { themeSwitchLabel } from '../../utils/theme';
import { scrollPageHome } from './stickyScroll';
import SettingsSheet from './SettingsSheet';
import ShortcutsSheet from './ShortcutsSheet';
import SyncButtons from './SyncButtons';
import { useShortcutsKey } from './useShortcutsKey';
import { useNotNow } from './journal/notNow';

/**
 * The Inbox button with its count. Its own component so that, while the Inbox
 * is hidden (SHOW_INBOX), nothing works the count out: the summary reads every
 * link, note, task and jot, which at 20,000 cards is real work on every page.
 */
const InboxButton = () => {
  const { inbox, proposals } = useInboxSummary();
  const { notNow } = useNotNow();
  // Suggestions put away with “Not now” leave the count, as on the Inbox page
  const inboxCount = proposals.length + inbox.filter((item) => !notNow.has(item.entry.id)).length;
  return (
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
  );
};

/**
 * Light or dark, one press from anywhere: a quiet square key.
 * It shows where pressing goes (a moon in light, a sun in dark) and shares
 * Settings → Dark mode's state (hooks/useDarkMode, utils/theme.ts).
 */
const ThemeButton = () => {
  const { isDark, toggleDarkMode } = useDarkMode();
  const label = themeSwitchLabel(isDark);
  return (
    <button type="button" className="mc-rb mc-theme-btn" aria-label={label} title={label} onClick={toggleDarkMode}>
      {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );
};

/**
 * The top bar, as little as it can be: the HyperGarden wordmark (home, and
 * back to the top when you're there), Go to (⌘K: decks, cards, pages), the
 * Inbox while it's hidden for now (SHOW_INBOX), on a computer the sync keys
 * (SyncButtons: X, Pinterest, YouTube), the light/dark key
 * (ThemeButton) and the account button (Timeline, Tasks, Settings, Keys,
 * Sign out). There are no tabs: Everything is the one page, decks are the
 * one way to organise (the Pinned and To-Read decks hold what those were),
 * and the Staging Tray is where cards are gathered (docs/staging-tray.md).
 */
const CardsTopBar = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { session } = useSession();
  const user = session?.user ?? null;
  const phone = usePhone();
  // Settings, or Settings straight at Sync (a sync key with something to set up)
  const [settings, setSettings] = useState<'all' | 'sync' | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  useShortcutsKey(() => setKeysOpen(true));

  const name = userDisplayName(user);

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
      <Link to={EVERYTHING_PATH} className="mc-wm" aria-label={`${BRAND_NAME}, Everything`} onClick={toTopIfHere(EVERYTHING_PATH)}>
        <Wordmark />
      </Link>
      <div className="mc-top-right">
        <button type="button" className="mc-rb hg-goto-btn" aria-label="Go to a deck or card" aria-keyshortcuts="Meta+K Control+K" title="Go to… (⌘K)" onClick={openGoTo}>
          <Search aria-hidden="true" />
        </button>
        {SHOW_INBOX && <InboxButton />}
        {!phone && <SyncButtons onSetUp={() => setSettings('sync')} />}
        <ThemeButton />
        <Menu
          label="Account"
          entries={[
            { kind: 'header', id: 'who', label: name },
            { id: 'timeline', label: 'Timeline', icon: <History />, onSelect: () => navigate(TIMELINE_PATH) },
            { id: 'tasks', label: 'Tasks', icon: <CheckSquare />, onSelect: () => navigate(TASKS_PATH) },
            { kind: 'separator', id: 'sep0' },
            { id: 'settings', label: 'Settings…', icon: <Settings />, onSelect: () => setSettings('all') },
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
      <SettingsSheet open={settings !== null} openAt={settings === 'sync' ? 'sync' : undefined} onClose={() => setSettings(null)} />
      <ShortcutsSheet open={keysOpen} onClose={() => setKeysOpen(false)} />
    </header>
  );
};

export default CardsTopBar;
