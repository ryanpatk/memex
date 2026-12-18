import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import {
  cardPicture,
  compileQuery,
  deckFollows,
  decksByRecent,
  foldText,
  getHostname,
  relativeTime,
  searchWords,
  type Deck,
  type LinkWithTag,
  type QueryNames,
  type StreamItem,
} from '@memex/core';
import { DECKS_PATH, QUERY_PARAM, deckPath } from '../constants/modules';
import { useDeckData } from '../hooks/useDecks';
import { useDeckColor } from '../hooks/useDeckColor';
import { useProfiles } from '../hooks/useProfiles';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { usePhone } from '../hooks/usePhone';
import { useStableList } from '../hooks/useStableKeyedList';
import { addToDeck, createDeck, deleteDeck } from '../data/writes';
import { useDeviceDensity, useWorkMode } from '../utils/density';
import { openAll } from '../utils/openAll';
import { markDeckOpened } from '../data/writes';
import { ITEM_DRAG_TYPE, parseDragKeys } from '../utils/itemDrag';
import { cue } from '../utils/sound';
import { FeedbackToast } from '../components/ui';
import DeckView from '../components/decks/DeckView';

/*
 * Decks (docs/decks.md): the only way to organise. One list, the decks you
 * opened last first (then their own order), with a field that filters it by
 * name; no folders. Each deck is a small memory card: its name, the first
 * few icons, and a label strip in its colour that says `Follows “ramen”` or
 * `Hand-picked` and how many cards. On the left the list and + New deck, on
 * the right the chosen deck's page; on a phone they're pages of their own.
 */

const UNDO_WINDOW_MS = 6000;
const NO_MATCH = () => false;

interface DeckItemProps {
  deck: Deck;
  count: number;
  /** Its links in order: the first few show as icons */
  links: LinkWithTag[];
  /** `Follows “ramen”`, or nothing for a hand-picked deck */
  follows: string | null;
  color: string;
  current: boolean;
  href: string;
  onAdd: (deck: Deck, linkIds: string[]) => void;
}

const SHOWN_ICONS = 5;

/**
 * One deck in the list, as a small memory card: its name, the first few
 * links' icons, and the label strip in the deck's colour saying what it
 * follows. A link to its page, and a place to drop cards.
 */
const DeckItem = memo(({ deck, count, links, follows, color, current, href, onAdd }: DeckItemProps) => {
  const [over, setOver] = useState(false);
  const accepts = (event: DragEvent) => event.dataTransfer.types.includes(ITEM_DRAG_TYPE);
  const covers = links
    .map((link) => ({ id: link.id, pic: cardPicture(link) }))
    .filter((item): item is { id: string; pic: string } => Boolean(item.pic))
    .slice(0, 3);
  return (
    <li
      className={`mc-deck-item${current ? ' is-on' : ''}${over ? ' is-drop' : ''}`}
      style={{ '--c': color } as React.CSSProperties}
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        if (!accepts(event)) return;
        event.preventDefault();
        const ids = parseDragKeys(event.dataTransfer.getData(ITEM_DRAG_TYPE))
          .filter((key) => key.startsWith('link:'))
          .map((key) => key.slice(5));
        onAdd(deck, ids);
      }}
    >
      <Link to={href} className="mc-deck-item-link" aria-current={current ? 'page' : undefined}>
        <span className="mc-deck-item-body">
          {covers.length > 0 && (
            <span className="mc-deck-fan" aria-hidden="true">
              {covers.map(({ id, pic }) => (
                <img key={id} src={pic} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} />
              ))}
            </span>
          )}
          <span className="mc-deck-item-name">{deck.name}</span>
          {covers.length === 0 && (
            <span className="mc-deck-item-favs" aria-hidden="true">
              {links.slice(0, SHOWN_ICONS).map((link) => (
                <span key={link.id} className="mc-deck-item-fav">
                  {link.favicon_url ? <img src={link.favicon_url} alt="" width={16} height={16} loading="lazy" referrerPolicy="no-referrer" /> : getHostname(link.url).charAt(0).toUpperCase()}
                </span>
              ))}
              {links.length > SHOWN_ICONS && <span className="mc-deck-item-more">+{links.length - SHOWN_ICONS}</span>}
              {count === 0 && <span className="mc-deck-item-more">{follows ? 'Nothing matches yet' : 'No cards yet'}</span>}
            </span>
          )}
        </span>
        <span className="mc-lb">
          <span>{follows ?? 'Hand-picked'}</span>
          <i>
            {count} card{count === 1 ? '' : 's'}
            {deck.last_opened_at ? ` · ${relativeTime(deck.last_opened_at)}` : ''}
          </i>
        </span>
      </Link>
    </li>
  );
});

