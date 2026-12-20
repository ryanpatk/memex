import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckSquare, FileText, Globe, PenLine, Search, Star } from 'lucide-react';
import { IN_A_DECK_PATH, EVERYTHING_PATH, TO_READ_PATH, INBOX_PATH, SHOW_INBOX, LINK_PARAM, NOTE_PARAM, TASKS_PATH, TIMELINE_PATH, TYPE_PARAM, deckPath, timelineJotPath } from '../constants/modules';
import { useDeckData } from '../hooks/useDecks';
import { useDeckColor } from '../hooks/useDeckColor';
import { markDeckOpened } from '../data/writes';
import { openAll, openOne } from '../utils/openAll';
import { useAllNotes } from '../hooks/useNotes';
import { notices } from '../utils/notices';
import { useInboxSummary } from '../hooks/useJournal';
import { useProfiles } from '../hooks/useProfiles';
import { useAllTasks } from '../hooks/useTasks';
import { useAllSelfMessages } from '../hooks/useSelfMessages';
import { useAllLinks } from '../hooks/useLinks';
import {
  compileQuery,
  deckFollows,
  formatQueryWords,
  getHostname,
  authorHandle,
  getLinkTitle,
  linkCardTitle,
  postTitle,
  globalPins,
  hasOperators,
  jotSnippet,
  linkToItem,
  noteDisplayTitle,
  parseQueryText,
  searchJots,
  searchLinks,
  searchNotes,
  searchTasks,
  withoutWords,
} from '@memex/core';
import { openUrlInBackgroundTab } from '../utils/openUrlInBackgroundTab';
import { useStableList } from '../hooks/useStableKeyedList';

/*
 * ⌘/Ctrl K, on every signed-in page: a “Go to” palette over your decks, the
 * app's pages (Everything, Timeline, Decks, Tasks, the Inbox), pinned sites,
 * and, once you type two letters, everything you saved (core `search.ts`:
 * every word, any order, best match first): links (Enter opens the site in a
 * new tab, ⌘↵ its card), notes, tasks and jots (Enter opens the Timeline at
 * that jot, `?jot=<id>`). Links understand the same operators as the
 * Everything bar (core `query.ts`): site:, type:, deck:, -word, "exact
 * phrase", today, yesterday, last week, last month.
 * On a deck, Enter opens its page and ⌘↵ (Ctrl+↵) opens its tabs (a key
 * press counts as a click to the browser).
 * Type to narrow, ↑/↓ to move, Enter to go, Esc to close. On Everything,
 * “/” focuses the page's own search bar.
 */

interface Destination {
  key: string;
  label: string;
  to: string;
  icon: ReactNode;
  meta?: string;
  /** Extra words that should find it. */
  aliases?: string;
  /** A jot found by its words (listed under “Jots”). */
  jot?: boolean;
  /** The results come in groups: Decks, Links, Notes, Tasks, Jots, Go to, Pinned. */
  group?: 'deck' | 'link' | 'note' | 'task' | 'jot' | 'go' | 'pinned';
  /** A saved link: Enter opens `href`, ⌘↵ opens its card (`to`). */
  linkId?: string;
  /** A deck: ⌘↵ opens its tabs. */
  deckId?: string;
  /** Pinned sites open their URL instead of navigating. */
  href?: string;
}

const CARDS_GROUPS = [
  ['deck', 'Decks'],
  ['link', 'Links'],
  ['note', 'Notes'],
  ['task', 'Tasks'],
  ['jot', 'Jots'],
  ['go', 'Go to'],
  ['pinned', 'Pinned'],
] as const;

const jotDateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const jotYearFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const jotTimeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** “3:04 PM” today, “Oct 20” this year, “Oct 20, 2025” before. */
const jotWhen = (iso: string) => {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return jotTimeFmt.format(date);
  return (date.getFullYear() === now.getFullYear() ? jotDateFmt : jotYearFmt).format(date);
};

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const GoToPalette = () => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'k' || !(isMac ? event.metaKey : event.ctrlKey)) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!open) return null;
  const close = () => setOpen(false);
  return SHOW_INBOX ? <GoToDialogWithInbox onClose={close} /> : <GoToDialog onClose={close} inboxCount={null} />;
};

/** The palette with the Inbox and its count; only while the Inbox is shown (SHOW_INBOX), as the count reads everything. */
const GoToDialogWithInbox = ({ onClose }: { onClose: () => void }) => {
  const { inboxCount } = useInboxSummary();
  return <GoToDialog onClose={onClose} inboxCount={inboxCount} />;
};

