import { useState, type CSSProperties } from 'react';
import { ArrowLeft, Check, Columns2, Copy, ExternalLink, Pin, Plus, Search, Share2, X } from 'lucide-react';
import { useParams } from 'react-router-dom';
import Wordmark from '../components/ui/Wordmark';
import { LAB_R2_BUILDER_ITEMS, LAB_R2_DETAIL_ITEM, LAB_R2_SHARE_DECK } from './data';

/*
 * Round 2 lab-only mocks (design/explorations/round-2/RATIONALE.md).
 * All data is invented fixture data from src/lab/data.ts.
 *
 * Routes (dev + VITE_MEMEX_FIXTURES only):
 *   /lab/round-2/share   — Raw-hyperlink public Share page (ref 11)
 *   /lab/round-2/builder — Optional 2-panel deck builder on desktop; phone fallback (ref 2)
 *   /lab/round-2/detail  — Sharp Card Detail view with big image & tight metadata (ref 9)
 */

const PALETTE = ['#ff5a6f', '#ff9f2e', '#ffc928', '#2fbf71', '#00b8f0', '#5077ff', '#b38cfd', '#ff8fc8'];

/** a. Public Share page in raw HTML hyperlink style (ref 11). */
export const RawHyperlinkShareMock = () => {
  const [savedDeck, setSavedDeck] = useState(false);
  const [addedIds, setAddedIds] = useState<string[]>(['sh-3']);
  const [copied, setCopied] = useState(false);

  const toggleLink = (id: string) => {
    setAddedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  return (
    <div className="r2-viewport">
      <header className="r2-share-top">
        <div className="r2-share-brand">
          <a href="#top" className="mc-wm" aria-label="memex" onClick={(e) => e.preventDefault()}>
            <Wordmark />
          </a>
          <span className="r2-palette-squares" aria-hidden="true">
            {PALETTE.map((hex) => (
              <i key={hex} style={{ background: hex }} />
            ))}
          </span>
        </div>
        <span className="r2-share-tag">Shared deck · {LAB_R2_SHARE_DECK.links.length} links</span>
      </header>

      <main className="r2-share-wrap">
        <section className="r2-share-head">
          <div className="r2-share-kicker">
            <span className="r2-swatch" style={{ background: LAB_R2_SHARE_DECK.color }} aria-hidden="true" />
            <span>
              Curated by {LAB_R2_SHARE_DECK.curator} · Updated {LAB_R2_SHARE_DECK.updated}
            </span>
          </div>
          <h1 className="r2-share-title">{LAB_R2_SHARE_DECK.name}</h1>
          <p className="r2-share-sub">{LAB_R2_SHARE_DECK.summary}</p>
          <div className="r2-share-actions">
            <button
              type="button"
              className={`r2-btn ${savedDeck ? 'is-saved' : 'is-primary'}`}
              onClick={() => setSavedDeck((v) => !v)}
            >
              {savedDeck ? <Check size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
              {savedDeck ? 'Saved whole deck' : 'Save whole deck'}
            </button>
            <button type="button" className="r2-btn" onClick={() => undefined}>
              <ExternalLink size={15} aria-hidden="true" />
              Open {LAB_R2_SHARE_DECK.links.length} tabs
            </button>
            <button
              type="button"
              className="r2-btn"
              onClick={() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
            >
              <Copy size={15} aria-hidden="true" />
              {copied ? 'Copied links' : 'Copy links'}
            </button>
          </div>
        </section>

        <ol className="r2-share-list" aria-label="Shared links">
          {LAB_R2_SHARE_DECK.links.map((link, index) => {
            const added = addedIds.includes(link.id);
            return (
              <li key={link.id} className="r2-share-item">
                <span className="r2-share-num">{String(index + 1).padStart(2, '0')}</span>
                <span className="r2-fav" aria-hidden="true">
                  <img src={link.favicon} alt="" width={16} height={16} />
                </span>
                <div className="r2-share-main">
                  <a
                    href={link.url}
                    className={`r2-raw-link${link.visited ? ' is-visited' : ''}`}
                    onClick={(e) => e.preventDefault()}
                  >
                    {link.title}
                  </a>
                  <div className="r2-share-url">
                    <strong>{link.site}</strong>
                    {link.path}
                  </div>
                  {link.note && <p className="r2-share-note">{link.note}</p>}
                </div>
                <button
                  type="button"
                  className={`r2-btn is-sm${added ? ' is-saved' : ''}`}
                  aria-pressed={added}
                  onClick={() => toggleLink(link.id)}
                >
                  {added ? <Check size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
                  {added ? 'Added' : 'Add'}
                </button>
              </li>
            );
          })}
        </ol>

        <footer className="r2-share-foot">
          <span>Titles, URLs, favicons, and curator notes only — no scraped text or saved images.</span>
          <span>Memex keeps the parts of the web you use and pass on.</span>
        </footer>
      </main>
    </div>
  );
};

/** b. Optional 2-panel deck builder on desktop; falls back to standard Everything on phone (ref 2). */
export const TwoPanelBuilderMock = () => {
  const [query, setQuery] = useState('');
  const [splitOpen, setSplitOpen] = useState(true);
  const [entrySource, setEntrySource] = useState<'toggle' | 'deck'>('deck');
  const [deckIds, setDeckIds] = useState<string[]>(
    LAB_R2_BUILDER_ITEMS.filter((item) => item.inActiveDeck).map((item) => item.id),
  );

  const toggle = (id: string) => {
    setDeckIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const filtered = LAB_R2_BUILDER_ITEMS.filter(
    (item) =>
      !query.trim() ||
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.site.toLowerCase().includes(query.toLowerCase()),
  );
  const deckItems = deckIds
    .map((id) => LAB_R2_BUILDER_ITEMS.find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  return (
    <div className="r2-builder-shell" style={{ '--r2-deck-c': '#e0334a' } as CSSProperties}>
      <header className="r2-builder-top">
        <a href="#top" className="mc-wm" aria-label="memex" onClick={(e) => e.preventDefault()}>
          <Wordmark />
        </a>
        <nav className="r2-builder-nav" aria-label="Primary">
          <span className="is-on">Everything</span>
          <span>Decks</span>
        </nav>
        <div className="r2-builder-right">
          <button
            type="button"
            className="r2-btn r2-desktop-only"
            onClick={() => {
              setEntrySource('deck');
              setSplitOpen(true);
            }}
            title="Simulates clicking Add cards from a deck"
          >
            <Plus size={14} aria-hidden="true" />
            Deck → Add cards
          </button>
          <button type="button" className="mc-rb mc-pins-btn" aria-label="Pinned">
            <Pin aria-hidden="true" />
          </button>
          <button type="button" className="r2-btn">
            Inbox 3
          </button>
          <button type="button" className="mc-rb" aria-label="Account">
            D
          </button>
        </div>
      </header>

      <div className={`r2-builder-split${splitOpen ? '' : ' is-single'}`}>
        <section className="r2-builder-left" aria-label="Everything grid">
          <div className="r2-pane-chrome r2-desktop-only">
            <span className="r2-pane-chrome-title">
              <strong>Everything</strong>
              <span>{filtered.length} cards · Compact 1:1</span>
            </span>
            <button
              type="button"
              className={`r2-pane-icon-btn${splitOpen ? ' is-on' : ''}`}
              aria-pressed={splitOpen}
              onClick={() => {
                setEntrySource('toggle');
                setSplitOpen((v) => !v);
              }}
            >
              <Columns2 size={14} aria-hidden="true" />
              Split builder
            </button>
          </div>

          <div className="r2-builder-left-body">
            <div className="r2-phone-deck-banner">
              <span>
                <span className="r2-swatch" style={{ background: '#e0334a', marginRight: 6 }} aria-hidden="true" />
                Active deck: <strong>Kitchen shortlist</strong> ({deckItems.length})
              </span>
              <span style={{ color: 'var(--x-ink-2)' }}>Single-pane phone flow</span>
            </div>

            <div className="r2-builder-search">
              <div className="r2-builder-field">
                <Search size={16} aria-hidden="true" style={{ color: 'var(--x-ink-2)', flex: 'none' }} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search or save a link, a thought…"
                  aria-label="Search or save"
                />
                <kbd className="r2-kbd r2-desktop-only">/</kbd>
                <button type="button" className="mc-plus r2-builder-field-plus" aria-label="Save something">
                  <Plus size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="r2-builder-chips">
              <span className="r2-chip is-on">All types</span>
              <span className="r2-chip">Site</span>
              <span className="r2-chip">Saved</span>
              <span className="r2-chip">In a deck</span>
              <span className="r2-chip" style={{ marginLeft: 'auto', borderColor: 'transparent', color: 'var(--x-ink-2)' }}>
                {filtered.length} cards
              </span>
            </div>

            <div className="r2-builder-grid">
              {filtered.map((item) => {
                const inDeck = deckIds.includes(item.id);
                return (
                  <article
                    key={item.id}
                    className={`r2-bcard${inDeck ? ' is-in-deck' : ''}`}
                    onClick={() => toggle(item.id)}
                  >
                    <div className="r2-bcard-pic">
                      <img src={item.image} alt="" />
                      <button
                        type="button"
                        className="r2-bcard-toggle"
                        aria-label={inDeck ? `Remove ${item.title} from Kitchen shortlist` : `Add ${item.title} to Kitchen shortlist`}
                        aria-pressed={inDeck}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(item.id);
                        }}
                      >
                        {inDeck ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                      </button>
                    </div>
                    <div className="r2-bcard-body">
                      <h3 className="r2-bcard-title">{item.title}</h3>
                      <div className="r2-bcard-foot">
                        <span className="r2-bcard-site">
                          <img src={item.favicon} alt="" width={14} height={14} />
                          {item.site}
                        </span>
                        {item.deckName && (
                          <span className="r2-bcard-deck-tag">
                            <span className="r2-swatch" style={{ background: item.deckColor ?? 'var(--x-ink-3)' }} aria-hidden="true" />
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {splitOpen && (
          <aside className="r2-builder-right-pane" aria-label="Active deck being built">
            <div className="r2-pane-chrome">
              <span className="r2-pane-chrome-title">
                <span className="r2-swatch" style={{ background: 'var(--r2-deck-c)' }} aria-hidden="true" />
                <strong>Kitchen shortlist</strong>
                <span>{entrySource === 'deck' ? 'Deck → Add cards' : 'Split'}</span>
              </span>
              <button
                type="button"
                className="r2-pane-rm"
                aria-label="Close split builder"
                onClick={() => setSplitOpen(false)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="r2-pane-head">
              <div className="r2-pane-status">
                <span className="r2-status-dot" aria-hidden="true" />
                <span>Hand-picked · {deckItems.length} links · synced</span>
              </div>
              <div className="r2-pane-actions">
                <button type="button" className="r2-btn is-primary" style={{ flex: 1 }}>
                  <ExternalLink size={14} aria-hidden="true" />
                  Open {deckItems.length} tabs
                </button>
                <button type="button" className="r2-btn">
                  <Share2 size={14} aria-hidden="true" />
                  Share
                </button>
              </div>
            </div>

            <ol className="r2-pane-list">
              {deckItems.map((item, idx) => (
                <li key={item.id} className="r2-pane-row">
                  <span className="r2-pane-row-num">{idx + 1}</span>
                  <span className="r2-fav" style={{ marginTop: 0 }} aria-hidden="true">
                    <img src={item.favicon} alt="" width={16} height={16} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="r2-pane-row-title">{item.title}</div>
                    <div className="r2-pane-row-site">{item.site}</div>
                  </div>
                  <button
                    type="button"
                    className="r2-pane-rm"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => toggle(item.id)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ol>

            <div className="r2-pane-hint">
              Click any card on the left to add or remove it from <strong>Kitchen shortlist</strong>.
            </div>

            <div className="r2-pane-strip">
              <span>Kitchen shortlist</span>
              <span className="r2-pane-keys">
                <kbd className="r2-kbd">Esc</kbd> close · <kbd className="r2-kbd">?</kbd> shortcuts
              </span>
            </div>
          </aside>
        )}
      </div>

      <nav className="r2-phone-bottom" aria-label="Phone navigation">
        <span className="r2-phone-tab is-on">Everything</span>
        <span className="r2-phone-tab">Decks</span>
        <button type="button" className="mc-plus mc-phone-plus" aria-label="Save something">
          <Plus size={20} aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
};

/** c. Sharp Card Detail view with big image & tight metadata (ref 9). */
export const CardDetailMock = () => {
  const [inDeck, setInDeck] = useState(true);
  const [pinned, setPinned] = useState(false);

  return (
    <div className="r2-viewport r2-detail-stage">
      <article className="r2-detail-card" aria-label="Card detail">
        <header className="r2-detail-bar">
          <button type="button" className="r2-detail-back">
            <ArrowLeft size={15} aria-hidden="true" />
            Back
          </button>
          <span className="r2-detail-kicker">
            <span className="r2-swatch" style={{ background: LAB_R2_DETAIL_ITEM.primaryDeck.color }} aria-hidden="true" />
            {LAB_R2_DETAIL_ITEM.primaryDeck.name}
          </span>
        </header>

        <div className="r2-detail-hero">
          <img src={LAB_R2_DETAIL_ITEM.image} alt="Warm oak open shelving over zellige tile backsplash" />
        </div>

        <div className="r2-detail-head">
          <h1 className="r2-detail-title">{LAB_R2_DETAIL_ITEM.title}</h1>
          <span className="r2-detail-when">{LAB_R2_DETAIL_ITEM.when}</span>
        </div>

        <dl className="r2-detail-kv">
          <div className="r2-detail-kv-row">
            <dt>Site:</dt>
            <dd>
              <span className="r2-detail-site-val">
                <img src={LAB_R2_DETAIL_ITEM.favicon} alt="" width={14} height={14} />
                {LAB_R2_DETAIL_ITEM.site}
              </span>
            </dd>
          </div>
          <div className="r2-detail-kv-row">
            <dt>Link:</dt>
            <dd>
              <a href={LAB_R2_DETAIL_ITEM.url} className="r2-detail-url" onClick={(e) => e.preventDefault()}>
                {LAB_R2_DETAIL_ITEM.urlDisplay}
              </a>
            </dd>
          </div>
          <div className="r2-detail-kv-row">
            <dt>Decks:</dt>
            <dd>
              <span className="r2-detail-decks">
                {LAB_R2_DETAIL_ITEM.decks.map((d) => (
                  <span key={d.name} className="r2-detail-deck-chip">
                    <span className="r2-swatch" style={{ background: d.color }} aria-hidden="true" />
                    {d.name}
                  </span>
                ))}
              </span>
            </dd>
          </div>
          <div className="r2-detail-kv-row">
            <dt>Saved:</dt>
            <dd>{LAB_R2_DETAIL_ITEM.savedAt}</dd>
          </div>
        </dl>

        <p className="r2-detail-note">{LAB_R2_DETAIL_ITEM.note}</p>

        <div className="r2-detail-actions">
          <button type="button" className="r2-btn is-primary">
            <ExternalLink size={15} aria-hidden="true" />
            Open link
            <kbd className="r2-kbd is-on-pri r2-desktop-only">O</kbd>
          </button>
          <button type="button" className="r2-btn" onClick={() => setInDeck((v) => !v)}>
            {inDeck ? <Check size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
            {inDeck ? 'In 2 decks' : 'Add to deck'}
            <kbd className="r2-kbd r2-desktop-only">A</kbd>
          </button>
          <button
            type="button"
            className="r2-detail-pin"
            aria-label={pinned ? 'Unpin card' : 'Pin card'}
            aria-pressed={pinned}
            onClick={() => setPinned((v) => !v)}
          >
            <Pin size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="r2-detail-keys r2-desktop-only">
          <span>
            <kbd className="r2-kbd">O</kbd> open
          </span>
          <span>
            <kbd className="r2-kbd">A</kbd> decks
          </span>
          <span>
            <kbd className="r2-kbd">P</kbd> pin
          </span>
          <span>
            <kbd className="r2-kbd">Esc</kbd> back
          </span>
        </div>
      </article>
    </div>
  );
};

/** Router entry for /lab/round-2/:view */
export const LabRound2View = () => {
  const { view } = useParams<{ view: string }>();
  if (view === 'share') return <RawHyperlinkShareMock />;
  if (view === 'builder') return <TwoPanelBuilderMock />;
  if (view === 'detail') return <CardDetailMock />;
  return <RawHyperlinkShareMock />;
};
