import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckSquare, Columns2, Copy, EyeOff, GripVertical, Link2, MoreHorizontal, Snowflake, StickyNote, Trash2, Undo2, X } from 'lucide-react';
import {
  DENSITIES,
  DENSITY_LABELS,
  MC_SPACE_COLORS,
  defaultDeckDensity,
  deckLinkEntries,
  authorHandle,
  deckLinkTitle,
  postTitle,
  deckSummaryParts,
  noteDisplayTitle,
  getHostname,
  linksAsMarkdown,
  linksAsText,
  moveInDeck,
  normalizeDeckName,
  openableUrl,
  parseDeckLayout,
  relativeTime,
  type Deck,
  type DeckContents,
  type DeckEntry,
  type DeckLink,
  type Density,
  type LinkWithTag,
  type QueryNames,
  type StreamItem,
  itemSavedAt,
} from '@memex/core';
import { useScrollRailRows, type RailOrder } from '../cards/scrollRailFeed';
import { isChronological } from '../cards/scrollRailRules';
import { addToDeck, freezeDeck, hideInDeck, markDeckOpened, putBackInDeck, removeFromDeck, renameDeck, reorderDeck, setDeckRowHidden, unhideInDeck, updateDeck } from '../../data/writes';
import { EVERYTHING_PATH, LIBRARY_PATH, NOTE_PARAM } from '../../constants/modules';
import { usePhone } from '../../hooks/usePhone';
import { useDensity, useDensityKeyTarget, useWorkMode } from '../../utils/density';
import { openAll, openOne } from '../../utils/openAll';
import { ITEM_DRAG_TYPE, parseDragKeys } from '../../utils/itemDrag';
import { cue } from '../../utils/sound';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import Menu from '../cards/Menu';
import { ToggleGroup } from '../cards/Controls';
import ShareDeckSheet from './ShareDeckSheet';

/*
 * The deck page (docs/decks.md). One kind of deck: what its rule matches,
 * plus what was added by hand, minus what's hidden. The header says which in
 * plain words (`Follows “ramen” · 2 added · 1 hidden`, or `Hand-picked · 12
 * cards`), then Open N tabs and the cards in the deck's order as rows:
 * hand-placed ones first, then the rule's matches, newest first. Enter or a
 * click opens one. ✕ (or Backspace) hides a match (it stays in Everything)
 * and takes a hand-added card out, each with Undo. Dragging reorders the
 * hand-placed cards; dragging a match pins it among them. ••• has Copy,
 * Share link…, the colour, Freeze (a rule deck becomes a fixed set) and
 * Delete. The density switch here is this deck's own.
 */

const DECK_ROW_TYPE = 'application/x-memex-deck-row';
/** Shift+↑/↓ moves a row, Delete takes it out. */
const ROW_SHORTCUTS = ['Shift+ArrowUp', 'Shift+ArrowDown', 'Delete'].join(' ');
const savedDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

interface DeckViewProps {
  deck: Deck;
  /** What the deck shows right now (core evaluateDeck). */
  contents: DeckContents;
  rows: DeckLink[];
  /** The deck's colour (its own, else its space's, else neutral). */
  color: string;
  /** Names for the header's words (a deck a rule follows, a space). */
  names: QueryNames;
  /** Whether the deck's rule matches a card: taking out a hand-added match has to hide it. */
  matchesRule: (item: StreamItem) => boolean;
  /** Every link by id: the hidden ones' titles. */
  linkById: (id: string) => LinkWithTag | undefined;
  flash: (message: string, action?: ToastAction) => void;
  dismiss: () => void;
  onDelete: (deck: Deck) => void;
  /** Phones: a way back (to Decks or Everything, wherever you came from). */
  showBack?: boolean;
  /** Start with the name being edited (a deck just made). */
  renameFirst?: boolean;
}

const entryTitle = (entry: DeckEntry) =>
  entry.item.type === 'link' ? (postTitle(entry.item.link) ?? deckLinkTitle(entry.item.link)) : entry.item.type === 'note' ? noteDisplayTitle(entry.item.note) : entry.item.task.title;

/** Where “Details” in the Deck Builder came from, so Back returns to that exact view. */
export interface DeckDetailsState {
  from?: string;
}

/**
 * Back to Everything from a deck's details. Opened from Everything (the Deck
 * Builder's Details), it is the browser's Back, so the grid's filters and
 * scroll come back as they were; opened cold (a link, ⌘K) it goes to
 * Everything. A real link either way: ⌘-click opens Everything in a tab.
 */
