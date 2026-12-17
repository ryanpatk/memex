import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { CheckSquare, History, Layers, Keyboard, LogOut, Settings } from 'lucide-react';
import { DECKS_PATH, EVERYTHING_PATH, INBOX_PATH, TASKS_PATH } from '../../constants/modules';
import { useInboxSummary } from '../../hooks/useJournal';
import { useSession } from '../../context/SessionContext';
import { repository } from '../../data/repository';
import { userDisplayName } from '../../utils/userDisplay';
import Wordmark from '../ui/Wordmark';
import AccountAvatar from '../AccountAvatar';
import Menu from './Menu';
import PinnedButton from './PinnedButton';
import { readStoredView } from '../../utils/streamView';
import { decksByRecent } from '@memex/core';
import { useDecks } from '../../hooks/useDecks';
import SettingsSheet from './SettingsSheet';
import ShortcutsSheet from './ShortcutsSheet';
import { useShortcutsKey } from './useShortcutsKey';
import { useNotNow } from './journal/notNow';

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
  const { data: decks = [] } = useDecks();
  const [railOpen, setRailOpen] = useState(false);
  const railButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setRailOpen(false), [pathname, search]);
  useEffect(() => {
    if (!railOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open], [role="menu"]')) return;
      event.stopPropagation();
      setRailOpen(false);
      railButton.current?.focus();
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [railOpen]);
  const params = new URLSearchParams(search);
  const stored = readStoredView();
  const timeline = pathname === EVERYTHING_PATH && (params.get('view') ?? stored) === 'timeline';
  const everything = pathname === EVERYTHING_PATH && !timeline;
  const layout = (view: string) => {
    const next = pathname === EVERYTHING_PATH ? new URLSearchParams(search) : new URLSearchParams();
    next.delete('note');
    next.delete('link');
    next.set('view', view);
    return EVERYTHING_PATH + '?' + next;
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
    <>
      <header className="mc-top">
        <Link to={EVERYTHING_PATH} className="mc-wm" aria-label="Hypergarden, Everything">
          <Wordmark />
        </Link>
        <nav className="mc-seg" aria-label="Main">
          <Link to={layout(stored === 'timeline' ? 'grid' : stored)} aria-current={everything ? 'page' : undefined} className={everything ? 'is-on' : ''}>Everything</Link>
          <Link to={layout('timeline')} aria-current={timeline ? 'page' : undefined} className={timeline ? 'is-on' : ''}>Timeline</Link>
          <NavLink to="/to-read" className={({ isActive }) => isActive ? 'is-on' : ''}>To-Read</NavLink>
          <button ref={railButton} type="button" aria-label="Decks" title="Decks" aria-expanded={railOpen}
            aria-controls="hg-decks" onClick={() => setRailOpen(open => !open)}
            className={pathname.startsWith(DECKS_PATH) ? 'is-on' : ''}>
            <Layers size={17} />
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
              { id: 'timeline', label: 'Timeline', icon: <History />, onSelect: () => navigate(layout('timeline')) },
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
      <nav id="hg-decks" aria-label="Decks" hidden={!railOpen}>
        {railOpen && <>
          <Link to={DECKS_PATH}>Manage decks</Link>
          {decksByRecent(decks).map(deck => (
            <NavLink key={deck.id} to={DECKS_PATH + '/' + deck.id}>{deck.name}</NavLink>
          ))}
        </>}
      </nav>
    </>
  );
};

export default CardsTopBar;
