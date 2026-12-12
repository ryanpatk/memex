import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Copy, FolderInput, GripVertical, Link2, MoreHorizontal, Trash2, X } from 'lucide-react';
import {
  DENSITIES,
  DENSITY_LABELS,
  deckLinkTitle,
  deckPositionUpdates,
  getHostname,
  linksAsMarkdown,
  linksAsText,
  moveInDeck,
  normalizeDeckName,
  openableUrl,
  parseDeckLayout,
  relativeTime,
  type Deck,
  type DeckLink,
  type Density,
  type LinkWithTag,
  type Profile,
} from '@memex/core';
import { addToDeck, markDeckOpened, putBackInDeck, removeFromDeck, renameDeck, reorderDeck, updateDeck } from '../../data/writes';
import { useDensity, useDensityKeyTarget, useWorkMode } from '../../utils/density';
import { openAll, openOne } from '../../utils/openAll';
import { ITEM_DRAG_TYPE, parseDragKeys } from '../../utils/itemDrag';
import { cue } from '../../utils/sound';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import Menu from '../cards/Menu';
import { ToggleGroup } from '../cards/Controls';
import MoveDeckSheet from './MoveDeckSheet';
import ShareDeckSheet from './ShareDeckSheet';

/*
 * The deck page (docs/decks.md): the name (rename in place), Open N tabs,
 * and the links in the deck's order as rows: number, icon, title, host
 * (the saved date on hover). Enter or a click opens one. Reorder by drag or
 * Shift+↑/↓; remove with Undo. Its ••• has Copy links, Share link…, Move to
 * space… and Delete. The density switch here is this deck's own.
 */

const DECK_ROW_TYPE = 'application/x-memex-deck-row';
/** Shift+↑/↓ moves a row, Delete takes it out. */
const ROW_SHORTCUTS = ['Shift+ArrowUp', 'Shift+ArrowDown', 'Delete'].join(' ');
const savedDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

interface DeckViewProps {
  deck: Deck;
  links: LinkWithTag[];
  rows: DeckLink[];
  spaces: Profile[];
  colors: Map<string, string>;
  flash: (message: string, action?: ToastAction) => void;
  dismiss: () => void;
  onDelete: (deck: Deck) => void;
  /** Phones: back to the list. */
  backHref?: string;
  /** Start with the name being edited (a deck just made). */
  renameFirst?: boolean;
}