export const DeckBackLink = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as DeckDetailsState | null)?.from;
  const to = from ? `${EVERYTHING_PATH}${from}` : EVERYTHING_PATH;
  return (
    <Link
      to={to}
      className="mc-btn is-small is-quiet mc-deck-back hg-eink"
      aria-label="Back to Everything"
      onClick={(event) => {
        if (!from || event.metaKey || event.ctrlKey || event.shiftKey || (window.history.state?.idx ?? 0) === 0) return;
        event.preventDefault();
        navigate(-1);
      }}
    >
      <ArrowLeft aria-hidden="true" /> Everything
    </Link>
  );
};

const DeckView = ({ deck, contents, rows, color, names, matchesRule, linkById, flash, dismiss, onDelete, showBack = false, renameFirst = false }: DeckViewProps) => {
  const phone = usePhone();
  const own = parseDeckLayout(deck.layout).density ?? defaultDeckDensity(phone);
  const density = useDensity(own);
  const work = useWorkMode(density);
  const [renaming, setRenaming] = useState(renameFirst);
  const [draft, setDraft] = useState(deck.name);
  const [shareOpen, setShareOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [cardsOver, setCardsOver] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const entries = contents.entries;
  const links = useMemo(() => deckLinkEntries(contents).map((entry) => entry.item.link), [contents]);
  const rule = contents.rule;

  // The scroll rail (ScrollRail) down a long deck: dated by when each card was
  // saved only while the deck runs in that order (a rule's matches, newest
  // first); hand-placed cards leading it make it a position rail
  const railOrder = useMemo<RailOrder>(() => {
    const times = entries.map((entry) => Date.parse(itemSavedAt(entry.item)));
    const dateAt = (index: number) => times[index] ?? NaN;
    return { count: entries.length, dateAt: isChronological(times.length, dateAt) ? dateAt : null };
  }, [entries]);
  useScrollRailRows(listRef, ':scope > li', railOrder);

  useEffect(() => {
    if (renaming) nameRef.current?.select();
  }, [renaming]);
  useEffect(() => {
    if (!renaming) setDraft(deck.name);
  }, [deck.name, renaming]);
  useEffect(() => {
    setRenaming(renameFirst);
  }, [deck.id, renameFirst]);

  const positions = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((row) => {
      if (row.deck_id === deck.id) map.set(row.link_id, row.position);
    });
    return map;
  }, [deck.id, rows]);

  const finishRename = () => {
    setRenaming(false);
    const name = normalizeDeckName(draft);
    if (name && name !== deck.name) renameDeck(deck.id, name);
    else setDraft(deck.name);
  };

  const n = links.length;
  const total = entries.length;
  const summary = deckSummaryParts(contents, names);
  const open = () => openAll(links, { name: deck.name, say: flash, onOpened: () => markDeckOpened(deck.id) });
  const openRef = useRef(open);
  openRef.current = open;

  // ⇧O opens the deck's tabs (what it shows now; more than 20 asks first)
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'o' || !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      openRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${what}.`);
    } catch {
      flash('Couldn’t copy. Your browser didn’t allow it.');
    }
  };

  /**
   * Moves a row. Only hand-placed cards have a place of their own, so the
   * new order is written for those; a match that's dragged is pinned (added
   * by hand) where it was dropped among them.
   */
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= total) return;
    const moved = entries[from];
    if (!moved || moved.item.type !== 'link') return flash('Only links can be placed by hand.');
    const order = moveInDeck(
      entries.map((entry) => entry.key),
      from,
      to,
    );
    const placed = new Set(entries.filter((entry) => entry.origin === 'added' && positions.has(entry.item.id)).map((entry) => entry.key));
    if (moved.origin === 'rule' || !positions.has(moved.item.id)) {
      addToDeck(deck.id, [moved.item.id]);
      placed.add(moved.key);
    }
    const ids = order.filter((key) => placed.has(key)).map((key) => key.slice(key.indexOf(':') + 1));
    reorderDeck(
      deck.id,
      ids.map((id, index) => ({ id, position: index + 1 })).filter(({ id, position }) => positions.get(id) !== position),
    );
    cue('move');
  };

  /** ✕ on a row: a match is hidden (it stays in Everything), a hand-added card is taken out. One Undo each. */
  const remove = (entry: DeckEntry) => {
    if (entry.item.type !== 'link') return flash('Notes and tasks follow the rule. Change the rule, or freeze the deck, to leave them out.');
    const link = entry.item.link;
    const title = deckLinkTitle(link);
    const position = positions.get(link.id);
    const undo = (back: () => void) => ({
      label: 'Undo',
      onClick: () => {
        back();
        cue('confirm');
        dismiss();
      },
    });
    cue('dismiss');
    if (position === undefined) {
      hideInDeck(deck.id, [link.id]);
      flash(`Hid “${title}” from this deck. It’s still in Everything.`, undo(() => unhideInDeck(deck.id, [link.id])));
    } else if (rule && matchesRule(entry.item)) {
      setDeckRowHidden(deck.id, link.id, true);
      flash(`Hid “${title}” from this deck. It’s still in Everything.`, undo(() => setDeckRowHidden(deck.id, link.id, false, position)));
    } else {
      removeFromDeck(deck.id, [link.id]);
      flash(`Took “${title}” out of the deck.`, undo(() => putBackInDeck(deck.id, [{ link_id: link.id, position }])));
    }
  };

  const unhide = (linkId: string) => {
    unhideInDeck(deck.id, [linkId]);
    cue('confirm');
    flash('Back in the deck.', {
      label: 'Undo',
      onClick: () => {
        hideInDeck(deck.id, [linkId]);
        dismiss();
      },
    });
  };

  const freeze = () => {
    const undo = freezeDeck(deck.id, contents);
    cue('confirm');
    flash(`“${deck.name}” is a fixed set of ${n} now. It no longer follows the search.`, {
      label: 'Undo',
      onClick: () => {
        undo();
        cue('confirm');
        dismiss();
      },
    });
  };

  const focusRow = (index: number) =>
    requestAnimationFrame(() => listRef.current?.querySelectorAll<HTMLElement>('.mc-deck-row-link')[index]?.focus());

  const rowKeys = (event: KeyboardEvent<HTMLElement>, index: number, entry: DeckEntry) => {
    if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const to = index + (event.key === 'ArrowUp' ? -1 : 1);
      if (to < 0 || to >= total) return;
      move(index, to);
      focusRow(to);
    } else if (!event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      focusRow(Math.max(0, Math.min(total - 1, index + (event.key === 'ArrowUp' ? -1 : 1))));
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(entry);
      focusRow(Math.min(index, total - 2));
    }
  };

  // Cards dragged in from Everything join the deck, added by hand
  const cardDrop = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setCardsOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setCardsOver(false);
    },
    onDrop: (event: DragEvent) => {
      setCardsOver(false);
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      const ids = parseDragKeys(event.dataTransfer.getData(ITEM_DRAG_TYPE))
        .filter((key) => key.startsWith('link:'))
        .map((key) => key.slice(5));
      const added = addToDeck(deck.id, ids);
      flash(added.length ? `Added ${added.length} to “${deck.name}”.` : ids.length ? 'Already in this deck.' : 'Only links go in a deck.');
      if (added.length) cue('move');
    },
  };

  const setDensity = (next: Density) => updateDeck(deck.id, { layout: { ...deck.layout, density: next } });
  // D changes this deck's density while it shows
  const layoutRef = useRef(deck.layout);
  layoutRef.current = deck.layout;
  const densityRef = useRef(density);
  densityRef.current = density;
  const keyTarget = useMemo(
    () => ({ get: () => densityRef.current, set: (next: Density) => updateDeck(deck.id, { layout: { ...layoutRef.current, density: next } }) }),
    [deck.id],
  );
  useDensityKeyTarget(keyTarget);

  return (
    <section
      className={`mc-deck hg-eink mc-density-${density}${work ? ' is-work' : ''}${cardsOver ? ' is-drop' : ''}`}
      aria-labelledby={`deck-${deck.id}`}
      style={{ '--mc-deck-c': color, '--c': color } as React.CSSProperties}
      {...cardDrop}
    >
      {showBack && <DeckBackLink />}
      <header className="mc-deck-head">
        <div className="mc-deck-titles">
          {renaming ? (
            <input
              ref={nameRef}
              id={`deck-${deck.id}`}
              className="mc-deck-name is-editing"
              aria-label="Deck name"
              value={draft}
              maxLength={80}
              autoComplete="off"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={finishRename}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  finishRename();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  setDraft(deck.name);
                  setRenaming(false);
                }
              }}
            />
          ) : (
            <h1 id={`deck-${deck.id}`} className="mc-deck-name" tabIndex={-1}>
              <button type="button" className="mc-deck-name-btn" onClick={() => setRenaming(true)} title="Rename">
                {deck.name}
              </button>
            </h1>
          )}
          <p className="mc-lab mc-deck-meta">
            {/* One line at any width: a long rule shortens, the counts always show */}
            <span className="mc-deck-summary" title={[summary.lead, ...summary.counts].join(' · ')}>
              <span className="mc-deck-summary-lead">{summary.lead}</span>
              {summary.counts.length > 0 && <span className="mc-deck-summary-counts">{` · ${summary.counts.join(' · ')}`}</span>}
            </span>
            {(rule || deck.last_opened_at) && (
              <span className="mc-deck-meta-line">
                {rule && (
                  <span className="mc-deck-total">
                    {total} card{total === 1 ? '' : 's'}
                  </span>
                )}
                {deck.last_opened_at && <span className="mc-deck-opened">opened {relativeTime(deck.last_opened_at)}</span>}
              </span>
            )}
          </p>
        </div>
        <div className="mc-deck-actions">
          <button type="button" className="mc-btn is-primary mc-deck-open" onClick={open} disabled={n === 0} aria-keyshortcuts="Meta+Enter">
            Open {n} tab{n === 1 ? '' : 's'}
          </button>
          <Link to={`${EVERYTHING_PATH}?view=grid&build=${encodeURIComponent(deck.id)}`} className="mc-btn mc-deck-add-cards">
            <Columns2 aria-hidden="true" />
            Add cards
          </Link>
          <ToggleGroup<Density>
            label="Density for this deck"
            value={density}
            options={DENSITIES.map((value) => ({ value, label: DENSITY_LABELS[value] }))}
            onChange={setDensity}
          />
          <Menu
            label="Deck actions"
            align="end"
            entries={[
              { id: 'copy', label: 'Copy links', icon: <Copy />, disabled: n === 0, onSelect: () => void copy(linksAsText(links), `${n} link${n === 1 ? '' : 's'}`) },
              { id: 'md', label: 'Copy as Markdown', icon: <Copy />, disabled: n === 0, onSelect: () => void copy(linksAsMarkdown(links), 'as Markdown') },
              { id: 'share', label: 'Share link…', icon: <Link2 />, onSelect: () => setShareOpen(true) },
              ...(rule
                ? [
                    { kind: 'separator' as const, id: 'sep-freeze' },
                    { kind: 'header' as const, id: 'freeze-why', label: 'Freeze keeps these cards and stops following the search' },
                    { id: 'freeze', label: `Freeze as a fixed set of ${n}`, icon: <Snowflake />, onSelect: freeze },
                  ]
                : []),
              { kind: 'separator', id: 'sep-colour' },
              { kind: 'header', id: 'colour', label: 'Colour' },
              ...MC_SPACE_COLORS.map((option) => ({
                id: `colour-${option.key}`,
                label: option.label,
                color: option.value,
                checked: deck.color === option.value,
                onSelect: () => updateDeck(deck.id, { color: option.value }),
              })),
              ...(deck.color ? [{ id: 'colour-none', label: 'No colour of its own', onSelect: () => updateDeck(deck.id, { color: null }) }] : []),
              { kind: 'separator', id: 'sep' },
              { id: 'delete', label: 'Delete deck', icon: <Trash2 />, danger: true, onSelect: () => onDelete(deck) },
            ]}
            trigger={(props) => (
              <button {...props} type="button" className="mc-rb" aria-label="Deck actions">
                <MoreHorizontal aria-hidden="true" />
              </button>
            )}
          />
        </div>
      </header>

      {total === 0 ? (
        <p className="mc-body mc-deck-empty">
          {rule ? 'Nothing matches yet. Cards that fit will show up here as you save them.' : 'No cards yet. Press A on a card in Everything, or drag cards here.'}
        </p>
      ) : (
        <ol ref={listRef} className="mc-deck-rows" aria-label={`Cards in ${deck.name}, in order`}>
          {entries.map((entry, index) => {
            const title = entryTitle(entry);
            const link = entry.item.type === 'link' ? entry.item.link : null;
            const hides = entry.origin === 'rule' || (link ? !positions.has(link.id) : true);
            const inner = (
              <>
                <span className="mc-deck-n" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="mc-deck-fav" aria-hidden="true">
                  {link ? (
                    link.favicon_url ? (
                      <img src={link.favicon_url} alt="" width={20} height={20} loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      getHostname(link.url).charAt(0).toUpperCase()
                    )
                  ) : entry.item.type === 'note' ? (
                    <StickyNote />
                  ) : (
                    <CheckSquare />
                  )}
                </span>
                <span className="mc-deck-text">
                  <span className="mc-deck-title">{title}</span>
                  <span className="mc-deck-host" translate={link ? 'no' : undefined}>
                    {link ? (postTitle(link) && authorHandle(link) ? `@${authorHandle(link)} · ${getHostname(link.url)}` : getHostname(link.url)) : entry.item.type}
                    {entry.origin === 'added' && rule ? ' · added' : ''}
                  </span>
                </span>
              </>
            );
            return (
              <li
                key={entry.key}
                className={`mc-deck-row${dragId === entry.key ? ' is-dragging' : ''}${dropAt === index ? ' is-drop-before' : ''}`}
                draggable={Boolean(link)}
                onDragStart={(event) => {
                  event.dataTransfer.setData(DECK_ROW_TYPE, entry.key);
                  event.dataTransfer.effectAllowed = 'move';
                  setDragId(entry.key);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDropAt(null);
                }}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(DECK_ROW_TYPE)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  setDropAt(event.clientY < rect.top + rect.height / 2 ? index : index + 1);
                }}
                onDrop={(event) => {
                  if (!event.dataTransfer.types.includes(DECK_ROW_TYPE)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const from = entries.findIndex((one) => one.key === event.dataTransfer.getData(DECK_ROW_TYPE));
                  const at = dropAt ?? index;
                  setDropAt(null);
                  setDragId(null);
                  if (from >= 0) move(from, at > from ? at - 1 : at);
                }}
              >
                <span className="mc-deck-grip" aria-hidden="true">
                  {link && <GripVertical />}
                </span>
                {link ? (
                  <a
                    className="mc-deck-row-link"
                    href={openableUrl(link.url) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => {
                      const safe = openableUrl(link.url);
                      // Only http(s) ever opens; anything else does nothing
                      if (!safe) return event.preventDefault();
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                      event.preventDefault();
                      if (!openOne(safe)) window.location.assign(safe);
                    }}
                    onKeyDown={(event) => rowKeys(event, index, entry)}
                    aria-keyshortcuts={ROW_SHORTCUTS}
                    title={`Saved ${savedDate.format(new Date(link.created_at))}`}
                  >
                    {inner}
                    <span className="mc-deck-date" aria-hidden="true">
                      {savedDate.format(new Date(link.created_at))}
                    </span>
                  </a>
                ) : entry.item.type === 'note' ? (
                  <Link className="mc-deck-row-link" to={`${LIBRARY_PATH}?${NOTE_PARAM}=${entry.item.id}`} onKeyDown={(event) => rowKeys(event, index, entry)}>
                    {inner}
                  </Link>
                ) : (
                  <span className="mc-deck-row-link is-plain" tabIndex={0} onKeyDown={(event) => rowKeys(event, index, entry)}>
                    {inner}
                  </span>
                )}
                {link && (
                  <button
                    type="button"
                    className="mc-rb is-small mc-deck-remove"
                    aria-label={hides ? `Hide “${title}” from this deck` : `Take “${title}” out of the deck`}
                    title={hides ? 'Hide from this deck' : 'Take out of the deck'}
                    onClick={() => remove(entry)}
                  >
                    {hides ? <EyeOff aria-hidden="true" /> : <X aria-hidden="true" />}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {contents.hiddenIds.length > 0 && (
        <div className="mc-deck-hidden">
          <button type="button" className="mc-btn is-small is-quiet" aria-expanded={showHidden} onClick={() => setShowHidden((shown) => !shown)}>
            <EyeOff aria-hidden="true" /> {contents.hiddenIds.length} hidden · {showHidden ? 'Hide the list' : 'Show'}
          </button>
          {showHidden && (
            <ul className="mc-deck-hidden-rows" aria-label="Hidden from this deck">
              {contents.hiddenIds.map((id) => {
                const link = linkById(id);
                const title = link ? deckLinkTitle(link) : 'A deleted link';
                return (
                  <li key={id} className="mc-deck-hidden-row">
                    <span className="mc-deck-title">{title}</span>
                    <button type="button" className="mc-btn is-small" onClick={() => unhide(id)} aria-label={`Put “${title}” back in the deck`}>
                      <Undo2 aria-hidden="true" /> Put back
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* The label strip, as on a card: what kind of deck, on its colour */}
      <p className="mc-lb mc-deck-lb">
        <span>{rule ? 'Follows a search' : 'Hand-picked'}</span>
        <i>deck</i>
      </p>

      <ShareDeckSheet deck={deck} open={shareOpen} onClose={() => setShareOpen(false)} />
    </section>
  );
};

export default DeckView;