const DecksPage = () => {
  const { deckId } = useParams<{ deckId?: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const phone = usePhone();
  const { data: spaces } = useProfiles();
  const { decks, rows, items, index, countOf, linksOf, spacesOf, isPending } = useDeckData();
  const colorOf = useDeckColor();
  const { toast, flash, dismiss, handleAnimationEnd } = useFeedbackToast();
  const density = useDeviceDensity();
  const work = useWorkMode(density);
  const filter = params.get(QUERY_PARAM) ?? '';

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

  const visible = useMemo(() => decks.filter((deck) => !hidden.has(deck.id)), [decks, hidden]);
  // The order is taken when the page opens (or the decks change), not on
  // every open: opening a deck here mustn't make the list jump under you
  const orderKey = visible.map((deck) => deck.id).join(' ');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recent = useMemo(() => decksByRecent(visible).map((deck) => deck.id), [orderKey]);
  const rawListed = useMemo(() => {
    const byId = new Map(visible.map((deck) => [deck.id, deck]));
    const words = searchWords(filter);
    return recent
      .flatMap((id) => byId.get(id) ?? [])
      .filter((deck) => words.every((word) => foldText(deck.name).includes(word)));
  }, [filter, recent, visible]);
  const listed = useStableList(rawListed);

  const chosen = deckId ? visible.find((deck) => deck.id === deckId) : phone ? undefined : listed[0];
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

  const hrefFor = useCallback((deck: Deck) => `${deckPath(deck.id)}${filter ? `?${QUERY_PARAM}=${encodeURIComponent(filter)}` : ''}`, [filter]);

  const remove = useCallback(
    (deck: Deck) => {
      cue('dismiss');
      setHidden((prev) => new Set(prev).add(deck.id));
      const timer = setTimeout(() => {
        pending.current.delete(deck.id);
        deleteDeck(deck.id);
      }, UNDO_WINDOW_MS);
      pending.current.set(deck.id, timer);
      if (deckId === deck.id) navigate(DECKS_PATH, { replace: true });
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
    [deckId, dismiss, flash, navigate],
  );

  const newDeck = () => {
    const deck = createDeck({ name: 'New deck' });
    cue('confirm');
    navigate(deckPath(deck.id), { state: { rename: true } });
  };

  const addCards = useCallback(
    (deck: Deck, linkIds: string[]) => {
      if (!linkIds.length) {
        flash('Only links go in a deck.');
        return;
      }
      const added = addToDeck(deck.id, linkIds);
      if (added.length) cue('move');
      flash(added.length ? `Added ${added.length} to “${deck.name}”.` : 'Already in that deck.');
    },
    [flash],
  );

  // ⌘↵ (Ctrl+Enter) opens the chosen deck's tabs; a key press counts as a click to the browser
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
    document.title = chosen && deckId ? `${chosen.name} · Hypergarden` : 'Decks · Hypergarden';
  }, [chosen, deckId]);

  // Picking a deck brings the deck view to the top without moving the decks list
  const lastDeckIdRef = useRef<string | undefined>(deckId);
  useEffect(() => {
    if (lastDeckIdRef.current === deckId) return;
    lastDeckIdRef.current = deckId;
    const main = document.querySelector<HTMLElement>('.mc-shell-main');
    if (main && main.scrollTop > 0) main.scrollTop = 0;
  }, [deckId]);

  const showList = !phone || !deckId;
  // The deck once everything's in (its links too), so it takes the skeleton's place in one frame
  const showDeck = !isPending && Boolean(chosen) && (!phone || Boolean(deckId));
  const total = visible.length;

  return (
    <div className={`mc-page mc-decks-page mc-density-${density}${work ? ' is-work' : ''}`}>
      {showList && (
        <>
          <div className="mc-page-head mc-decks-head">
            <h1 className="mc-hero">
              <span>Decks</span>
              {!isPending && <sup aria-label={`${total} decks`}>{total}</sup>}
            </h1>
            <form className="mc-field mc-ev-field mc-decks-filter" role="search" onSubmit={(event) => event.preventDefault()}>
              <span className="mc-field-glyph" aria-hidden="true">
                <Search />
              </span>
              <label className="mc-sr-only" htmlFor="mc-decks-filter">
                Filter decks by name
              </label>
              <input
                id="mc-decks-filter"
                type="text"
                name="deck-filter"
                autoComplete="off"
                spellCheck={false}
                placeholder="Filter decks…"
                value={filter}
                onChange={(event) => {
                  const value = event.target.value;
                  setParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      if (value) next.set(QUERY_PARAM, value);
                      else next.delete(QUERY_PARAM);
                      return next;
                    },
                    { replace: true },
                  );
                }}
              />
            </form>
          </div>
        </>
      )}
      {/* A desktop keeps both columns while decks load, so nothing reflows when they arrive */}
      <div className={`mc-decks${(showDeck || (isPending && !phone)) && showList ? ' has-deck' : ''}`}>
        {showList && (
          <nav className="mc-deck-list" aria-label="Decks">
            {isPending ? (
              <ul className="mc-deck-items" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="mc-deck-item is-loading">
                    <span className="mc-sk" />
                  </li>
                ))}
              </ul>
            ) : listed.length === 0 ? (
              <p className="mc-body mc-deck-none">
                {filter ? `No deck is called “${filter}”.` : 'No decks yet. Search in Everything and press S to make one.'}
              </p>
            ) : (
              <ul
                className="mc-deck-items"
                onScroll={(event) => event.currentTarget.classList.toggle('is-scrolled', event.currentTarget.scrollTop > 2)}
              >
                {listed.map((deck) => (
                  <DeckItem
                    key={deck.id}
                    deck={deck}
                    count={countOf(deck.id)}
                    links={linksOf(deck.id)}
                    follows={deckFollows(deck, names)}
                    color={colorOf(deck)}
                    current={chosen?.id === deck.id}
                    href={hrefFor(deck)}
                    onAdd={addCards}
                  />
                ))}
              </ul>
            )}
            {/* After the list has loaded, so it never moves */}
            {!isPending && (
              <button type="button" className="mc-btn is-wide mc-deck-new" onClick={newDeck}>
                <Plus aria-hidden="true" /> New deck
              </button>
            )}
          </nav>
        )}
        {isPending && !phone && (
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
        {!isPending && !showDeck && !showList && <p className="mc-body mc-deck-none">This deck isn’t here any more.</p>}
      </div>
      {toast && <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />}
    </div>
  );
};

export default DecksPage;