/** ⌘K: a big field in a sheet, then the results in groups: Decks, what you saved, Go to (the pages) and Pinned sites. */
const GoToDialog = ({ onClose, inboxCount }: { onClose: () => void; /** Null while the Inbox is hidden: no entry. */ inboxCount: number | null }) => {
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<Element | null>(document.activeElement);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const { data: spaces } = useProfiles();
  const { data: tasks } = useAllTasks();
  const { data: jots } = useAllSelfMessages();
  const { data: links } = useAllLinks();
  const { data: notes } = useAllNotes();
  const { decks, countOf, linksOf, index } = useDeckData();
  const deckColor = useDeckColor();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    inputRef.current?.focus();
    const back = returnFocus.current;
    return () => {
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    };
  }, []);

  const rawResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (d: Destination) => !q || `${d.label} ${d.aliases ?? ''}`.toLowerCase().includes(q);
    const rank = (list: Destination[]) =>
      q ? [...list.filter((d) => d.label.toLowerCase().startsWith(q)), ...list.filter((d) => !d.label.toLowerCase().startsWith(q))] : list;
    const deckRows: Destination[] = decks.map((deck) => {
      const n = countOf(deck.id);
      return {
        key: `deck-${deck.id}`,
        label: deck.name,
        to: deckPath(deck.id),
        icon: <span className="mc-goto-dot" style={{ '--c': deckColor(deck) } as CSSProperties} aria-hidden="true" />,
        meta: `${n} card${n === 1 ? '' : 's'}`,
        aliases: `deck tabs ${deckFollows(deck) ? 'follows' : 'hand-picked'}`,
        group: 'deck',
        deckId: deck.id,
      };
    });
    const go: Destination[] = [
      { key: 'everything', label: 'Everything', to: EVERYTHING_PATH, icon: null, aliases: 'home cards library links notes search', group: 'go' },
      { key: 'timeline', label: 'Timeline', to: TIMELINE_PATH, icon: null, meta: 'J', aliases: 'journal jots today', group: 'go' },
      { key: 'decks', label: 'In a deck', to: IN_A_DECK_PATH, icon: null, aliases: 'decks tabs open all spaces filter', group: 'go' },
      { key: 'to-read', label: 'To-Read', to: TO_READ_PATH, icon: null, aliases: 'reading list read later queue', group: 'go' },
      { key: 'tasks', label: 'Tasks', to: TASKS_PATH, icon: null, aliases: 'todo to-do', group: 'go' },
      { key: 'tasks-everything', label: 'Tasks in Everything', to: `${EVERYTHING_PATH}?${TYPE_PARAM}=task`, icon: null, aliases: 'todo type:task', group: 'go' },
      ...(inboxCount === null
        ? []
        : [{ key: 'inbox', label: 'Inbox', to: INBOX_PATH, icon: null, meta: inboxCount > 0 ? String(inboxCount) : undefined, aliases: 'agents proposals file', group: 'go' } satisfies Destination]),
    ];
    const pinned: Destination[] = globalPins(links ?? []).map((link) => ({
      key: `pin-${link.id}`,
      label: getLinkTitle(link),
      to: link.url,
      href: link.url,
      icon: <Star />,
      aliases: link.url,
      group: 'pinned',
    }));
    const spaceName = new Map((spaces ?? []).map((space) => [space.id, space.name]));
    const found: Destination[] =
      q.length >= 2
        ? searchJots(jots ?? [], q).map((jot) => ({
            key: `jot-${jot.id}`,
            label: jotSnippet(jot.body, q, 72),
            to: timelineJotPath(jot.id),
            icon: <PenLine />,
            meta: jotWhen(jot.created_at),
            aliases: jot.profile_id ? spaceName.get(jot.profile_id) : undefined,
            jot: true,
            group: 'jot',
          }))
        : [];
    // Everything you saved, best match first (core search.ts; nothing under two letters)
    // Operators narrow the links first (the Everything bar's own: site:, type:, deck:, -word, "phrase", date words)
    const typed = parseQueryText(query);
    const words = formatQueryWords({ words: typed.words, phrases: [], exclude: [] });
    const narrowed = hasOperators(typed)
      ? (links ?? []).filter((link) => compileQuery(withoutWords(typed), { decksOf: index.decksOf, deckHas: index.deckHas, resolveDeck: index.resolveDeck })(linkToItem(link)))
      : null;
    const bestLinks = narrowed
      ? words.length >= 2
        ? searchLinks(narrowed, words, 8)
        : [...narrowed].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 8)
      : searchLinks(links ?? [], q, 6);
    const foundLinks: Destination[] = bestLinks.map((link) => ({
      key: `link-${link.id}`,
      // A post is found by its words, and says who wrote it
      label: linkCardTitle(link),
      to: `${EVERYTHING_PATH}?${LINK_PARAM}=${encodeURIComponent(link.id)}`,
      href: link.url,
      icon: <Globe />,
      meta: postTitle(link) && authorHandle(link) ? `@${authorHandle(link)}` : getHostname(link.url),
      group: 'link',
      linkId: link.id,
    }));
    const foundNotes: Destination[] = searchNotes(notes ?? [], q, 4).map((note) => ({
      key: `note-${note.id}`,
      label: noteDisplayTitle(note),
      to: `${EVERYTHING_PATH}?${NOTE_PARAM}=${encodeURIComponent(note.id)}`,
      icon: <FileText />,
      group: 'note',
    }));
    const foundTasks: Destination[] = searchTasks(tasks ?? [], q, 4).map((task) => ({
      key: `task-${task.id}`,
      label: task.title,
      to: task.is_done ? `${TASKS_PATH}?done=1` : TASKS_PATH,
      icon: <CheckSquare />,
      meta: task.is_done ? 'done' : undefined,
      group: 'task',
    }));
    return [
      ...rank(deckRows.filter(matches)),
      ...foundLinks,
      ...foundNotes,
      ...foundTasks,
      ...found,
      ...rank(go.filter(matches)),
      ...rank(pinned.filter(matches)),
    ];
  }, [countOf, deckColor, decks, inboxCount, index, jots, links, notes, query, spaces, tasks]);
  const results = useStableList(
    rawResults,
    (a, b) => a.key === b.key && a.label === b.label && a.meta === b.meta && a.to === b.to,
  );

  const current = Math.min(active, Math.max(results.length - 1, 0));

  const go = (destination: Destination | undefined) => {
    if (!destination) return;
    // A saved link: its site, in a new tab in front (a pinned site opens behind)
    if (destination.linkId && destination.href) {
      onClose();
      if (!openOne(destination.href)) navigate(destination.to);
      return;
    }
    if (destination.href) {
      openUrlInBackgroundTab(destination.href);
      onClose();
      return;
    }
    returnFocus.current = null;
    onClose();
    navigate(destination.to);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!results.length) return;
      setActive((current + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (event.key === 'Home' && results.length) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End' && results.length) {
      event.preventDefault();
      setActive(results.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const destination = results[current];
      // ⌘↵ on a deck: its tabs, from this key press
      if ((event.metaKey || event.ctrlKey) && destination?.deckId) {
        const deck = decks.find((d) => d.id === destination.deckId);
        if (!deck) return;
        onClose();
        openAll(linksOf(deck.id), { name: deck.name, say: notices.publish, onOpened: () => markDeckOpened(deck.id) });
        return;
      }
      // ⌘↵ on a saved link: its card in Everything
      if ((event.metaKey || event.ctrlKey) && destination?.linkId) {
        returnFocus.current = null;
        onClose();
        navigate(destination.to);
        return;
      }
      go(destination);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="mc-sheet mc-goto"
      aria-label="Go to"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="mc-field is-flat mc-goto-field">
        <span className="mc-field-glyph" aria-hidden="true">
          <Search />
        </span>
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search everything, or go to a deck…"
          aria-label="Go to"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results.length ? `${listId}-${results[current].key}` : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <kbd className="mc-kb">Esc</kbd>
      </div>
      <div className="mc-goto-list" role="listbox" id={listId} aria-label="Decks, links, notes, tasks, jots, pages and pinned sites">
        {results.length === 0 ? (
          <p className="mc-goto-empty mc-body">Nothing matches “{query.trim()}”.</p>
        ) : (
          results.map((destination, index) => {
            const label = CARDS_GROUPS.find(([group]) => group === destination.group)?.[1];
            const first = destination.group !== results[index - 1]?.group;
            return [
              first && label && (
                <div key={`label-${destination.group}`} className="mc-mhd" aria-hidden="true">
                  {label}
                </div>
              ),
              <div
                key={destination.key}
                id={`${listId}-${destination.key}`}
                role="option"
                aria-selected={index === current}
                aria-label={`${label ? `${label.replace(/s$/, '')}: ` : ''}${destination.label}${destination.meta ? `, ${destination.meta}` : ''}`}
                className={`mc-goto-row${index === current ? ' is-active' : ''}`}
                onMouseMove={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => go(destination)}
              >
                <span className="mc-goto-icon" aria-hidden="true">
                  {destination.icon}
                </span>
                <span className="mc-goto-text" translate={destination.group === 'deck' ? 'no' : undefined}>
                  {destination.label}
                </span>
                {destination.meta && <span className="mc-goto-meta">{destination.meta}</span>}
                {destination.deckId && index === current && (
                  <kbd className="mc-kb mc-goto-hint" aria-hidden="true">
                    {isMac ? '⌘' : 'Ctrl '}↵ tabs
                  </kbd>
                )}
                {destination.linkId && index === current && (
                  <kbd className="mc-kb mc-goto-hint" aria-hidden="true">
                    {isMac ? '⌘' : 'Ctrl '}↵ card
                  </kbd>
                )}
              </div>,
            ];
          })
        )}
      </div>
    </dialog>
  );
};

export default GoToPalette;
