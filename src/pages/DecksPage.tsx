import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  compileQuery,
  type Deck,
  type LinkWithTag,
  type QueryNames,
  type StreamItem,
} from '@memex/core';
import { DECKS_PANE_PATH, SHOW_PARAM, parseShow, toggleShow } from '../constants/modules';
import { pageTitle } from '../constants/brand';
import { useDeckData } from '../hooks/useDecks';
import { useDeckColor } from '../hooks/useDeckColor';
import { useProfiles } from '../hooks/useProfiles';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { usePhone } from '../hooks/usePhone';
import { deleteDeck } from '../data/writes';
import { useDeviceDensity, useWorkMode } from '../utils/density';
import { openAll } from '../utils/openAll';
import { markDeckOpened } from '../data/writes';
import { cue } from '../utils/sound';
import { FeedbackToast } from '../components/ui';
import DeckView from '../components/decks/DeckView';
import DeckStrip from '../components/decks/DeckStrip';

/*
 * A deck's page (docs/decks.md), inside Hypergarden's one layout
 * (design/hypergarden/README.md): the deck strip on top when `?show=decks`
 * (the top bar's Decks toggle), the deck below it. There is no Decks page of
 * its own any more: `/decks` is Everything with the strip showing (the router
 * redirects), and a deck is a link from the strip.
 */

const UNDO_WINDOW_MS = 6000;
const NO_MATCH = () => false;

const DecksPage = () => {
  const { deckId } = useParams<{ deckId?: string }>();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const phone = usePhone();
  const { data: spaces } = useProfiles();
  const { decks, rows, items, index, linksOf, spacesOf, isPending } = useDeckData();
  const colorOf = useDeckColor();
  const { toast, flash, dismiss, handleAnimationEnd } = useFeedbackToast();
  const density = useDeviceDensity();
  const work = useWorkMode(density);
  const showParam = params.get(SHOW_PARAM);
  const stripShown = parseShow(showParam).includes('decks');
  const hideStrip = useCallback(
    () =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const show = toggleShow(next.get(SHOW_PARAM), 'decks', false);
          if (show) next.set(SHOW_PARAM, show);
          else next.delete(SHOW_PARAM);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  /** Names for a deck's words: a deck it follows, the space it was made from. */
  const names = useMemo<QueryNames>(
    () => ({
      deck: (value) => decks.find((deck) => deck.id === value)?.name,
      space: (id) => (spaces ?? []).find((space) => space.id === id)?.name,
    }),
    [decks, spaces],
  );

  // Deleting: gone at once, for good after the Undo window (leaving commits it)
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const pending = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = pending.current;
    return () => {
      timers.forEach((timer, id) => {
        clearTimeout(timer);
        deleteDeck(id);
      });
      timers.clear();
    };
  }, []);

  const chosen = deckId && !hidden.has(deckId) ? decks.find((deck) => deck.id === deckId) : undefined;
  const renameFirst = Boolean((location.state as { rename?: boolean } | null)?.rename) && chosen?.id === deckId;
  const contents = chosen ? index.contents(chosen.id) : null;
  const matchesRule = useMemo(
    () => (contents?.rule ? compileQuery(contents.rule, { spacesOf, decksOf: index.decksOf, deckHas: index.deckHas, resolveDeck: index.resolveDeck }) : (NO_MATCH as (item: StreamItem) => boolean)),
    [contents?.rule, index, spacesOf],
  );
  const linkById = useMemo(() => {
    const map = new Map<string, LinkWithTag>();
    items.forEach((item) => {
      if (item.type === 'link') map.set(item.id, item.link);
    });
    return (id: string) => map.get(id);
  }, [items]);

  const remove = useCallback(
    (deck: Deck) => {
      cue('dismiss');
      setHidden((prev) => new Set(prev).add(deck.id));
      const timer = setTimeout(() => {
        pending.current.delete(deck.id);
        deleteDeck(deck.id);
      }, UNDO_WINDOW_MS);
      pending.current.set(deck.id, timer);
      // Deleting the deck that's open: stay here, the strip showing, so the Undo (and the
      // timer it stops) live on; leaving would commit the delete at once
      if (deckId === deck.id)
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set(SHOW_PARAM, toggleShow(next.get(SHOW_PARAM), 'decks', true) ?? 'decks');
            return next;
          },
          { replace: true },
        );
      flash(`Deleted “${deck.name}”. Its cards stay in Everything.`, {
        label: 'Undo',
        onClick: () => {
          const waiting = pending.current.get(deck.id);
          if (!waiting) return;
          clearTimeout(waiting);
          pending.current.delete(deck.id);
          setHidden((prev) => {
            const next = new Set(prev);
            next.delete(deck.id);
            return next;
          });
          cue('confirm');
          dismiss();
        },
      });
    },
    [deckId, dismiss, flash, setParams],
  );

  // ⌘↵ (Ctrl+Enter) opens the deck's tabs; a key press counts as a click to the browser
  useEffect(() => {
    if (!chosen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"], dialog')) return;
      event.preventDefault();
      openAll(linksOf(chosen.id), { name: chosen.name, say: flash, onOpened: () => markDeckOpened(chosen.id) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chosen, flash, linksOf]);

  useEffect(() => {
    document.title = pageTitle(chosen?.name ?? 'Decks');
  }, [chosen]);

  // Picking another deck brings its page to the top
  const lastDeckIdRef = useRef<string | undefined>(deckId);
  useEffect(() => {
    if (lastDeckIdRef.current === deckId) return;
    lastDeckIdRef.current = deckId;
    const main = document.querySelector<HTMLElement>('.mc-shell-main');
    if (main && main.scrollTop > 0) main.scrollTop = 0;
  }, [deckId]);

  // No deck named: the strip in Everything is where the decks are
  if (!deckId) return <Navigate to={DECKS_PANE_PATH} replace />;

  // The deck once everything's in (its links too), so it takes the skeleton's place in one frame
  const showDeck = !isPending && Boolean(chosen);

  return (
    <div className={`mc-page mc-decks-page hg-deck-page mc-density-${density}${work ? ' is-work' : ''}`}>
      {stripShown && <DeckStrip currentId={deckId} flash={flash} onClose={hideStrip} hidden={hidden} />}
      <div className="mc-decks has-deck">
        {isPending && (
          <section className="mc-deck is-loading" aria-busy="true" aria-label="Loading the deck">
            <div className="mc-sk mc-shared-sk-title" />
            <ol className="mc-deck-rows">
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="mc-deck-row is-loading">
                  <span className="mc-sk" />
                </li>
              ))}
            </ol>
          </section>
        )}
        {showDeck && chosen && contents && (
          <DeckView
            key={chosen.id}
            deck={chosen}
            contents={contents}
            rows={rows}
            color={colorOf(chosen)}
            names={names}
            matchesRule={matchesRule}
            linkById={linkById}
            flash={flash}
            dismiss={dismiss}
            onDelete={remove}
            showBack={phone}
            renameFirst={renameFirst}
          />
        )}
        {!isPending && !showDeck && (
          <p className="mc-body mc-deck-none">
            {deckId && hidden.has(deckId) ? 'Deleted. Its cards are still in Everything; pick another deck above.' : 'This deck isn’t here any more. Its cards are still in Everything.'}
          </p>
        )}
      </div>
      {toast && <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />}
    </div>
  );
};

export default DecksPage;