const DeckView = ({ deck, links, rows, spaces, colors, flash, dismiss, onDelete, backHref, renameFirst = false }: DeckViewProps) => {
  const own = parseDeckLayout(deck.layout).density ?? null;
  const density = useDensity(own);
  const work = useWorkMode(density);
  const [renaming, setRenaming] = useState(renameFirst);
  const [draft, setDraft] = useState(deck.name);
  const [shareOpen, setShareOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [cardsOver, setCardsOver] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const home = deck.space_id ? spaces.find((space) => space.id === deck.space_id) : undefined;
  const color = home ? colors.get(home.id) : undefined;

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
  const open = () => openAll(links, { name: deck.name, say: flash, onOpened: () => markDeckOpened(deck.id) });

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${what}.`);
    } catch {
      flash('Couldn’t copy. Your browser didn’t allow it.');
    }
  };

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= n) return;
    const order = moveInDeck(
      links.map((link) => link.id),
      from,
      to,
    );
    reorderDeck(deck.id, deckPositionUpdates(order, positions));
    cue('move');
  };

  const remove = (link: LinkWithTag) => {
    const position = positions.get(link.id) ?? n;
    removeFromDeck(deck.id, [link.id]);
    cue('dismiss');
    flash(`Took “${deckLinkTitle(link)}” out of the deck.`, {
      label: 'Undo',
      onClick: () => {
        putBackInDeck(deck.id, [{ link_id: link.id, position }]);
        cue('confirm');
        dismiss();
      },
    });
  };

  const focusRow = (index: number) =>
    requestAnimationFrame(() => listRef.current?.querySelectorAll<HTMLElement>('.mc-deck-row-link')[index]?.focus());

  const rowKeys = (event: KeyboardEvent<HTMLAnchorElement>, index: number, link: LinkWithTag) => {
    if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const to = index + (event.key === 'ArrowUp' ? -1 : 1);
      if (to < 0 || to >= n) return;
      move(index, to);
      focusRow(to);
    } else if (!event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      focusRow(Math.max(0, Math.min(n - 1, index + (event.key === 'ArrowUp' ? -1 : 1))));
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(link);
      focusRow(Math.min(index, n - 2));
    }
  };

  // Cards dragged in from elsewhere (Cards, a space's board) join the deck at the end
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
      className={`mc-deck mc-density-${density}${work ? ' is-work' : ''}${cardsOver ? ' is-drop' : ''}`}
      aria-labelledby={`deck-${deck.id}`}
      style={color ? ({ '--mc-deck-c': color, '--c': color } as React.CSSProperties) : undefined}
      {...cardDrop}
    >
      {backHref && (
        <Link to={backHref} className="mc-btn is-small is-quiet mc-deck-back">
          <ArrowLeft aria-hidden="true" /> Decks
        </Link>
      )}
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
            <h1 id={`deck-${deck.id}`} className="mc-deck-name">
              <button type="button" className="mc-deck-name-btn" onClick={() => setRenaming(true)} title="Rename">
                {deck.name}
              </button>
            </h1>
          )}
          <p className="mc-lab mc-deck-meta">
            <span>
              {n} link{n === 1 ? '' : 's'}
            </span>
            {deck.last_opened_at && <span>opened {relativeTime(deck.last_opened_at)}</span>}
          </p>
        </div>
        <div className="mc-deck-actions">
          <button type="button" className="mc-btn is-primary mc-deck-open" onClick={open} disabled={n === 0} aria-keyshortcuts="Meta+Enter">
            Open {n} tab{n === 1 ? '' : 's'}
          </button>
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
              { id: 'move', label: 'Move to space…', icon: <FolderInput />, onSelect: () => setMoveOpen(true) },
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

      {n === 0 ? (
        <p className="mc-body mc-deck-empty">No links yet. Select cards in Cards and choose Save as deck…, or drag cards here.</p>
      ) : (
        <ol ref={listRef} className="mc-deck-rows" aria-label={`Links in ${deck.name}, in order`}>
          {links.map((link, index) => {
            const title = deckLinkTitle(link);
            return (
              <li
                key={link.id}
                className={`mc-deck-row${dragId === link.id ? ' is-dragging' : ''}${dropAt === index ? ' is-drop-before' : ''}`}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(DECK_ROW_TYPE, link.id);
                  event.dataTransfer.effectAllowed = 'move';
                  setDragId(link.id);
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
                  const from = links.findIndex((l) => l.id === event.dataTransfer.getData(DECK_ROW_TYPE));
                  const at = dropAt ?? index;
                  setDropAt(null);
                  setDragId(null);
                  if (from >= 0) move(from, at > from ? at - 1 : at);
                }}
              >
                <span className="mc-deck-grip" aria-hidden="true">
                  <GripVertical />
                </span>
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
                  onKeyDown={(event) => rowKeys(event, index, link)}
                  aria-keyshortcuts={ROW_SHORTCUTS}
                  title={`Saved ${savedDate.format(new Date(link.created_at))}`}
                >
                  <span className="mc-deck-n" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="mc-deck-fav" aria-hidden="true">
                    {link.favicon_url ? <img src={link.favicon_url} alt="" width={20} height={20} loading="lazy" referrerPolicy="no-referrer" /> : getHostname(link.url).charAt(0).toUpperCase()}
                  </span>
                  <span className="mc-deck-text">
                    <span className="mc-deck-title">{title}</span>
                    <span className="mc-deck-host" translate="no">
                      {getHostname(link.url)}
                    </span>
                  </span>
                  <span className="mc-deck-date" aria-hidden="true">
                    {savedDate.format(new Date(link.created_at))}
                  </span>
                </a>
                <button type="button" className="mc-rb is-small mc-deck-remove" aria-label={`Take “${title}” out of the deck`} onClick={() => remove(link)}>
                  <X aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {/* The label strip, as on a card: the home space on its colour */}
      <p className={`mc-lb mc-deck-lb${home ? '' : ' is-unfiled'}`}>
        <span>{home ? home.name : 'Across spaces'}</span>
        <i>deck</i>
      </p>

      <ShareDeckSheet deck={deck} open={shareOpen} onClose={() => setShareOpen(false)} />
      <MoveDeckSheet
        deck={deck}
        spaces={spaces}
        colors={colors}
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        onMove={(spaceId) => {
          updateDeck(deck.id, { space_id: spaceId });
          setMoveOpen(false);
          const to = spaceId ? spaces.find((space) => space.id === spaceId)?.name : null;
          flash(to ? `Moved “${deck.name}” to ${to}.` : `“${deck.name}” is across spaces now.`);
        }}
      />
    </section>
  );
};

export default DeckView;
