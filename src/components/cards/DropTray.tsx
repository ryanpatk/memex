import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Layers, Pin, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { decksByRecent, itemKey, parseItemKey } from '@memex/core';
import { useAppStore } from '../../store';
import { useDeckData } from '../../hooks/useDecks';
import { useDeckColor } from '../../hooks/useDeckColor';
import { useFeedbackToast } from '../../hooks/useFeedbackToast';
import { usePins } from '../../hooks/usePins';
import { addToDeck, createDeck, deleteDeck, removeFromDeck } from '../../data/writes';
import { deckPath } from '../../constants/modules';
import { ITEM_DRAG_TYPE, dropTrayLinkIds, parseDragKeys } from '../../utils/itemDrag';
import { cue } from '../../utils/sound';
import { FeedbackToast } from '../ui';
import DeckPicker from '../decks/DeckPicker';
import SpacePill from './SpacePill';

type Target = string | 'new' | 'pin' | 'all';

/** Show the searchable “All decks…” overflow target once there are many decks. */
const OVERFLOW_THRESHOLD = 12;
/** Edge band (px) inside the scrollable deck list that auto-scrolls while dragging. */
const AUTO_SCROLL_EDGE = 44;
const AUTO_SCROLL_MAX_PX = 10;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Event detail dispatched by touch pointer drags when released over a `[data-tray-target]` pill. */
export interface PointerTrayDropDetail {
  target: string;
  keys: string[];
}

export const POINTER_TRAY_DROP_EVENT = 'memex:tray-pointer-drop';
export const POINTER_TRAY_HOVER_EVENT = 'memex:tray-pointer-hover';

/**
 * The drop tray: the moment a card (or a selection, a row) starts moving, a
 * tray opens over the top of the page with every deck (most recently used
 * first) inside an auto-scrolling strip, plus pinned “+ New deck”, “Pin”, and
 * (when there are many decks) an “All decks…” overflow target that opens the
 * searchable picker. Only links go in a deck, so the tray opens only when the
 * drag carries one, and never while the Deck Builder is open (the builder is
 * the drop target then). Works for both desktop mouse drags and touch pointer
 * drags.
 */
