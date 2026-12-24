import { useState, type MouseEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, CheckSquare, History, Keyboard, LogOut, Moon, Settings, Sun } from 'lucide-react';
import { EVERYTHING_PATH, INBOX_PATH, SHOW_INBOX, SHOW_PARAM, TASKS_PATH, TIMELINE_PATH, parseShow, searchWithPane, type Pane } from '../../constants/modules';
import { BRAND_NAME } from '../../constants/brand';
import { useInboxSummary } from '../../hooks/useJournal';
import { useSession } from '../../context/SessionContext';
import { repository } from '../../data/repository';
import { userDisplayName } from '../../utils/userDisplay';
import Wordmark from '../ui/Wordmark';
import AccountAvatar from '../AccountAvatar';
import Menu from './Menu';
import PinnedButton from './PinnedButton';
import { useDarkMode } from '../../hooks/useDarkMode';
import { themeSwitchLabel } from '../../utils/theme';
import { scrollPageHome } from './stickyScroll';
import SettingsSheet from './SettingsSheet';
import ShortcutsSheet from './ShortcutsSheet';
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
 * The top bar: the HyperGarden wordmark, the one layout's switch
 * (Everything · To-Read), the Pinned button (it opens the launcher of pinned
 * sites; PinnedButton), the Inbox with its count (hidden for now:
 * SHOW_INBOX), the light/dark key (ThemeButton), and the account button
 * (Timeline, Tasks, Settings, Keys, Sign out).
 *
 * There is one page, Everything (design/hypergarden/README.md → One layout).
 * Everything is a link home; To-Read is a toggle that turns its canvas into
 * the reading list (`?show=read`). Leaving To-Read, by either, keeps
 * Everything's search, filters, sort and layout. Decks have no tab: the
 * Decks filter shows a deck as context on the grid, and the Deck Builder
 * opens a deck's details. On phones the two become the tab row, + beside it.
 */
/**
 * Light or dark, one press from anywhere: a quiet square key beside Pinned.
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

const CardsTopBar = () => {
  const { pathname, search } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { session } = useSession();
  const user = session?.user ?? null;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  useShortcutsKey(() => setKeysOpen(true));

  const name = userDisplayName(user);
  const onEverything = pathname === EVERYTHING_PATH;
  const shown = parseShow(params.get(SHOW_PARAM));
  const readShown = onEverything && shown.includes('read');
  const everythingActive = onEverything && !readShown;

  /** Shows or hides a part of the one layout; off Everything, it goes there with it showing. */
  const togglePane = (pane: Pane) => {
    if (!onEverything) {
      navigate(`${EVERYTHING_PATH}?${SHOW_PARAM}=${pane}`);
      return;
    }
    navigate({ pathname, search: searchWithPane(search, pane) }, { replace: true });
  };

  // Everything, from To-Read, is the Everything you left: the same words,
  // filters, sort and layout, only the reading list closed (a plain link to
  // /everything dropped them all)
  const everythingTo = readShown ? { pathname: EVERYTHING_PATH, search: searchWithPane(search, 'read', false) } : EVERYTHING_PATH;
  const leaveReading = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    togglePane('read');
  };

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
      <Link to={EVERYTHING_PATH} className="mc-wm" aria-label={`${BRAND_NAME}, Everything`}>
        <Wordmark />
      </Link>
      <nav className="mc-seg hg-switch" aria-label="Main">
        <NavLink
          to={everythingTo}
          className={everythingActive ? 'is-on' : ''}
          aria-current={everythingActive ? 'page' : undefined}
          onClick={readShown ? leaveReading : toTopIfHere(EVERYTHING_PATH)}
        >
          Everything
        </NavLink>
        {/* No count of what's waiting: a reading list is not an unread pile (VISION.md → Humane by default) */}
        <button type="button" className={`hg-switch-toggle${readShown ? ' is-on' : ''}`} aria-pressed={readShown} onClick={() => togglePane('read')}>
          <BookOpen aria-hidden="true" />
          <span>To-Read</span>
        </button>
      </nav>
      <div className="mc-top-right">
        <PinnedButton />
        {SHOW_INBOX && <InboxButton />}
        <ThemeButton />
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
