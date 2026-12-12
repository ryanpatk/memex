import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import {
  ACROSS_SPACES,
  DENSITIES,
  DENSITY_LABELS,
  decksInSpace,
  getHostname,
  groupDecksBySpace,
  orderDecks,
  relativeTime,
  type Deck,
  type DeckGroup,
  type Density,
  type LinkWithTag,
} from '@memex/core';
import { DECKS_PATH, SPACE_PARAM, deckPath } from '../constants/modules';
import { useDeckData } from '../hooks/useDecks';
import { useProfiles } from '../hooks/useProfiles';
import { useSpaceColors } from '../hooks/useSpaceColors';
import { useAddToSpace } from '../hooks/useAddToSpace';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { usePhone } from '../hooks/usePhone';
import { addToDeck, createDeck, deleteDeck } from '../data/writes';
import { setDeviceDensity, useDeviceDensity, useWorkMode } from '../utils/density';
import { openAll } from '../utils/openAll';
import { markDeckOpened } from '../data/writes';
import { ITEM_DRAG_TYPE, parseDragKeys } from '../utils/itemDrag';
import { cue } from '../utils/sound';
import SpacePillRow from '../components/cards/SpacePillRow';
import { ToggleGroup } from '../components/cards/Controls';
import { FeedbackToast } from '../components/ui';
import DeckView from '../components/decks/DeckView';

/*
 * Decks (Milestone 1, docs/decks.md): where a desktop opens. The space pills
 * choose a space (All shows every deck, grouped by home space, the ones
 * without a home last under “Across spaces”); on the left that space's
 * decks (name, how many links, when last opened) and + New deck, on the
 * right the chosen deck's page. On a phone the list and a deck are pages of
 * their own. The chosen space is remembered on this device.
 */

const UNDO_WINDOW_MS = 6000;
const SPACE_KEY = 'memex.decks.space';

const rememberSpace = (spaceId: string | null) => {
  try {
    if (spaceId) localStorage.setItem(SPACE_KEY, spaceId);
    else localStorage.removeItem(SPACE_KEY);
  } catch {
    // Storage unavailable: Everything next time
  }
};
const rememberedSpace = () => {
  try {
    return localStorage.getItem(SPACE_KEY);
  } catch {
    return null;
  }
};

interface DeckItemProps {
  deck: Deck;
  count: number;
  /** Its links in order: the first few show as icons */
  links: LinkWithTag[];
  /** Its home space's name; none = across spaces */
  spaceName?: string;
  color?: string;
  current: boolean;
  href: string;
  onAdd: (deck: Deck, linkIds: string[]) => void;
}

const SHOWN_ICONS = 5;

/**
 * One deck in the list, as a small memory card: its name, the first few
 * links' icons, and the label strip naming its home space on that space's
 * colour. A link to its page, and a place to drop cards.
 */
const DeckItem = ({ deck, count, links, spaceName, color, current, href, onAdd }: DeckItemProps) => {
  const [over, setOver] = useState(false);
  const accepts = (event: DragEvent) => event.dataTransfer.types.includes(ITEM_DRAG_TYPE);
  return (
    <li
      className={`mc-deck-item${current ? ' is-on' : ''}${over ? ' is-drop' : ''}`}
      style={color ? ({ '--c': color } as React.CSSProperties) : undefined}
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
          <span className="mc-deck-item-name">{deck.name}</span>
          <span className="mc-deck-item-favs" aria-hidden="true">
            {links.slice(0, SHOWN_ICONS).map((link) => (
              <span key={link.id} className="mc-deck-item-fav">
                {link.favicon_url ? <img src={link.favicon_url} alt="" width={16} height={16} loading="lazy" referrerPolicy="no-referrer" /> : getHostname(link.url).charAt(0).toUpperCase()}
              </span>
            ))}
            {count > SHOWN_ICONS && <span className="mc-deck-item-more">+{count - SHOWN_ICONS}</span>}
            {count === 0 && <span className="mc-deck-item-more">No links yet</span>}
          </span>
        </span>
        <span className={`mc-lb${spaceName ? '' : ' is-unfiled'}`}>
          <span>{spaceName ?? ACROSS_SPACES}</span>
          <i>
            {count} link{count === 1 ? '' : 's'}
            {deck.last_opened_at ? ` · ${relativeTime(deck.last_opened_at)}` : ''}
          </i>
        </span>
      </Link>
    </li>
  );
};

