import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { Pin, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { decksByRecent, itemKey, parseItemKey } from '@memex/core';
import { useAppStore } from '../../store';
import { useDeckData } from '../../hooks/useDecks';
import { useDeckColor } from '../../hooks/useDeckColor';
import { useFeedbackToast } from '../../hooks/useFeedbackToast';
import { usePins } from '../../hooks/usePins';
import { addToDeck, createDeck, deleteDeck, removeFromDeck } from '../../data/writes';
import { deckPath } from '../../constants/modules';
import { ITEM_DRAG_TYPE, parseDragKeys } from '../../utils/itemDrag';
import { cue } from '../../utils/sound';
import { FeedbackToast } from '../ui';
import SpacePill from './SpacePill';

type Target = string | 'new' | 'pin';

/** How many decks the tray offers: the ones opened last (A finds the rest). */
const TRAY_DECKS = 12;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The drop tray: the moment a card (or a selection, a row) starts moving, a
 * tray opens over the top of the page with the decks opened last as
 * full-size drop targets, plus “+ New deck” and the gold Pin. Only links go
 * in a deck, so the tray opens only when the drag carries one. It works at
 * any scroll position on every page, and folds away when the drag ends
 * (dropped, Esc, or let go elsewhere). Mounted once by MemexShell. Every
 * drop toasts with Undo.
 */
const DropTray = () => {
  const itemDrag = useAppStore((state) => state.itemDrag);
  const navigate = useNavigate();
  const { decks, index } = useDeckData();
  const colorOf = useDeckColor();
  const { toast, flash, dismiss, handleAnimationEnd } = useFeedbackToast();
  const { pin, unpin } = usePins(null);
  const recent = useMemo(() => decksByRecent(decks).slice(0, TRAY_DECKS), [decks]);
  const [over, setOver] = useState<Target | null>(null);

  const keys = itemDrag?.keys ?? [];
  const linkIds = keys.map((key) => parseItemKey(key)).filter((k) => k.type === 'link').map((k) => k.id);
  const open = linkIds.length > 0;

  useEffect(() => {
    if (!open) setOver(null);
  }, [open]);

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

  const target = (id: Target) => {
    const accepts = (event: DragEvent) => event.dataTransfer.types.includes(ITEM_DRAG_TYPE);
    const enter = (event: DragEvent) => {
      if (!accepts(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (over !== id) setOver(id);
    };
    return {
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
        const dropped = parseDragKeys(event.dataTransfer.getData(ITEM_DRAG_TYPE));
        if (!dropped.length) return;
        const ids = dropped.map((key) => parseItemKey(key)).filter((k) => k.type === 'link').map((k) => k.id);
        if (id === 'new') dropOnNew(ids);
        else if (id === 'pin') pinLinks(ids);
        else dropOnDeck(id, ids);
      },
    };
  };

  return (
    <>
      {open && (
        <div className="mc-tray" role="region" aria-label="Drop on a deck">
          <div className="mc-tray-head">
            <h2 className="mc-tray-title">Drop on a deck</h2>
            <span className="mc-tray-hint">Esc, or drop anywhere else, to cancel</span>
          </div>
          <div className="mc-tray-pills">
            {recent.map((deck) => (
              <SpacePill
                key={deck.id}
                name={deck.name}
                color={colorOf(deck) ?? undefined}
                target={over === deck.id ? 'over' : 'idle'}
                ariaLabel={`Add to ${deck.name}`}
                dropHandlers={target(deck.id)}
              />
            ))}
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
      {toast !== null && (
        <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />
      )}
    </>
  );
};

export default DropTray;
