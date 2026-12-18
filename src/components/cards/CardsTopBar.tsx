import { useState, type MouseEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, CheckSquare, History, Keyboard, Layers, LogOut, Settings } from 'lucide-react';
import { DECKS_PATH, EVERYTHING_PATH, INBOX_PATH, SHOW_PARAM, TASKS_PATH, TIMELINE_PATH, parseShow, toggleShow, type Pane } from '../../constants/modules';
import { BRAND_NAME } from '../../constants/brand';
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
 * The top bar: the Hypergarden wordmark, the one layout's switch
 * (Everything · Decks · To-Read), the Pinned button (it opens the launcher of
 * pinned sites; PinnedButton), the Inbox with its count, and the account
 * button (Timeline, Tasks, Settings, Keys, Sign out).
 *
 * There is one page, Everything (design/hypergarden/README.md → One layout).
 * Everything is a link home; Decks and To-Read are toggles that show or hide a
 * part of it (`?show=decks,read`): the deck strip, and the reading list in
 * the canvas. Pressed on a deck's page, they go back to Everything with that
 * part showing. On phones the three become the bottom tab bar, + beside it.
 */
const CardsTopBar = () => {
  const { pathname, search } = useLocation();
  const [params] = useSearchParams();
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
  const onEverything = pathname === EVERYTHING_PATH;
  const onDeck = pathname.startsWith(`${DECKS_PATH}/`);
  const shown = parseShow(params.get(SHOW_PARAM));
  const decksShown = (onEverything || onDeck) && shown.includes('decks');
  const readShown = onEverything && shown.includes('read');
  const everythingActive = onEverything && !readShown;

  /** Shows or hides a part of the one layout; off Everything (or a deck, for the strip), it goes there with it showing. */
  const togglePane = (pane: Pane) => {
    const here = onEverything || (pane === 'decks' && onDeck);
    if (!here) {
      navigate(`${EVERYTHING_PATH}?${SHOW_PARAM}=${pane}`);
      return;
    }
    const next = new URLSearchParams(search);
    const show = toggleShow(next.get(SHOW_PARAM), pane);
    if (show) next.set(SHOW_PARAM, show);
    else next.delete(SHOW_PARAM);
    const query = next.toString();
    navigate({ pathname, search: query ? `?${query}` : '' }, { replace: true });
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
          to={EVERYTHING_PATH}
          className={everythingActive ? 'is-on' : ''}
          aria-current={everythingActive ? 'page' : undefined}
          onClick={toTopIfHere(EVERYTHING_PATH)}
        >
          Everything
        </NavLink>
        <button type="button" className={`hg-switch-toggle${decksShown ? ' is-on' : ''}`} aria-pressed={decksShown} onClick={() => togglePane('decks')}>
          <Layers aria-hidden="true" />
          <span>Decks</span>
        </button>
        {/* No count of what's waiting: a reading list is not an unread pile (VISION.md → Humane by default) */}
        <button type="button" className={`hg-switch-toggle${readShown ? ' is-on' : ''}`} aria-pressed={readShown} onClick={() => togglePane('read')}>
          <BookOpen aria-hidden="true" />
          <span>To-Read</span>
        </button>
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