const DecksPage = () => {
  const { deckId } = useParams<{ deckId?: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const phone = usePhone();
  const { data: spaces } = useProfiles();
  const colors = useSpaceColors();
  const { decks, rows, counts, linksOf, isPending } = useDeckData();
  const { toast, flash, dismiss, handleAnimationEnd } = useFeedbackToast();
  const addToSpace = useAddToSpace(flash);
  const density = useDeviceDensity();
  const work = useWorkMode(density);

  // The chosen space: the URL's, else the one this device last chose
  const asked = params.get(SPACE_PARAM);
  const spaceId = asked && (spaces ?? []).some((space) => space.id === asked) ? asked : null;
  useEffect(() => {
    if (asked !== null || deckId) return;
    const kept = rememberedSpace();
    if (kept) navigate(`${DECKS_PATH}?${SPACE_PARAM}=${encodeURIComponent(kept)}`, { replace: true });
  }, [asked, deckId, navigate]);
  useEffect(() => {
    if (spaces && (asked === null || spaceId)) rememberSpace(spaceId);
  }, [asked, spaceId, spaces]);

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
  const groups: DeckGroup[] = useMemo(
    () => (spaceId ? [{ space: (spaces ?? []).find((s) => s.id === spaceId) ?? null, decks: decksInSpace(visible, spaceId) }] : groupDecksBySpace(visible, spaces ?? [])),
    [spaceId, spaces, visible],
  );
  const listed = useMemo(() => groups.flatMap((group) => group.decks), [groups]);

  const chosen = deckId ? visible.find((deck) => deck.id === deckId) : phone ? undefined : listed[0];
  const renameFirst = Boolean((location.state as { rename?: boolean } | null)?.rename) && chosen?.id === deckId;

  const hrefFor = useCallback((deck: Deck) => deckPath(deck.id, spaceId), [spaceId]);

  const remove = useCallback(
    (deck: Deck) => {
      cue('dismiss');
      setHidden((prev) => new Set(prev).add(deck.id));
      const timer = setTimeout(() => {
        pending.current.delete(deck.id);
        deleteDeck(deck.id);
      }, UNDO_WINDOW_MS);
      pending.current.set(deck.id, timer);
      if (deckId === deck.id) navigate(`${DECKS_PATH}${spaceId ? `?${SPACE_PARAM}=${encodeURIComponent(spaceId)}` : ''}`, { replace: true });
      flash(`Deleted “${deck.name}”. Its links stay in Cards.`, {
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
    [deckId, dismiss, flash, navigate, spaceId],
  );

  const newDeck = () => {
    const deck = createDeck({ name: 'New deck', space_id: spaceId });
    cue('confirm');
    navigate(deckPath(deck.id, spaceId), { state: { rename: true } });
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
    document.title = chosen && deckId ? `${chosen.name} · memex` : 'Decks · memex';
  }, [chosen, deckId]);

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
            <ToggleGroup<Density>
              label="Density"
              value={density}
              options={DENSITIES.map((value) => ({ value, label: DENSITY_LABELS[value] }))}
              onChange={setDeviceDensity}
            />
          </div>
          <SpacePillRow
            spaces={spaces}
            colors={colors}
            selectedId={spaceId}
            allOn={!spaceId}
            hrefFor={(id) => (id ? `${DECKS_PATH}?${SPACE_PARAM}=${encodeURIComponent(id)}` : `${DECKS_PATH}?${SPACE_PARAM}=`)}
            onAdd={(id, keys) => addToSpace(id, keys)}
          />
        </>
      )}
      {/* A desktop keeps both columns while decks load, so nothing reflows when they arrive */}
      <div className={`mc-decks${(showDeck || (isPending && !phone)) && showList ? ' has-deck' : ''}`}>
        {showList && (
          <nav className="mc-deck-list" aria-label={spaceId ? 'Decks in this space' : 'All decks'}>
            {isPending ? (
              <ul className="mc-deck-items" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="mc-deck-item is-loading">
                    <span className="mc-sk" />
                  </li>
                ))}
              </ul>
            ) : listed.length === 0 ? (
              <p className="mc-body mc-deck-none">{spaceId ? 'No decks in this space yet.' : 'No decks yet. A deck is a set of links you open together.'}</p>
            ) : (
              groups.map((group) => (
                <section key={group.space?.id ?? 'across'} className="mc-deck-group" aria-label={group.space?.name ?? ACROSS_SPACES}>
                  <ul className="mc-deck-items">
                    {orderDecks(group.decks).map((deck) => (
                      <DeckItem
                        key={deck.id}
                        deck={deck}
                        count={counts.get(deck.id) ?? 0}
                        links={linksOf(deck.id)}
                        spaceName={deck.space_id ? (spaces ?? []).find((space) => space.id === deck.space_id)?.name : undefined}
                        color={deck.space_id ? colors.get(deck.space_id) : undefined}
                        current={chosen?.id === deck.id}
                        href={hrefFor(deck)}
                        onAdd={addCards}
                      />
                    ))}
                  </ul>
                </section>
              ))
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
        {showDeck && chosen && (
          <DeckView
            deck={chosen}
            links={linksOf(chosen.id)}
            rows={rows}
            spaces={spaces ?? []}
            colors={colors}
            flash={flash}
            dismiss={dismiss}
            onDelete={remove}
            backHref={phone ? `${DECKS_PATH}${spaceId ? `?${SPACE_PARAM}=${encodeURIComponent(spaceId)}` : ''}` : undefined}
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
