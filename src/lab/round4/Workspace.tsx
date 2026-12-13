// Resolve the skin before the first layout pass, including the grid's scroll parent.
import '../boot';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Columns2, Grid2x2, Grid3x3, Layers, Pin } from 'lucide-react';
import MasonryLayout from '../../components/stream/MasonryLayout';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';
import { usePhone } from '../../hooks/usePhone';
import { CardSheet } from './CardSheet';
import { CardCell } from './Cell';
import { cards, decks, worstCards, worstDecks, type Card, type Deck } from './data';
import { DeckPane } from './DeckPane';
import { DeckTiles } from './DeckTiles';
import { SearchField } from './Field';
import { Brand, Chip, Segmented, Tabs, Toast } from './parts';
import { Share } from './Share';
import { count, focusSoon, tick, toggle, useInputKind, useKeydown, useNarrow, useToast, type Origin } from './util';

type Kind = 'all' | 'links' | 'jots';

/**
 * The Round 4 screens on made-up cards. The address says which screen
 * (everything, builder, decks, detail, share), so Back and a new tab work;
 * what is on the screen is local state. This route lives outside the
 * signed-in providers.
 */
export function Workspace() {
  const { view = 'everything' } = useParams();
  const [params] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const worst = params.get('data') === 'worst';
  const tiles = view === 'decks';
  const building = view === 'builder';
  const [cozy, setCozy] = useState(params.get('density') === 'cozy');
  const [library, setLibrary] = useState(worst ? worstCards : cards);
  const [groups, setGroups] = useState(worst ? worstDecks : decks);
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(params.get('tray') === 'open');
  const [sharing, setSharing] = useState(false);
  const [pinned, setPinned] = useState([worst ? 'w-1' : 'b-6']);
  const [pinsOnly, setPinsOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [detail, setDetail] = useState<{ card: Card; origin?: Origin } | undefined>(view === 'detail' ? { card: library[0] } : undefined);
  // The card a save just made: it drops in, and the + shows a check, for a moment
  const [fresh, setFresh] = useState('');
  const freshTimer = useRef(0);
  const phone = usePhone();
  const narrow = useNarrow();
  const page = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const builderKey = useRef<HTMLButtonElement>(null);
  const pinsKey = useRef<HTMLButtonElement>(null);
  const toaster = useToast();
  const { toast, announce, dismiss } = toaster;
  useInputKind();
  useKeyboardInset();
  useEffect(() => () => window.clearTimeout(freshTimer.current), []);

  const deck = groups[active];
  const name = sharing ? `${deck.name}, shared` : tiles ? 'Decks' : building ? `Building ${deck.name}` : 'Everything';
  useEffect(() => {
    document.title = `${name} · Round 4 · design lab · memex`;
  }, [name]);

  const contents = (group: Deck) => group.ids.flatMap((id) => library.find((card) => card.id === id) ?? []);
  const asked = query.trim();
  const matches = library.filter(
    (card) =>
      (!pinsOnly || pinned.includes(card.id)) &&
      (!building || card.url) &&
      (kind === 'all' || (kind === 'links' ? card.url : !card.url)) &&
      [card.title, card.site, card.note].join(' ').toLowerCase().includes(asked.toLowerCase()),
  );
  const byId = new Map(matches.map((card) => [card.id, card]));

  const go = (to: string) => navigate({ pathname: `/lab/round-4/${to}`, search });
  const top = () => page.current?.scrollTo(0, 0);
  const reset = () => {
    setQuery('');
    setKind('all');
    setPinsOnly(false);
  };
  const build = (index: number) => {
    top();
    setActive(index);
    setExpanded(false);
    reset();
    go('builder');
  };
  const leaveBuilder = () => {
    go('everything');
    focusSoon(() => builderKey.current);
  };
  const change = (index: number, card: Card) => {
    const group = groups[index];
    const before = group.ids;
    const had = before.includes(card.id);
    const put = (ids: string[]) => setGroups((now) => now.map((d, i) => (i === index ? { ...d, ids } : d)));
    // Preserve the tab order and the position of every existing row.
    put(had ? before.filter((id) => id !== card.id) : [...before, card.id]);
    if (!had) tick();
    // Taking a card out is the one change here you might not have meant
    announce(`${had ? 'Removed from' : 'Added to'} ${group.name}`, had ? { undo: () => put(before) } : undefined);
  };
  const pin = (card: Card) => {
    const on = !pinned.includes(card.id);
    setPinned(toggle(pinned, card.id));
    if (on) tick();
    announce(on ? 'Pinned' : 'Unpinned');
  };
  const save = () => {
    if (!asked) {
      field.current?.focus();
      return;
    }
    const card: Card = { id: crypto.randomUUID(), title: asked, when: 'Now' };
    if (/^https?:\/\//i.test(asked) && URL.canParse(asked)) {
      card.site = new URL(asked).hostname;
      card.url = asked;
    }
    const added = building && card.url ? active : -1;
    setLibrary((now) => [card, ...now]);
    if (added >= 0) setGroups((now) => now.map((d, i) => (i === added ? { ...d, ids: [...d.ids, card.id] } : d)));
    setFresh(card.id);
    window.clearTimeout(freshTimer.current);
    freshTimer.current = window.setTimeout(() => setFresh(''), 900);
    tick();
    // Enter also searches, so a save you did not mean hands the words back
    announce(added >= 0 ? `Saved and added to ${deck.name}` : 'Card saved', {
      undo: () => {
        setLibrary((now) => now.filter((kept) => kept.id !== card.id));
        setGroups((now) => now.map((d) => ({ ...d, ids: d.ids.filter((id) => id !== card.id) })));
        setQuery(asked);
      },
    });
    reset();
    field.current?.blur();
    top();
  };

  useKeydown((e) => {
    if (e.defaultPrevented || e.altKey || sharing || view === 'share') return;
    if (e.metaKey || e.ctrlKey) {
      // The toast's way back, from the keyboard
      if (e.key.toLowerCase() === 'z' && !e.shiftKey && toast.open && toast.action?.label === 'Undo' && !(e.target instanceof HTMLInputElement && e.target.value)) {
        e.preventDefault();
        toast.action.run();
        dismiss();
      }
      return;
    }
    if (e.target instanceof HTMLInputElement) {
      if (e.key === 'Escape') {
        setQuery('');
        e.target.blur();
      }
      return;
    }
    if (detail) {
      if (document.querySelector('[role=menu]')) return;
      if (e.key.toLowerCase() === 'p' && !e.repeat) pin(detail.card);
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (e.key === '/' && !tiles) {
      e.preventDefault();
      field.current?.focus();
    }
    if (e.key === 'Escape' && building) leaveBuilder();
  });

  if (view === 'share') return <Share />;
  if (sharing) {
    return (
      <Share
        deck={deck}
        items={contents(deck)}
        back={() => {
          setSharing(false);
          focusSoon(() => heading.current);
        }}
      />
    );
  }

  const notice = <Toast {...toaster} />;
  return (
    <main ref={page} className="r4-work" data-building={building}>
      <header className="r4-row r4-head">
        <Brand />
        <Tabs
          label="Pages"
          value={tiles ? 'decks' : 'everything'}
          onGo={reset}
          options={[
            { id: 'everything', name: 'Everything', icon: <Grid2x2 />, to: { pathname: '/lab/round-4/everything', search } },
            { id: 'decks', name: 'Decks', icon: <Layers />, to: { pathname: '/lab/round-4/decks', search } },
          ]}
        />
        {!tiles && (
          <button ref={builderKey} type="button" className="r4-btn is-soft r4-split" aria-pressed={building} onClick={() => (building ? go('everything') : build(active))}>
            <Columns2 />
            Builder
          </button>
        )}
        <button
          ref={pinsKey}
          type="button"
          className="r4-btn is-gold"
          aria-label="Pinned"
          aria-pressed={pinsOnly}
          onClick={() => {
            setPinsOnly(!pinsOnly);
            if (tiles) go('everything');
          }}
        >
          <Pin />
          <span>Pinned</span>
        </button>
      </header>
      {tiles ? (
        <DeckTiles decks={groups} contents={contents} build={build} />
      ) : (
        <div className="r4-panels">
          <section>
            <div className="r4-row r4-toolbar">
              <h1 ref={heading} tabIndex={-1}>
                Everything
              </h1>
              <SearchField
                query={query}
                setQuery={(next) => {
                  top();
                  setQuery(next);
                }}
                save={save}
                saved={Boolean(fresh)}
                field={field}
              />
              <span className="r4-count">{count(matches.length)}</span>
              <Segmented
                label="Density"
                value={cozy ? 'cozy' : 'compact'}
                options={[
                  { id: 'compact', name: 'Compact', icon: <Grid3x3 /> },
                  { id: 'cozy', name: 'Cozy', icon: <Grid2x2 /> },
                ]}
                onChange={(id) => setCozy(id === 'cozy')}
              />
            </div>
            {(!building || pinsOnly) && (
              <div className="r4-row r4-filter">
                {!building && (
                  <Segmented
                    label="Kind"
                    value={kind}
                    options={[
                      { id: 'all', name: 'All' },
                      { id: 'links', name: 'Links' },
                      { id: 'jots', name: 'Jots' },
                    ]}
                    onChange={setKind}
                  />
                )}
                {pinsOnly && (
                  <Chip
                    gold
                    icon={<Pin />}
                    removeLabel="Show every card, not only pinned ones"
                    onRemove={() => {
                      setPinsOnly(false);
                      focusSoon(() => pinsKey.current);
                    }}
                  >
                    Pinned
                  </Chip>
                )}
              </div>
            )}
            <MasonryLayout
              className={`r4-grid mc-density-${cozy ? 'cozy' : 'compact'}`}
              scrollKey={`r4-${view}-${cozy}-${kind}-${pinsOnly}`}
              minColumnWidth={cozy ? 300 : phone ? 152 : 200}
              items={matches.map((card) => ({ key: card.id }))}
              sizeToken={() => (cozy ? 'r4-cozy' : 'r4-compact')}
              estimateHeight={(key, width) => {
                const art = byId.get(key)?.art;
                return art ? (width - 12) / (cozy ? art.ratio : 1) + 110 : 110;
              }}
              renderItem={(key) => {
                const card = byId.get(key)!;
                const on = deck.ids.includes(card.id);
                return (
                  <CardCell
                    key={card.id}
                    card={card}
                    labels={groups.filter((group) => group.ids.includes(card.id))}
                    pinned={pinned.includes(card.id)}
                    fresh={fresh === card.id}
                    adding={building ? { deck, on, toggle: () => change(active, card) } : undefined}
                    open={(origin) => setDetail({ card, origin })}
                  />
                );
              }}
            />
            {!matches.length && (
              <div className="r4-empty">
                <b>{asked ? `No cards match “${asked}”` : pinsOnly ? 'Nothing pinned here yet' : 'No cards here'}</b>
                <p>{asked ? 'Press + to save it as a new card.' : pinsOnly ? 'Open a card and press Pin. It will wait for you here.' : 'Nothing matches these filters.'}</p>
                <button
                  type="button"
                  className="r4-btn is-soft"
                  onClick={() => {
                    reset();
                    focusSoon(() => heading.current);
                  }}
                >
                  {asked ? 'Clear search' : 'Show every card'}
                </button>
              </div>
            )}
          </section>
          {building && (
            <DeckPane
              deck={deck}
              cards={contents(deck)}
              expanded={expanded}
              setExpanded={setExpanded}
              narrow={narrow}
              open={(card, origin) => setDetail({ card, origin })}
              remove={(card) => change(active, card)}
              share={() => setSharing(true)}
              close={leaveBuilder}
            />
          )}
        </div>
      )}
      {!detail && notice}
      {detail && (
        <CardSheet
          card={detail.card}
          origin={detail.origin}
          decks={groups}
          pinned={pinned.includes(detail.card.id)}
          pin={() => pin(detail.card)}
          change={(index) => change(index, detail.card)}
          say={announce}
          toast={notice}
          close={() => {
            // A plain confirmation was read in the sheet; only a way back follows you out
            if (!toast.action) dismiss();
            setDetail(undefined);
          }}
        />
      )}
    </main>
  );
}
