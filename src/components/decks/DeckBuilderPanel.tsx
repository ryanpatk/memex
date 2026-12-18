import { useCallback, useEffect, useMemo, useState, type CSSProperties, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Layers,
  Plus,
  X,
} from 'lucide-react';
import {
  cardPicture,
  deckLinkEntries,
  deckLinkTitle,
  decksByRecent,
  getHostname,
  itemKey,
  linksAsText,
  moveInDeck,
  parseItemKey,
  postTitle,
  type Deck,
  type DeckContents,
  type DeckLink,
  type LinkWithTag,
} from '@memex/core';
import { deckPath } from '../../constants/modules';
import { addToDeck, createDeck, hideInDeck, markDeckOpened, removeFromDeck, reorderDeck, unhideInDeck } from '../../data/writes';
import { ITEM_DRAG_TYPE, parseDragKeys } from '../../utils/itemDrag';
import { openAll } from '../../utils/openAll';
import { orderFilterDecks } from '../../utils/deckBuilder';
import { cue } from '../../utils/sound';
import { useEinkRefresh } from '../../utils/einkMotion';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import Menu, { type MenuEntry } from '../cards/Menu';

export const POINTER_BUILDER_DROP_EVENT = 'memex:builder-pointer-drop';
export const POINTER_BUILDER_HOVER_EVENT = 'memex:builder-pointer-hover';