const DropTray = () => {
  const itemDrag = useAppStore((state) => state.itemDrag);
  const builderShown = useAppStore((state) => state.deckBuilderShown);
  const navigate = useNavigate();
  const { decks, index } = useDeckData();
  const colorOf = useDeckColor();
  const { toast, flash, dismiss, handleAnimationEnd } = useFeedbackToast();
  const { pin, unpin } = usePins(null);
  const ordered = useMemo(() => decksByRecent(decks), [decks]);
  const [over, setOver] = useState<Target | null>(null);
  const [overflowPickIds, setOverflowPickIds] = useState<string[] | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollSpeedRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  const keys = itemDrag?.keys ?? [];
  // Shut while the Deck Builder is on screen: it's the drop target then
  const linkIds = dropTrayLinkIds(keys, builderShown);
  const open = linkIds.length > 0;
  const hasOverflow = ordered.length > OVERFLOW_THRESHOLD;

  const stopAutoScroll = useCallback(() => {
    scrollSpeedRef.current = 0;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const updateAutoScroll = useCallback((clientY: number) => {
    const el = scrollRef.current;
    if (!el || el.scrollHeight <= el.clientHeight + 1) {
      stopAutoScroll();
      return;
    }
    const rect = el.getBoundingClientRect();
    let speed = 0;
    if (clientY >= rect.top - 12 && clientY < rect.top + AUTO_SCROLL_EDGE) {
      const ratio = 1 - Math.max(0, clientY - rect.top) / AUTO_SCROLL_EDGE;
      speed = -Math.max(3, Math.round(ratio * AUTO_SCROLL_MAX_PX));
    } else if (clientY <= rect.bottom + 12 && clientY > rect.bottom - AUTO_SCROLL_EDGE) {
      const ratio = 1 - Math.max(0, rect.bottom - clientY) / AUTO_SCROLL_EDGE;
      speed = Math.max(3, Math.round(ratio * AUTO_SCROLL_MAX_PX));
    }
    scrollSpeedRef.current = speed;
    if (speed === 0) {
      stopAutoScroll();
      return;
    }
    if (rafRef.current === null) {
      const step = () => {
        const node = scrollRef.current;
        if (!node || scrollSpeedRef.current === 0) {
          rafRef.current = null;
          return;
        }
        node.scrollTop += scrollSpeedRef.current;
        rafRef.current = requestAnimationFrame(step);
      };
      rafRef.current = requestAnimationFrame(step);
    }
  }, [stopAutoScroll]);

  useEffect(() => {
    if (!open) {
      setOver(null);
      stopAutoScroll();
    }
  }, [open, stopAutoScroll]);

  useEffect(() => () => stopAutoScroll(), [stopAutoScroll]);

  const pinLinks = useCallback(
    (ids: string[]) => {
      const added = pin(ids);
      if (!added.length) {
        flash(ids.length === 1 ? 'Already pinned.' : 'Those are already pinned.');
        return;
      }
      cue('confirm');
      flash(added.length === 1 ? 'Pinned.' : `Pinned ${added.length} sites.`, {
        label: 'Undo',
        onClick: () => added.forEach((id) => unpin(id)),
      });
    },
    [flash, pin, unpin],
  );

  const dropOnDeck = useCallback(
    (deckId: string, ids: string[]) => {
      const deck = decks.find((d) => d.id === deckId);
      if (!deck || !ids.length) return;
      const added = addToDeck(deckId, ids.filter((id) => !index.deckHas(deckId, itemKey('link', id))));
      if (!added.length) {
        flash(ids.length === 1 ? `Already in “${deck.name}”.` : `Those are already in “${deck.name}”.`);
        return;
      }
      cue('move');
      flash(`Added ${plural(added.length, 'link')} to “${deck.name}”.`, {
        label: 'Undo',
        onClick: () => {
          removeFromDeck(deckId, added);
          dismiss();
        },
      });
    },
    [decks, dismiss, flash, index],
  );

  const dropOnNew = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      const deck = createDeck({ name: 'New deck' });
      const added = addToDeck(deck.id, ids);
      cue('confirm');
      flash(`Deck “${deck.name}” made · ${added.length}`, [
        { label: 'Open', onClick: () => navigate(deckPath(deck.id), { state: { rename: true } }) },
        {
          label: 'Undo',
          onClick: () => {
            deleteDeck(deck.id);
            dismiss();
          },
        },
      ]);
    },
    [dismiss, flash, navigate],
  );

  const handleDropAction = useCallback(
    (id: Target, ids: string[]) => {
      if (!ids.length) return;
      if (id === 'new') dropOnNew(ids);
      else if (id === 'pin') pinLinks(ids);
      else if (id === 'all') setOverflowPickIds(ids);
      else dropOnDeck(id, ids);
    },
    [dropOnDeck, dropOnNew, pinLinks],
  );

  // Touch pointer-drag hover & drop integration
  useEffect(() => {
    const onPointerHover = (event: Event) => {
      const detail = (event as CustomEvent<{ target: Target | null; clientY?: number }>).detail;
      setOver(detail?.target ?? null);
      if (typeof detail?.clientY === 'number') updateAutoScroll(detail.clientY);
      else stopAutoScroll();
    };
    const onPointerDrop = (event: Event) => {
      const detail = (event as CustomEvent<PointerTrayDropDetail>).detail;
      setOver(null);
      stopAutoScroll();
      if (!detail?.target || !detail.keys?.length) return;
      const ids = detail.keys.map((key) => parseItemKey(key)).filter((k) => k.type === 'link').map((k) => k.id);
      handleDropAction(detail.target, ids);
    };
    window.addEventListener(POINTER_TRAY_HOVER_EVENT, onPointerHover);
    window.addEventListener(POINTER_TRAY_DROP_EVENT, onPointerDrop);
    return () => {
      window.removeEventListener(POINTER_TRAY_HOVER_EVENT, onPointerHover);
      window.removeEventListener(POINTER_TRAY_DROP_EVENT, onPointerDrop);
    };
  }, [handleDropAction, stopAutoScroll, updateAutoScroll]);

  const target = (id: Target) => {
    const accepts = (event: DragEvent) => event.dataTransfer.types.includes(ITEM_DRAG_TYPE);
    const enter = (event: DragEvent) => {
      if (!accepts(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (over !== id) setOver(id);
    };
    return {
      'data-tray-target': id,
      onDragEnter: enter,
      onDragOver: enter,
      onDragLeave: (event: DragEvent) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setOver((current) => (current === id ? null : current));
      },
      onDrop: (event: DragEvent) => {
        if (!accepts(event)) return;
        event.preventDefault();
        setOver(null);
        stopAutoScroll();
        const dropped = parseDragKeys(event.dataTransfer.getData(ITEM_DRAG_TYPE));
        if (!dropped.length) return;
        const ids = dropped.map((key) => parseItemKey(key)).filter((k) => k.type === 'link').map((k) => k.id);
        handleDropAction(id, ids);
      },
    };
  };

  return (
    <>
      {open && (
        <div
          className="mc-tray"
          role="region"
          aria-label="Drop on a deck"
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
            event.preventDefault();
            updateAutoScroll(event.clientY);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) stopAutoScroll();
          }}
        >
          <div className="mc-tray-head">
            <h2 className="mc-tray-title">Drop on a deck</h2>
            <span className="mc-tray-hint">
              {hasOverflow ? `${ordered.length} decks · scroll or drop on All decks… · ` : ''}Esc, or drop anywhere else, to cancel
            </span>
          </div>
          <div ref={scrollRef} className="mc-tray-scroll">
            <div className="mc-tray-pills">
              {ordered.map((deck) => (
                <SpacePill
                  key={deck.id}
                  name={deck.name}
                  color={colorOf(deck) ?? undefined}
                  target={over === deck.id ? 'over' : 'idle'}
                  ariaLabel={`Add to ${deck.name}`}
                  dropHandlers={target(deck.id)}
                />
              ))}
            </div>
          </div>
          <div className="mc-tray-actions">
            {hasOverflow && (
              <button type="button" className={`mc-pill is-slot mc-tray-all${over === 'all' ? ' is-drop' : ''}`} tabIndex={-1} {...target('all')}>
                <Layers aria-hidden="true" /> All decks…
              </button>
            )}
            <button type="button" className={`mc-pill is-slot mc-tray-new${over === 'new' ? ' is-drop' : ''}`} tabIndex={-1} {...target('new')}>
              <Plus aria-hidden="true" /> New deck
            </button>
            <button type="button" className={`mc-pill mc-tray-pin${over === 'pin' ? ' is-drop' : ''}`} tabIndex={-1} {...target('pin')}>
              <span className="mc-tray-pin-disc" aria-hidden="true">
                <Pin />
              </span>
              Pin
            </button>
          </div>
        </div>
      )}
      <DeckPicker
        open={overflowPickIds !== null}
        onClose={() => setOverflowPickIds(null)}
        anchor={null}
        linkIds={overflowPickIds ?? []}
        flash={flash}
        dismiss={dismiss}
      />
      {toast !== null && (
        <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />
      )}
    </>
  );
};

export default DropTray;
