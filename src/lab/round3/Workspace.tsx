// Resolve the skin before the first layout pass, including the grid's scroll parent.
import '../boot';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Grid2x2,
  Layers,
  Link2,
  Pin,
  Plus,
  Search,
  Share2,
  StickyNote,
  X,
} from 'lucide-react';
import MasonryLayout from '../../components/stream/MasonryLayout';
import { usePhone } from '../../hooks/usePhone';
import MemoryCard from '../../components/cards/MemoryCard';
import Menu from '../../components/cards/Menu';
import Wordmark from '../../components/ui/Wordmark';
import { LAB_R2_SHARE_DECK } from '../data';
import { cards, decks, type Card, type Deck } from './fixtures';

const color = (deck: Deck) => `var(--x-deck-${deck.color})`;
const tint = (deck: Deck) => ({ '--c': color(deck) }) as CSSProperties;
const count = (n: number, noun = 'card') => `${n} ${noun}${n === 1 ? '' : 's'}`;
const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((key) => key !== id) : [id, ...ids]);
const brand = (
  <span className="mc-wm">
    <Wordmark />
  </span>
);

function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="r3-sheet"
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>{children}</div>
    </dialog>
  );
}

// The URLs are invented. Show the launch order locally without opening any sites.
function OpenTabs({ items }: { items: { title: string; site?: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="r3-launch" disabled={!items.length} onClick={() => setOpen(true)}>
        <ArrowUpRight />
        Open {count(items.length, 'tab')}
      </button>
      {open && (
        <Sheet title="Tab preview" close={() => setOpen(false)}>
          <div className="r3-row r3-back">
            <button onClick={() => setOpen(false)}>
              <ArrowLeft />
              Back
            </button>
            Tab preview
          </div>
          <p>These example sites stay closed in the design lab.</p>
          <div className="r3-order">
            {items.map((item, index) => (
              <div key={index}>
                <b>{index + 1}</b>
                <span>
                  {item.title}
                  <small>{item.site}</small>
                </span>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

function Share({ deck, items, back }: { deck?: Deck; items?: Card[]; back?: () => void }) {
  const [added, setAdded] = useState<string[]>(['sh-3']);
  const [saved, setSaved] = useState(false);
  const [visited, setVisited] = useState<string[]>(['sh-2']);
  const [copy, setCopy] = useState('Copy links');
  const links = items?.map((item) => ({ ...item, url: item.url!, site: item.site! })) ?? LAB_R2_SHARE_DECK.links;
  const copyLinks = async () => {
    try {
      await navigator.clipboard.writeText(links.map((link) => link.url).join('\n'));
      setCopy('Copied');
    } catch {
      setCopy('Copy blocked');
    }
  };
  return (
    <main className="r3-share" style={tint(deck ?? decks[0])}>
      <header className="r3-row">
        {back ? (
          <button onClick={back}>
            <ArrowLeft /> Back
          </button>
        ) : (
          brand
        )}
        <span className="r3-palette" aria-hidden="true">
          {decks.map((d) => (
            <i key={d.name} style={tint(d)} />
          ))}
        </span>
        <span>Shared deck</span>
      </header>
      <section>
        <div className="r3-row">
          <span className="r3-label">
            <Layers />
            {count(links.length, 'link')}
          </span>{' '}
          {LAB_R2_SHARE_DECK.curator} · {LAB_R2_SHARE_DECK.updated}
        </div>
        <h1>{deck?.name ?? LAB_R2_SHARE_DECK.name}</h1>
        {!deck && <p>{LAB_R2_SHARE_DECK.summary}</p>}
        <div className="r3-row r3-share-actions">
          <OpenTabs items={links} />
          <button className="r3-primary" aria-pressed={saved} onClick={() => setSaved(!saved)}>
            {saved ? <Check /> : <Plus />}
            {saved ? 'Deck saved' : 'Save deck'}
          </button>
          <button aria-label={copy} onClick={copyLinks}>
            <Copy />
            <span aria-live="polite">{copy}</span>
          </button>
        </div>
      </section>
      <ol>
        {links.map(({ id, title, url, favicon, site, note }, i) => (
          <li key={id}>
            <span>{String(i + 1).padStart(2, '0')}</span>
            <img width="18" height="18" src={favicon} alt="" />
            <div>
              <a
                href={url}
                className={visited.includes(id) ? 'visited' : ''}
                onClick={(e) => {
                  e.preventDefault();
                  setVisited([...visited, id]);
                }}
              >
                {title}
              </a>
              <small>{site}</small>
              {note && id !== 'sh-2' && <p>{note}</p>}
            </div>
            <button aria-label={`Save ${title}`} aria-pressed={added.includes(id)} onClick={() => setAdded(toggle(added, id))}>
              {added.includes(id) ? <Check /> : <Plus />}
            </button>
          </li>
        ))}
      </ol>
    </main>
  );
}

// Local presentation state only. This route lives outside the signed-in providers.
export function Workspace() {
  const { view } = useParams();
  const [params] = useSearchParams();
  const [cozy, setCozy] = useState(params.get('density') === 'cozy');
  const [library, setLibrary] = useState(cards);
  const [groups, setGroups] = useState(decks);
  const [active, setActive] = useState(0);
  const [building, setBuilding] = useState(view === 'builder');
  const [expanded, setExpanded] = useState(params.get('tray') === 'open');
  const [tiles, setTiles] = useState(view === 'decks');
  const [sharing, setSharing] = useState(false);
  const [pinned, setPinned] = useState(['b-6']);
  const phone = usePhone();
  const [pinsOnly, setPinsOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('All');
  const [detail, setDetail] = useState<Card | undefined>(view === 'detail' ? cards[0] : undefined);
  const [visited, setVisited] = useState<string[]>([]);
  const [feedback, setFeedback] = useState('');
  const timer = useRef<number>(0);
  const page = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const deck = groups[active];
  const contents = (group: Deck) => group.ids.map((id) => library.find((c) => c.id === id)!);
  const matches = library.filter(
    (c) =>
      (!pinsOnly || pinned.includes(c.id)) &&
      (!building || c.url) &&
      (kind === 'All' || (kind === 'Links' ? c.url : !c.url)) &&
      [c.title, c.site, c.note].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  const byId = new Map(matches.map((card) => [card.id, card]));
  const announce = (text: string) => {
    setFeedback(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFeedback(''), 1700);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const reset = () => {
    setQuery('');
    setKind('All');
    setPinsOnly(false);
  };
  const build = (index: number) => {
    page.current?.scrollTo(0, 0);
    setActive(index);
    setBuilding(true);
    setTiles(false);
    setExpanded(false);
    reset();
  };
  const change = (index: number, card: Card) => {
    const group = groups[index];
    setGroups(groups.map((d, i) => (i !== index ? d : { ...d, ids: toggle(d.ids, card.id) })));
    announce(`${group.ids.includes(card.id) ? 'Removed from' : 'Added to'} ${group.name}`);
  };
  const pin = (card: Card) => {
    setPinned(toggle(pinned, card.id));
    announce(pinned.includes(card.id) ? 'Unpinned' : 'Pinned');
  };
  const save = () => {
    const title = query.trim();
    if (!title) {
      field.current?.focus();
      return;
    }
    const card: Card = { id: crypto.randomUUID(), title, when: 'Now' };
    if (/^https?:\/\//i.test(title) && URL.canParse(title)) {
      card.site = new URL(title).hostname;
      card.url = title;
    }
    setLibrary([card, ...library]);
    if (building && card.url) change(active, card);
    else {
      setBuilding(false);
      announce('Card saved');
    }
    reset();
    field.current?.blur();
    page.current?.scrollTo(0, 0);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || sharing || view === 'share') return;
      if (e.target instanceof HTMLInputElement) {
        if (e.key === 'Escape') {
          setQuery('');
          e.target.blur();
        }
        return;
      }
      if (detail) {
        if (document.querySelector('[role=menu]')) return;
        if (e.key.toLowerCase() === 'p') pin(detail);
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (e.key === '/' && !tiles) {
        e.preventDefault();
        field.current?.focus();
      }
      if (e.key === 'Escape') {
        if (expanded) setExpanded(false);
        else setBuilding(false);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  if (view === 'share') return <Share />;
  if (sharing) return <Share deck={deck} items={contents(deck)} back={() => setSharing(false)} />;

  const membership = (card: Card) => groups.filter((d) => d.ids.includes(card.id));
  const renderCard = (card: Card) => {
    const included = deck.ids.includes(card.id);
    const labels = membership(card);
    const first = building && included ? deck : labels[0];
    return (
      <div key={card.id} className="r3-cell">
        <MemoryCard
          kind={card.art ? 'picture' : card.url ? 'link' : 'jot'}
          title={card.title}
          label={{ name: first?.name ?? null, color: first ? color(first) : null, extra: Math.max(0, labels.length - 1) }}
          meta={card.when}
          ariaLabel={card.title}
          pinned={pinned.includes(card.id)}
          onActivate={() => setDetail(card)}
          top={
            <>
              {card.art && <img className="mc-card-pic is-loaded" alt="" src={card.art.image} style={{ aspectRatio: card.art.ratio }} />}
              <span className="r3-source">
                {card.favicon ? <img alt="" src={card.favicon} /> : card.url ? <Link2 /> : <StickyNote />}
                {card.site ?? 'Jot'}
              </span>
            </>
          }
        />
        {building && (
          <button className="r3-add" aria-label={`${card.title} in ${deck.name}`} aria-pressed={included} onClick={() => change(active, card)}>
            {included ? <Check /> : <Plus />}
          </button>
        )}
      </div>
    );
  };
  const search = (
    <form
      className="r3-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label>
        <Search />
        <input
          type="text"
          aria-label="Search or save a card"
          ref={field}
          value={query}
          onChange={(e) => {
            page.current?.scrollTo(0, 0);
            setQuery(e.target.value);
          }}
          placeholder="Search or save a card…"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              field.current?.focus();
            }}
          >
            <X />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </label>
      <button className="mc-plus" aria-label="Save card">
        <Plus />
      </button>
    </form>
  );
  const toast = (
    <div role="status" className="r3-toast">
      {feedback && (
        <>
          <Check />
          {feedback}
        </>
      )}
    </div>
  );

  return (
    <main ref={page} className="r3-work" data-building={building}>
      <header className="r3-row r3-head">
        {brand}
        <nav className="r3-row" aria-label="Main">
          <button
            aria-pressed={!tiles}
            onClick={() => {
              setTiles(false);
              setBuilding(false);
              reset();
            }}
          >
            <Grid2x2 />
            Everything
          </button>
          <button
            aria-pressed={tiles}
            onClick={() => {
              setTiles(true);
              setBuilding(false);
              reset();
            }}
          >
            <Layers />
            Decks
          </button>
        </nav>
        {!tiles && (
          <button className="r3-split" aria-pressed={building} onClick={() => (building ? setBuilding(false) : build(active))}>
            <Columns2 />
            Builder
          </button>
        )}
        <button
          className="r3-gold"
          aria-label="Pinned"
          aria-pressed={pinsOnly}
          onClick={() => {
            setTiles(false);
            setPinsOnly(!pinsOnly);
          }}
        >
          <Pin />
          <span>Pinned</span>
        </button>
      </header>
      {tiles ? (
        <section className="r3-tiles">
          <h1>
            Decks <small>{groups.length}</small>
          </h1>
          <div>
            {groups.map((group, i) => (
              <article key={group.name} style={tint(group)}>
                <button onClick={() => build(i)} aria-label={`Edit ${group.name}`}>
                  <span className="r3-fan">
                    {contents(group)
                      .slice(0, 3)
                      .map((c) => c.art && <img key={c.id} src={c.art.image} alt="" />)}
                  </span>
                  <strong>{group.name}</strong>
                </button>
                <div className="r3-row">
                  <span>{count(group.ids.length)}</span>
                  <button onClick={() => build(i)}>
                    <Plus />
                    Add cards
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <div className="r3-panels">
          <section>
            <div className="r3-row r3-pane-head">
              <h1>Everything</h1>
              <span>{count(matches.length)}</span>
              <button onClick={() => setCozy(!cozy)}>
                <Grid2x2 />
                {cozy ? 'Cozy' : 'Compact'}
              </button>
            </div>
            {search}
            {!building && (
              <div className="r3-row r3-filter">
                {['All', 'Links', 'Jots'].map((k) => (
                  <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {k}
                  </button>
                ))}
              </div>
            )}
            <MasonryLayout
              className={`r3-grid mc-density-${cozy ? 'cozy' : 'compact'}`}
              scrollKey={`r3-${view}-${building}-${cozy}-${kind}-${pinsOnly}`}
              minColumnWidth={cozy ? 300 : phone ? 152 : 200}
              items={matches.map((card) => ({ key: card.id }))}
              sizeToken={() => (cozy ? 'r3-cozy' : 'r3-compact')}
              estimateHeight={(key, width) => {
                const art = byId.get(key)?.art;
                return art ? (width - 12) / (cozy ? art.ratio : 1) + 110 : 110;
              }}
              renderItem={(key) => renderCard(byId.get(key)!)}
            />
            {!matches.length && (
              <p className="r3-empty">
                {query.trim() ? 'No matches. Press + to save this card.' : 'No matching cards.'} <button onClick={reset}>Clear filters</button>
              </p>
            )}
          </section>
          {building && (
            <aside style={tint(deck)} data-expanded={expanded}>
              <div className="r3-row r3-pane-head">
                <span className="r3-label">
                  <Layers />
                  {deck.name}
                </span>
                <span aria-live="polite">{count(deck.ids.length)}</span>
                <button className="r3-expand" aria-label="Deck tray" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                  {expanded ? <ChevronDown /> : <ChevronUp />}
                </button>
                <button aria-label="Close builder" onClick={() => setBuilding(false)}>
                  <X />
                </button>
              </div>
              <div className="r3-tray">
                <div className="r3-row">
                  <span className="r3-dot" />
                  Hand-picked
                  <OpenTabs items={contents(deck)} />
                  <button aria-label="Share" onClick={() => setSharing(true)} disabled={!deck.ids.length}>
                    <Share2 />
                    <span>Share</span>
                  </button>
                </div>
                <ol>
                  {contents(deck).map((c, i) => (
                    <li key={c.id}>
                      <span>{i + 1}</span>
                      <button onClick={() => setDetail(c)}>
                        {c.art && <img alt="" src={c.art.image} />}
                        <span>
                          {c.title}
                          <small>{c.site}</small>
                        </span>
                      </button>
                      <button aria-label={`Remove ${c.title}`} onClick={() => change(active, c)}>
                        <X />
                      </button>
                    </li>
                  ))}
                </ol>
                {!deck.ids.length && <p>Use + on a card to add it here.</p>}
                <footer>
                  <kbd>/</kbd> Search <kbd>Esc</kbd> Close
                </footer>
              </div>
            </aside>
          )}
        </div>
      )}
      {!detail && toast}
      {detail && (
        <Sheet title={detail.title} close={() => setDetail(undefined)}>
          <div className="r3-row r3-back">
            <button onClick={() => setDetail(undefined)}>
              <ArrowLeft />
              Back
            </button>
            <span>Saved {detail.when === 'Now' ? 'just now' : detail.when.match(/^[0-9]+[hd]$/) ? detail.when + ' ago' : detail.when}</span>
            <button className="r3-gold" aria-label="Pin card" aria-pressed={pinned.includes(detail.id)} onClick={() => pin(detail)}>
              <Pin />
              <kbd>P</kbd>
            </button>
          </div>
          {detail.art && <img className="r3-hero" src={detail.art.image} style={{ aspectRatio: detail.art.ratio }} alt="" />}
          <h1>{detail.title}</h1>
          {detail.url && (
            <a
              href={detail.url}
              className={visited.includes(detail.id) ? 'visited' : ''}
              onClick={(e) => {
                e.preventDefault();
                setVisited([...visited, detail.id]);
                announce('Example link');
              }}
            >
              {detail.favicon && <img alt="" src={detail.favicon} />}
              {detail.url.replace(/^https?:\/\//, '')}
              <ArrowUpRight />
            </a>
          )}
          {detail.note && <p className="r3-note">{detail.note}</p>}
          {detail.url && (
            <div className="r3-members">
              <div className="r3-row">
                <b>Decks</b>
                <Menu
                  label="Add to deck"
                  entries={groups.map((d, i) => ({
                    id: d.name,
                    label: d.name,
                    color: color(d),
                    checked: d.ids.includes(detail.id),
                    onSelect: () => change(i, detail),
                  }))}
                  trigger={(props) => (
                    <button {...props} className="r3-primary">
                      <Plus />
                      Add to deck
                    </button>
                  )}
                />
              </div>
              <div className="r3-row">
                {membership(detail).map((d) => (
                  <span className="r3-label" style={tint(d)} key={d.name}>
                    <Layers />
                    {d.name}
                  </span>
                ))}
              </div>
            </div>
          )}
          {toast}
        </Sheet>
      )}
    </main>
  );
}