interface DeckBuilderPanelProps {
  /** Render the compact bottom tray (phone) instead of the right-hand panel (desktop). */
  phone: boolean;
  decks: Deck[];
  activeDeck: Deck | null;
  contents: DeckContents | null;
  rows: DeckLink[];
  colorOf: (deck: Deck) => string;
  onSelectDeck: (deckId: string) => void;
  onClose: () => void;
  onOpenLink: (link: LinkWithTag) => void;
  flash: (message: string, action?: ToastAction | ToastAction[]) => void;
  dismiss: () => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Building-deck mode (desktop right-hand live panel; phone compact expandable
 * bottom tray). Shows the active deck's cards live while browsing Everything:
 * drop or click cards to add, remove with Undo, reorder hand-added links,
 * switch between all decks (searchable when >8), or create a new deck.
 * Layout dimensions live in CSS variables (src/styles/cards/builder.css) so
 * restyles can reskin it cleanly.
 */
const DeckBuilderPanel = ({
  phone,
  decks,
  activeDeck,
  contents,
  rows,
  colorOf,
  onSelectDeck,
  onClose,
  onOpenLink,
  flash,
  dismiss,
}: DeckBuilderPanelProps) => {
  const [expanded, setExpanded] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const deckSwitched = useEinkRefresh(activeDeck?.id ?? '');

  const recent = useMemo(() => decksByRecent(decks), [decks]);
  const orderedDecks = useMemo(
    () => orderFilterDecks(recent, activeDeck ? [activeDeck.id] : []),
    [activeDeck, recent],
  );
  const entries = useMemo(() => (contents ? deckLinkEntries(contents) : []), [contents]);
  const links = useMemo(() => entries.map((entry) => entry.item.link), [entries]);
  const activeColor = activeDeck ? colorOf(activeDeck) : 'var(--mc-pri)';

  const handPlacedIds = useMemo(
    () => entries.filter((entry) => entry.origin === 'added').map((entry) => entry.item.link.id),
    [entries],
  );
  const positions = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeDeck) return map;
    rows.forEach((row) => {
      if (row.deck_id === activeDeck.id && !row.hidden) map.set(row.link_id, row.position);
    });
    return map;
  }, [activeDeck, rows]);

  const addLinks = useCallback(
    (linkIds: string[]) => {
      if (!linkIds.length) {
        flash('Only links go in a deck.');
        return;
      }
      let target = activeDeck;
      if (!target) {
        target = createDeck({ name: 'New deck' });
        onSelectDeck(target.id);
      }
      const existing = new Set(links.map((l) => l.id));
      const fresh = linkIds.filter((id) => !existing.has(id));
      if (!fresh.length) {
        flash(linkIds.length === 1 ? `Already in “${target.name}”.` : `Those are already in “${target.name}”.`);
        return;
      }
      const added = addToDeck(target.id, fresh);
      cue('move');
      flash(`Added ${plural(added.length, 'link')} to “${target.name}”.`, {
        label: 'Undo',
        onClick: () => {
          removeFromDeck(target.id, added);
          dismiss();
        },
      });
    },
    [activeDeck, dismiss, flash, links, onSelectDeck],
  );

  const removeLink = useCallback(
    (link: LinkWithTag, origin: 'added' | 'rule') => {
      if (!activeDeck) return;
      cue('dismiss');
      if (origin === 'rule') {
        hideInDeck(activeDeck.id, [link.id]);
        flash(`Hidden from “${activeDeck.name}”.`, {
          label: 'Undo',
          onClick: () => {
            unhideInDeck(activeDeck.id, [link.id]);
            dismiss();
          },
        });
      } else {
        removeFromDeck(activeDeck.id, [link.id]);
        flash(`Removed from “${activeDeck.name}”.`, {
          label: 'Undo',
          onClick: () => {
            addToDeck(activeDeck.id, [link.id]);
            dismiss();
          },
        });
      }
    },
    [activeDeck, dismiss, flash],
  );

  const shiftLink = useCallback(
    (linkId: string, delta: -1 | 1) => {
      if (!activeDeck) return;
      const from = handPlacedIds.indexOf(linkId);
      const to = from + delta;
      if (from === -1 || to < 0 || to >= handPlacedIds.length) return;
      const next = moveInDeck(handPlacedIds, from, to);
      const changed = next
        .map((id, i) => ({ id, position: i + 1 }))
        .filter((row) => positions.get(row.id) !== row.position);
      if (!changed.length) return;
      cue('move');
      reorderDeck(activeDeck.id, changed);
    },
    [activeDeck, handPlacedIds, positions],
  );

  const handleNewDeck = useCallback(() => {
    const deck = createDeck({ name: 'New deck' });
    cue('confirm');
    onSelectDeck(deck.id);
    flash(`Deck “${deck.name}” created.`);
  }, [flash, onSelectDeck]);

  // Support touch pointer-drag drops onto the builder panel/tray
  useEffect(() => {
    const onPointerHover = (event: Event) => {
      const detail = (event as CustomEvent<{ over: boolean }>).detail;
      setDragOver(Boolean(detail?.over));
    };
    const onPointerDrop = (event: Event) => {
      const detail = (event as CustomEvent<{ keys: string[] }>).detail;
      setDragOver(false);
      if (!detail?.keys?.length) return;
      const ids = detail.keys.map((key) => parseItemKey(key)).filter((k) => k.type === 'link').map((k) => k.id);
      addLinks(ids);
    };
    window.addEventListener(POINTER_BUILDER_HOVER_EVENT, onPointerHover);
    window.addEventListener(POINTER_BUILDER_DROP_EVENT, onPointerDrop);
    return () => {
      window.removeEventListener(POINTER_BUILDER_HOVER_EVENT, onPointerHover);
      window.removeEventListener(POINTER_BUILDER_DROP_EVENT, onPointerDrop);
    };
  }, [addLinks]);

  const dropProps = {
    'data-builder-drop': '1',
    onDragEnter: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragOver(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (!dragOver) setDragOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setDragOver(false);
    },
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      setDragOver(false);
      const keys = parseDragKeys(event.dataTransfer.getData(ITEM_DRAG_TYPE));
      const ids = keys.map((key) => parseItemKey(key)).filter((k) => k.type === 'link').map((k) => k.id);
      addLinks(ids);
    },
  };

  const switcherEntries: MenuEntry[] = [
    ...orderedDecks.map((deck): MenuEntry => ({
      id: deck.id,
      label: deck.name,
      color: colorOf(deck),
      checked: activeDeck?.id === deck.id,
      onSelect: () => onSelectDeck(deck.id),
    })),
    ...(orderedDecks.length ? [{ kind: 'separator', id: 'sep-new' } as MenuEntry] : []),
    { id: 'new-deck', label: 'New deck', icon: <Plus />, onSelect: handleNewDeck },
  ];

  const listBody = (
    <div className="mc-builder-list" role="region" aria-label={activeDeck ? `${activeDeck.name} cards` : 'Deck cards'}>
      {entries.length === 0 ? (
        <div className="mc-builder-empty">
          <Layers aria-hidden="true" />
          <p>{activeDeck ? `No cards in “${activeDeck.name}” yet.` : 'Pick or create a deck to start building.'}</p>
          <span>Drag cards here or click + on any card to add it.</span>
        </div>
      ) : (
        <ol className="mc-builder-rows">
          {entries.map((entry) => {
            const link = entry.item.link;
            const title = postTitle(link) ?? deckLinkTitle(link);
            const pic = cardPicture(link);
            const host = getHostname(link.url);
            const handIndex = entry.origin === 'added' ? handPlacedIds.indexOf(link.id) : -1;
            const canUp = handIndex > 0;
            const canDown = handIndex !== -1 && handIndex < handPlacedIds.length - 1;
            return (
              <li key={itemKey('link', link.id)} className="mc-builder-row">
                <button
                  type="button"
                  className="mc-builder-row-main"
                  onClick={() => onOpenLink(link)}
                  title={title}
                >
                  <span className="mc-builder-thumb" aria-hidden="true">
                    {pic ? (
                      <img src={pic} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    ) : link.favicon_url ? (
                      <img className="is-fav" src={link.favicon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      host.charAt(0).toUpperCase()
                    )}
                  </span>
                  <span className="mc-builder-row-text">
                    <span className="mc-builder-row-title">{title}</span>
                    <span className="mc-builder-row-host">{host}</span>
                  </span>
                </button>
                <span className="mc-builder-row-actions">
                  {entry.origin === 'added' && handPlacedIds.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="mc-builder-icon"
                        disabled={!canUp}
                        aria-label={`Move ${title} up`}
                        title="Move up"
                        onClick={() => shiftLink(link.id, -1)}
                      >
                        <ArrowUp aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="mc-builder-icon"
                        disabled={!canDown}
                        aria-label={`Move ${title} down`}
                        title="Move down"
                        onClick={() => shiftLink(link.id, 1)}
                      >
                        <ArrowDown aria-hidden="true" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="mc-builder-icon is-remove"
                    aria-label={`Remove ${title} from ${activeDeck?.name ?? 'deck'}`}
                    title={entry.origin === 'rule' ? 'Hide from deck' : 'Remove from deck'}
                    onClick={() => removeLink(link, entry.origin)}
                  >
                    <X aria-hidden="true" />
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );

  if (phone) {
    const previewLinks = links.slice(-4);
    return (
      <aside
        className={`mc-builder-tray hg-eink-enter${expanded ? ' is-expanded' : ''}${dragOver ? ' is-drop' : ''}`}
        data-eink-refresh={deckSwitched ? 'true' : undefined}
        style={{ '--mc-builder-c': activeColor } as CSSProperties}
        aria-label="Building deck"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && expanded) {
            event.preventDefault();
            setExpanded(false);
          }
        }}
        {...dropProps}
      >
        <div className="mc-builder-tray-bar">
          <button
            type="button"
            className="mc-builder-tray-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <span className="mc-builder-dot" aria-hidden="true" />
            <span className="mc-builder-tray-name">{activeDeck?.name ?? 'Choose a deck'}</span>
            <span className="mc-builder-count">{links.length}</span>
            {!expanded && previewLinks.length > 0 && (
              <span className="mc-builder-tray-thumbs" aria-hidden="true">
                {previewLinks.map((link) => {
                  const pic = cardPicture(link);
                  return (
                    <span key={link.id} className="mc-builder-mini">
                      {pic ? (
                        <img src={pic} alt="" loading="lazy" referrerPolicy="no-referrer" />
                      ) : link.favicon_url ? (
                        <img className="is-fav" src={link.favicon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                      ) : (
                        getHostname(link.url).charAt(0).toUpperCase()
                      )}
                    </span>
                  );
                })}
              </span>
            )}
            <span className="mc-builder-chevron" aria-hidden="true">
              {expanded ? <ChevronDown /> : <ChevronUp />}
            </span>
          </button>
          <button type="button" className="mc-builder-close" aria-label="Close building deck" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>

        {expanded && (
          <div className="mc-builder-tray-body">
            <div className="mc-builder-tray-controls">
              <Menu
                label="Choose deck"
                align="start"
                searchable={decks.length > 8}
                searchPlaceholder="Filter decks…"
                entries={switcherEntries}
                trigger={(triggerProps) => (
                  <button {...triggerProps} type="button" className="mc-builder-pick-btn">
                    <span className="mc-builder-dot" aria-hidden="true" />
                    <span>{activeDeck?.name ?? 'Pick deck'}</span>
                    <ChevronDown aria-hidden="true" />
                  </button>
                )}
              />
              {activeDeck && (
                <Link to={deckPath(activeDeck.id)} className="mc-builder-open-link">
                  Open deck <ArrowUpRight aria-hidden="true" />
                </Link>
              )}
            </div>
            {listBody}
          </div>
        )}
      </aside>
    );
  }

  const copyDeckLinks = async () => {
    if (!links.length) return;
    try {
      await navigator.clipboard.writeText(linksAsText(links));
      cue('confirm');
      flash(`Copied ${plural(links.length, 'link')}.`);
    } catch {
      flash('Couldn’t copy. Your browser didn’t allow it.');
    }
  };

  return (
    <aside
      className={`mc-builder-panel hg-eink-enter${dragOver ? ' is-drop' : ''}`}
      data-eink-refresh={deckSwitched ? 'true' : undefined}
      style={{ '--mc-builder-c': activeColor } as CSSProperties}
      aria-label="Building deck"
      {...dropProps}
    >
      <div className="mc-builder-head">
        <div className="mc-builder-head-top">
          <Menu
            label="Choose deck"
            align="start"
            searchable={decks.length > 8}
            searchPlaceholder="Filter decks…"
            entries={switcherEntries}
            trigger={(triggerProps) => (
              <button {...triggerProps} type="button" className="mc-builder-pick-btn">
                <span className="mc-builder-dot" aria-hidden="true" />
                <span>{activeDeck?.name ?? 'Choose a deck'}</span>
                <ChevronDown aria-hidden="true" />
              </button>
            )}
          />
          <button type="button" className="mc-builder-close" aria-label="Close building deck" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="mc-builder-head-meta">
          <span className="mc-builder-sub">
            <strong>{links.length}</strong> {links.length === 1 ? 'card' : 'cards'} · click + or drop here
          </span>
          <div className="mc-builder-head-links">
            {activeDeck && links.length > 0 && (
              <>
                <button
                  type="button"
                  className="mc-builder-action is-primary"
                  onClick={() => openAll(links, { name: activeDeck.name, say: flash, onOpened: () => markDeckOpened(activeDeck.id) })}
                >
                  <ExternalLink aria-hidden="true" /> Open {links.length}
                </button>
                <button
                  type="button"
                  className="mc-builder-action"
                  aria-label={`Copy ${plural(links.length, 'link')}`}
                  title="Copy links"
                  onClick={() => void copyDeckLinks()}
                >
                  <Copy aria-hidden="true" />
                </button>
              </>
            )}
            {activeDeck && (
              <Link to={deckPath(activeDeck.id)} className="mc-builder-action">
                Deck <ArrowUpRight aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </div>
      {listBody}
    </aside>
  );
};

export default DeckBuilderPanel;
