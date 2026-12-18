// Wear the direction before the first frame.
import '../boot';
import './lab.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Check, Copy, ExternalLink, Inbox, Layers, MoreHorizontal, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import { DEFAULT_SORT, EMPTY_QUERY, queryChips, type SearchQuery } from '@memex/core';
import { EmptySlot, KeyCap, Switch, ToggleGroup } from '../../components/cards/Controls';
import EverythingBar from '../../components/cards/EverythingBar';
import MemoryCard from '../../components/cards/MemoryCard';
import { QuotedPost } from '../../components/cards/PostParts';
import { SiteIcon } from '../../components/cards/SiteIcons';
import Wordmark from '../../components/ui/Wordmark';
import { LAB_SHARE_TOKEN } from '../data';
import { DECK_SELECTIONS } from './deckSelections';
import { LOGO_VERSIONS, PULSE_SVG } from './logo';
import { CHARACTER, OptionLinks, PLUSES } from './options';
import { DARK, LIGHT, NEUTRALS, contrast, type Theme } from '../../styles/hypergarden/tokens';

/*
 * /lab/speed-combined: the four speed explorations merged into one system
 * (design/explorations/speed-combined/README.md). The screens are the real app
 * on made-up data, in frames; the sheets under them are the real components
 * and the tokens. `?only=screens|plus|character|components|tokens|compare` shows
 * one part, `?theme=dark` the other theme; options.tsx lists what else it wears. Dev with fixtures only.
 */

const noop = () => {};
type Look = 'speed-combined' | 'speed-instrument' | 'current';

/* ---------- Screens: the real app in a frame ---------- */

interface FrameProps {
  title: string;
  path: string;
  theme: string;
  density?: string;
  look?: Look;
  phone?: boolean;
  /** Lab options as in the address: `bg=a1&plus=inline` (src/lab/boot.ts). */
  options?: string;
}

export const Frame = ({ title, path, theme, density = 'compact', look = 'speed-combined', phone = false, options = '' }: FrameProps) => {
  const [w, h, scale] = phone ? [390, 844, 1] : [1440, 900, 0.5];
  return (
    <figure className="sc-frame" style={{ width: w * scale }}>
      <figcaption>
        <span>{title}</span>
        <a href={`${path}${path.includes('?') ? '&' : '?'}lab=${look}&theme=${theme}&density=${density}${options && `&${options}`}`} target="_blank" rel="noreferrer" aria-label={`Open ${title} in a new tab`}>
          {w}×{h}
          <ArrowUpRight aria-hidden="true" />
        </a>
      </figcaption>
      <div style={{ width: w * scale, height: h * scale }}>
        <iframe title={title} name={`lab:${look}|${theme}|${density}|${options}`} src={path} width={w} height={h} loading="lazy" style={{ transform: `scale(${scale})` }} />
      </div>
    </figure>
  );
};

const GRID = '/everything?view=grid';
const BUILDER = `${GRID}&build=dk-pins`;
const DETAIL = `${GRID}&link=ln-4`;
const SHARE = `/d/${LAB_SHARE_TOKEN}`;

/* ---------- Page furniture ---------- */

const Section = ({ id, title, note, only, children }: { id: string; title: string; note: string; only: string | null; children: ReactNode }) =>
  only && only !== id ? null : (
    <section id={id} className="sc-section" aria-labelledby={`${id}-h`}>
      <header>
        <h2 id={`${id}-h`}>{title}</h2>
        <p>{note}</p>
      </header>
      {children}
    </section>
  );

/** One ruled row of the sheet: a micro-label on the left, the thing itself on the right. */
const Row = ({ label, note, children }: { label: string; note?: string; children: ReactNode }) => (
  <div className="sc-row">
    <div className="sc-row-label">
      <h3>{label}</h3>
      {note && <p>{note}</p>}
    </div>
    <div className="sc-row-body">{children}</div>
  </div>
);

const Cell = ({ name, wide, children }: { name: string; wide?: boolean; children: ReactNode }) => (
  <div className={`sc-cell${wide ? ' is-wide' : ''}`}>
    {children}
    <span>{name}</span>
  </div>
);

/* ---------- Components ---------- */

const STATES = [
  ['Rest', ''],
  ['Hover', 'is-sc-hover'],
  ['Pressed', 'is-sc-press'],
  ['Focus', 'is-sc-focus'],
  ['Busy', ''],
  ['Disabled', ''],
] as const;
const BUTTONS = [
  ['Key', 'is-primary', 'Open 6 tabs'],
  ['Default', '', 'Copy links'],
  ['Quiet', 'is-quiet', 'Copy as Markdown'],
  ['Danger', 'is-danger', 'Delete'],
] as const;

const FILTERED: SearchQuery = { ...EMPTY_QUERY, sites: ['pinterest.com'], saved: 'month' };
const Bar = ({ value = '', query = EMPTY_QUERY, count, lit, saved }: { value?: string; query?: SearchQuery; count?: number; lit?: boolean; saved?: boolean }) => {
  const field = useRef<HTMLInputElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const chips = queryChips(query);
  return (
    <div className={`mc-ev-page sc-bar${lit ? ' is-sc-lit' : ''}`}>
      <EverythingBar
        fieldRef={field}
        value={value}
        onChange={noop}
        onKeyDown={noop}
        onSubmit={noop}
        onPasteSave={noop}
        count={count}
        noun={['card', 'cards']}
        sort={DEFAULT_SORT}
        onSort={noop}
        chips={chips}
        onRemoveChip={noop}
        onClear={noop}
        query={query}
        onQuery={noop}
        sites={[{ site: 'pinterest.com', count: 6 }]}
        decks={[]}
        tools={null}
        saveDeckRef={save}
        onSaveAsDeck={noop}
        canSaveDeck={chips.length > 0}
        justSaved={saved}
      />
    </div>
  );
};

const CORAL = '#ff5a6f';
const CYAN = '#00b8f0';
const GREEN = '#2fbf71';
const Art = () => (
  <span className="mc-card-pic-wrap" style={{ aspectRatio: '1.6' }} aria-hidden="true">
    <span className="sc-art" />
  </span>
);

/** The status readout, live: how long since the last save. Shown here as a format, not a new control. */
const SavedAgo = () => {
  const [seconds, setSeconds] = useState(2);
  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => (s >= 59 ? 2 : s + 1)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <span className="sc-readout" role="img" aria-label="Saved a few seconds ago">
      <i className="is-live" />
      saved <b>{seconds}s</b> ago
    </span>
  );
};

const Components = () => {
  const [density, setDensity] = useState<'cozy' | 'compact' | 'dense'>('compact');
  const [on, setOn] = useState(true);
  const [done, setDone] = useState(true);
  return (
    <div className="sc-sheet">
      <Row label="Buttons" note="Ink is the key, paper is everything else. States arrive with no transition and leave in 100 ms.">
        <div className="sc-matrix" style={{ '--cols': STATES.length } as CSSProperties}>
          {BUTTONS.map(([name, kind, words]) =>
            STATES.map(([state, cls]) => (
              <Cell key={`${name}-${state}`} name={`${name} · ${state}`}>
                <button type="button" className={`mc-btn ${kind} ${cls}`} disabled={state === 'Disabled'} aria-busy={state === 'Busy' || undefined}>
                  {words}
                </button>
              </Cell>
            )),
          )}
          {STATES.map(([state, cls]) => (
            <Cell key={`plus-${state}`} name={`Save · ${state === 'Busy' ? 'Saved' : state}`}>
              <button type="button" className={`mc-plus ${cls}${state === 'Busy' ? ' is-done' : ''}`} aria-label="Save something" disabled={state === 'Disabled'}>
                {state === 'Busy' ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
              </button>
            </Cell>
          ))}
        </div>
      </Row>

      <Row label="Pin" note="The glyph is live, the key is quiet. A pinned card carries the same glyph on paper; a filled square is always a selection.">
        <div className="sc-flow">
          {(['Rest', 'Hover', 'Focus', 'Open'] as const).map((state) => (
            <Cell key={state} name={`Pinned · ${state}`}>
              <button type="button" className={`mc-rb mc-pins-btn ${state === 'Hover' ? 'is-sc-hover' : state === 'Focus' ? 'is-sc-focus' : ''}`} aria-expanded={state === 'Open'}>
                <Pin aria-hidden="true" />
                <span className="mc-pins-word">Pinned</span>
              </button>
            </Cell>
          ))}
          <Cell name="Card · off">
            <button type="button" className="mc-open-pin-btn" aria-pressed="false">
              <Pin aria-hidden="true" />
              Pin card
            </button>
          </Cell>
          <Cell name="Card · on">
            <button type="button" className="mc-open-pin-btn" aria-pressed="true">
              <Pin aria-hidden="true" />
              Pinned
            </button>
          </Cell>
          <Cell name="Badge">
            <span className="mc-pin is-static" role="img" aria-label="Pinned">
              <Pin aria-hidden="true" />
            </span>
          </Cell>
          <Cell name="Selected">
            <span className="mc-tick is-static" role="img" aria-label="Selected">
              <Check aria-hidden="true" />
            </span>
          </Cell>
        </div>
      </Row>

      <Row label="Search bar" note="At rest, in use with operators as chips, just saved, and before the cards are in.">
        <div className="sc-stack">
          <Bar count={1284} />
          <Bar value="kitchen" query={FILTERED} count={6} lit />
          <Bar count={1285} saved />
          <Bar />
        </div>
      </Row>

      <Row label="Inputs" note="One edge, lit on focus, with a 3px halo so a 1px ring is never missed.">
        <div className="sc-grid-3">
          <Cell wide name="Rest">
            <input className="mc-inp" aria-label="Deck name, at rest" placeholder="Deck name…" />
          </Cell>
          <Cell wide name="Focus">
            <input className="mc-inp is-sc-lit" aria-label="Deck name, focused" defaultValue="Tile & plaster" />
          </Cell>
          <Cell wide name="Error">
            <input className="mc-inp is-sc-err" aria-label="Link, with an error" aria-invalid="true" defaultValue="https://exa mple" />
          </Cell>
        </div>
        <div className="sc-flow">
          <Cell name="Density">
            <ToggleGroup
              label="Density"
              value={density}
              options={[
                { value: 'cozy', label: 'Cozy' },
                { value: 'compact', label: 'Compact' },
                { value: 'dense', label: 'Dense' },
              ]}
              onChange={setDensity}
            />
          </Cell>
          <Cell name="Switch · on/off">
            <span className="sc-inline">
              <Switch checked={on} onChange={setOn} label="Demo switch" />
              <Switch checked={!on} onChange={(v) => setOn(!v)} label="Demo switch, opposite" />
            </span>
          </Cell>
          <Cell name="Task">
            <span className="sc-inline">
              <button type="button" role="checkbox" aria-checked={done} aria-label="Demo task" className="mc-chk" onClick={() => setDone(!done)}>
                <Check aria-hidden="true" />
              </button>
              <button type="button" role="checkbox" aria-checked={!done} aria-label="Demo task, opposite" className="mc-chk" onClick={() => setDone(!done)}>
                <Check aria-hidden="true" />
              </button>
            </span>
          </Cell>
          <Cell name="Keys">
            <span className="sc-inline">
              <KeyCap>/</KeyCap>
              <KeyCap>S</KeyCap>
              <KeyCap big>⌘ K</KeyCap>
            </span>
          </Cell>
          <Cell name="Facet · off">
            <button type="button" className="mc-ev-facet">
              Loose
            </button>
          </Cell>
          <Cell name="Facet · on">
            <button type="button" className="mc-ev-facet is-on" aria-pressed="true">
              Loose
            </button>
          </Cell>
          <Cell name="Deck label">
            <span className="mc-pill is-xs is-selected" style={{ '--c': CORAL } as CSSProperties}>
              <span className="mc-pill-dot" />
              <span className="mc-pill-name">Tile &amp; plaster</span>
            </span>
          </Cell>
        </div>
      </Row>

      <Row label="Cards" note="4px card, 4px inset, 2px picture. The strip names the deck with a 6px square and puts the value on the right, in mono.">
        <div className="sc-cards mc-density-cozy">
          <Cell wide name="Picture, in a deck">
            <MemoryCard kind="picture" title="Warm oak open shelving over a zellige backsplash" label={{ name: 'Tile & plaster research', color: CORAL, extra: 1 }} metaIcon={<SiteIcon brand="pinterest" />} metaDate="Dec 15" top={<Art />} pinned onActivate={noop} />
          </Cell>
          <Cell wide name="Selected">
            <MemoryCard kind="picture" title="Terrazzo floor with brass inlay strips" label={{ name: 'Kyoto, day one', color: CYAN, extra: 0 }} metaIcon={<SiteIcon brand="pinterest" />} metaDate="Dec 13" top={<Art />} selected selectionMode onActivate={noop} />
          </Cell>
          <Cell wide name="Post">
            <MemoryCard
              kind="post"
              title="Interfaces should feel like objects you can pick up"
              label={{ name: 'Morning reading', color: null, extra: 0 }}
              metaIcon={<SiteIcon brand="x" />}
              onActivate={noop}
              content={
                <>
                  <p className="mc-post-by">
                    <span className="mc-avatar" style={{ width: 20, height: 20, fontSize: 11 }} aria-hidden="true">
                      S
                    </span>
                    <b>Sam Invented</b>
                    <span className="mc-post-handle">@sam_invented</span>
                    <time>Dec 14</time>
                  </p>
                  <span className="mc-post-main">
                    <span className="mc-post-text">A good tool disappears while you use it. You only notice the bad ones.</span>
                  </span>
                  <QuotedPost quoted={{ text: 'Every option you add is a decision you handed to someone who came to get something done.', author_handle: 'dana_example' }} />
                </>
              }
            />
          </Cell>
          <div className="sc-stack is-tight">
            <Cell wide name="Jot, in no deck">
              <MemoryCard kind="jot" title="Brushed brass pulls, not black." label={{ name: null, color: null, extra: 0 }} meta="3:51 PM" onActivate={noop} />
            </Cell>
            <Cell wide name="Note, keyboard focus">
              <MemoryCard kind="note" className="is-sc-focus" title="Kitchen measurements" excerpt="Island 2,400 × 1,000. Leave 1,100 to the sink run." label={{ name: 'Kitchen', color: GREEN, extra: 0 }} meta="note" onActivate={noop} />
            </Cell>
          </div>
        </div>
      </Row>

      <Row label="Readouts" note="Every number, time and address is set in one face with fixed-width figures, so a value that changes doesn't move its neighbours.">
        <div className="sc-flow is-center">
          <SavedAgo />
          <span className="sc-readout">
            <i />
            synced <b>14:02:51</b>
          </span>
          <span className="sc-readout is-warn">
            <i />
            offline · <b>3</b> waiting
          </span>
          <span className="sc-readout is-err">
            <i />
            didn’t save · retry
          </span>
          <p className="mc-ev-count">
            <strong>1,284</strong> cards
          </p>
        </div>
      </Row>

      <Row label="Menu and toast" note="The only things that float: a hairline and one tight contact shadow.">
        <div className="sc-flow is-top">
          <div className="mc-menu is-static" role="group" aria-label="Menu, at rest">
            <p className="mc-mhd">Card</p>
            <button type="button" className="mc-mi is-active">
              <span className="mc-mi-icon">
                <ExternalLink aria-hidden="true" />
              </span>
              <span className="mc-mi-label">Open in background</span>
              <small>⌘↵</small>
            </button>
            <button type="button" className="mc-mi">
              <span className="mc-mi-icon">
                <Layers aria-hidden="true" />
              </span>
              <span className="mc-mi-label">Add to deck…</span>
              <small>A</small>
            </button>
            <button type="button" className="mc-mi">
              <span className="mc-mi-icon">
                <Copy aria-hidden="true" />
              </span>
              <span className="mc-mi-label">Copy link</span>
            </button>
            <div className="mc-msep" />
            <button type="button" className="mc-mi is-danger">
              <span className="mc-mi-icon">
                <Trash2 aria-hidden="true" />
              </span>
              <span className="mc-mi-label">Delete</span>
            </button>
          </div>
          <div className="sc-stack is-tight">
            <div className="mc-toast" role="group" aria-label="Toast, after adding to a deck">
              <span className="mc-toast-mark" aria-hidden="true">
                <Check />
              </span>
              <span>Added to Tile &amp; plaster research</span>
              <button type="button">Undo</button>
            </div>
            <div className="mc-selbar is-static" role="group" aria-label="Selection bar">
              <span className="mc-selbar-count">12</span>
              <button type="button" className="mc-btn is-primary">
                New deck
              </button>
              <button type="button" className="mc-btn">
                Add to deck…
              </button>
              <button type="button" className="mc-rb" aria-label="More">
                <MoreHorizontal aria-hidden="true" />
              </button>
              <button type="button" className="mc-rb" aria-label="Done">
                <X aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </Row>

      <Row label="Loading" note="The real shape in flat tone, with one 900 ms linear sweep. Reduced motion keeps the shape and drops the sweep.">
        <div className="sc-grid-3">
          {[0.9, 0.7, 0.8].map((w) => (
            <div key={w} className="mc-card is-loading" aria-hidden="true">
              <span className="mc-sk" style={{ height: 112 }} />
              <div className="mc-card-body sc-stack is-tight">
                <span className="mc-sk" style={{ height: 12, width: `${w * 100}%` }} />
                <span className="mc-sk" style={{ height: 12, width: '45%' }} />
              </div>
            </div>
          ))}
        </div>
      </Row>

      <Row label="Empty" note="One calm line.">
        <EmptySlot glyph={<Inbox />} title="Nothing saved yet" body="Paste a link or type a thought in the bar above. It lands here as a card." />
      </Row>
    </div>
  );
};

/* ---------- Tokens ---------- */

const ratio = (a: string, b: string) => `${contrast(a, b).toFixed(1)}:1`;

const Plate = ({ t }: { t: Theme }) => (
  <div className="sc-plate" style={{ background: t.bg, color: t.ink }}>
    <p>{t.name}</p>
    <div className="sc-plate-grid">
      {(
        [
          ['Blue', t.blue, '#ffffff'],
          ['Hover', t.blueHover, '#ffffff'],
          ['Pressed', t.bluePress, '#ffffff'],
          ['Blue ink', t.surface, t.blueInk],
          ['On tint', t.blueTint, t.blueInk],
        ] as const
      ).map(([name, fill, words]) => (
        <span key={name} style={{ background: fill, color: words }}>
          <b>{name}</b>
          <code>{name === 'Blue ink' ? t.blueInk : fill}</code>
          <code>{ratio(words, fill)}</code>
        </span>
      ))}
      <span style={{ background: t.surface, color: t.ink, outline: `1px solid ${t.blueLine}`, outlineOffset: 2 }}>
        <b>Focus ring</b>
        <code>{t.blueLine}</code>
        <code>1px, 2px off</code>
      </span>
    </div>
    <div className="sc-plate-ink" style={{ background: t.surface }}>
      {(
        [
          ['Ink', t.ink],
          ['Second ink', t.ink2],
          ['Third ink', t.ink3],
          ['Done', t.ok],
          ['Warning', t.warn],
          ['Error', t.err],
        ] as const
      ).map(([name, hex]) => (
        <span key={name} style={{ color: hex }}>
          <b>{name}</b>
          <code>
            {hex} {ratio(hex, t.surface)}
          </code>
        </span>
      ))}
    </div>
  </div>
);

const TYPE = [
  ['Title', 22, 600, '-0.022em', 'Tile & plaster research'],
  ['Heading', 17, 600, '-0.014em', 'Save as deck'],
  ['Card', 15, 550, '-0.011em', 'Warm oak open shelving over a zellige backsplash'],
  ['Body', 14, 400, '0', 'Mist the wall first and keep a wet edge.'],
  ['Small', 13, 500, '0', 'All types · Site · Saved'],
  ['Label', 12, 500, '0', 'Kyoto, day one'],
] as const;
const MONO = [
  ['Readout', 14, 500, 'none', '1,284  14:02:51'],
  ['Value', 11, 400, 'none', 'Dec 15  5:10 PM  pinterest.com'],
  ['Micro-label', 11, 500, 'uppercase', 'Saved this week'],
] as const;
const MOTION = [
  ['In', '0 ms', 'hover, press, focus', 0],
  ['Out', '100 ms', 'a state leaving; a popover opening', 100],
  ['Move', '140 ms', 'sheet, switch, tray', 140],
  ['Large', '160 ms', 'phone sheet, a card landing', 160],
] as const;

const Motion = () => {
  const [away, setAway] = useState(false);
  return (
    <div className="sc-motion" data-away={away || undefined}>
      <button type="button" className="mc-btn is-small" onClick={() => setAway((now) => !now)}>
        Run
      </button>
      {MOTION.map(([name, time, what, ms]) => (
        <div key={name} className="sc-motion-row">
          <b>{name}</b>
          <code>{time}</code>
          <span className="sc-track">
            <i style={{ transitionDuration: `${ms}ms` }} />
          </span>
          <span>{what}</span>
        </div>
      ))}
      <p>
        One curve: <code>cubic-bezier(0.16, 1, 0.3, 1)</code>. It covers 80% of the distance in the first quarter of the time. Nothing scales, lifts or overshoots.
      </p>
    </div>
  );
};

const CORNERS = [
  ['4', 'holds', 'card, search field, menu, panel, sheet, toast', 4],
  ['4', 'saves', 'the + key, on its own', 4],
  ['3', 'stands alone', 'button, chip, deck pill, input', 3],
  ['2', 'sits inside', 'picture, menu row, segment, key cap, checkbox', 2],
  ['1', 'marks', 'deck square, dots', 1],
] as const;
const NESTS = [
  ['Card → picture', 4, 4],
  ['Menu → item', 4, 4],
  ['Segmented → slot', 4, 2],
  ['Composer → docked +', 4, 4],
] as const;

/** The canvas in one theme, whatever the page is wearing. */
const Canvas = ({ t }: { t: Theme }) => (
  <div className={`sc-canvas${t.name === 'Dark' ? ' is-dark' : ''}`} style={{ color: t.ink }}>
    <span style={{ background: t.surface }}>
      <b>{t.name}</b>
      <code>ground {t.bg}</code>
    </span>
  </div>
);

/** At 16 and 24px the drawing's edges fall between pixels; a nudge puts them back, as an exported favicon would. */
const NUDGE: Record<number, string> = { 16: '0.5px 0.5px', 24: '0.25px -0.25px' };
const Mark = ({ size }: { size: number }) => <i className="sc-mark" style={{ width: size, height: size, maskPosition: NUDGE[size] }} />;

/** The placeholder logo on one theme's ground: lockup, app icon, favicons. */
const LogoPlate = ({ t }: { t: Theme }) => (
  <div className="sc-plate sc-logo" style={{ background: t.bg, color: t.ink, '--sc-blue-ink': t.blueInk, '--sc-blue': t.blue } as CSSProperties}>
    <p>{t.name}</p>
    <div className="sc-logo-row">
      <Cell name={`Lockup, ${t.blueInk}`}>
        <span className="mc-wm">
          <Wordmark />
        </span>
      </Cell>
    </div>
    <div className="sc-logo-row">
      {([96, 48] as const).map((size) => (
        <Cell key={size} name={size === 96 ? `App icon, ${t.blue}` : '48px'}>
          <span className="sc-icon" style={{ width: size, height: size }}>
            <Mark size={(size * 2) / 3} />
          </span>
        </Cell>
      ))}
    </div>
    <div className="sc-logo-row">
      {([32, 16] as const).map((size) => (
        <Cell key={size} name={`${size}px, bare`}>
          <Mark size={size} />
        </Cell>
      ))}
      {([32, 16] as const).map((size) => (
        <Cell key={size} name={`${size}px, tile`}>
          <span className="sc-icon is-favicon" style={{ width: size, height: size }}>
            <Mark size={size === 32 ? 24 : 16} />
          </span>
        </Cell>
      ))}
    </div>
  </div>
);

/** A version of the mark at one size. The pulse is an overlay, so the mark under it is always whole. */
const LiveMark = ({ logo, size }: { logo: string; size: number }) => (
  <span className="sc-live" data-logo={logo} style={{ width: size, height: size }}>
    <i className="sc-mark" data-mark={logo === 'notch' ? 'notch' : 'closed'} style={{ maskPosition: NUDGE[size] }} />
    {logo.startsWith('pulse') && <span className="sc-live-pulse" dangerouslySetInnerHTML={{ __html: PULSE_SVG }} />}
  </span>
);

/** Every version of the logo on one theme's ground: big, beside the word at the header's size, and small. */
const LogoVersions = ({ t }: { t: Theme }) => {
  const [runs, setRuns] = useState(0);
  return (
    <div className={`sc-plate sc-logo sc-logo-lit${t.name === 'Dark' ? ' is-dark' : ''}`} style={{ background: t.bg, color: t.ink, '--sc-blue-ink': t.blueInk, '--sc-blue': t.blue } as CSSProperties}>
      <p>{t.name}</p>
      <ul className="sc-versions">
        {LOGO_VERSIONS.map(([logo, name, note]) => (
          <li key={logo}>
            <LiveMark key={logo === 'pulse-once' ? runs : 0} logo={logo} size={128} />
            <span className="sc-live-lockup">
              <LiveMark key={logo === 'pulse-once' ? runs : 0} logo={logo} size={24} />
              memex
            </span>
            <span className="sc-live-small">
              <LiveMark logo={logo} size={32} />
              <LiveMark logo={logo} size={16} />
            </span>
            <b>{name}</b>
            <small>{note}</small>
            {logo === 'pulse-once' && (
              <button type="button" className="mc-btn" onClick={() => setRuns((n) => n + 1)}>
                Play again
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

const Tokens = () => (
  <div className="sc-sheet">
    <Row label="Logo" note="Placeholder: Neon Notch, a bookmark in two bands. Blue beside the word, white on blue as an icon. The app icon takes the 4px corner. Favicons are drawn at real size.">
      <div className="sc-plates">
        <LogoPlate t={LIGHT} />
        <LogoPlate t={DARK} />
      </div>
    </Row>
    <Row label="Neutrals" note="One cool ramp, hue near 258, barely tinted. Light reads from the top, dark from the bottom.">
      <ol className="sc-ramp">
        {NEUTRALS.map(([step, hex, light, dark]) => (
          <li key={step}>
            <i style={{ background: hex }} />
            <b>{step}</b>
            <code>{hex}</code>
            <span>{[light && `L ${light}`, dark && `D ${dark}`].filter(Boolean).join(' / ')}</span>
          </li>
        ))}
      </ol>
    </Row>
    <Row label="Blue and ink" note="Contrast is measured here, from the same values the app wears.">
      <div className="sc-plates">
        <Plate t={LIGHT} />
        <Plate t={DARK} />
      </div>
    </Row>
    <Row label="Type, words" note="Inter, already in the app. Tight tracking above 15px, and weights kept between 400 and 600.">
      <ul className="sc-type">
        {TYPE.map(([name, size, weight, track, words]) => (
          <li key={name}>
            <code>
              {name} {size}/{weight}
            </code>
            <span style={{ fontSize: size, fontWeight: weight, letterSpacing: track }}>{words}</span>
          </li>
        ))}
      </ul>
    </Row>
    <Row label="Type, values" note="Geist Mono (OFL, 23 KB, one file): counts, dates, times, hosts, keys and micro-labels.">
      <ul className="sc-type is-mono">
        {MONO.map(([name, size, weight, transform, words]) => (
          <li key={name}>
            <code>
              {name} {size}/{weight}
            </code>
            <span style={{ fontSize: size, fontWeight: weight, textTransform: transform, letterSpacing: transform === 'uppercase' ? '0.04em' : undefined }}>{words}</span>
          </li>
        ))}
      </ul>
    </Row>
    <Row label="Canvas" note="Version B, the default. Light in four layers: a dense blue core off the top right corner, a sky blue around it, a wide mint halo to its left, and a faint mint glow in the far corner. Each fades along one long curve. It stays still while cards scroll over it; bars are solid, not frosted.">
      <div className="sc-plates">
        <Canvas t={LIGHT} />
        <Canvas t={DARK} />
      </div>
    </Row>
    <Row label="Corners" note="4, 3, 2 and 1 from Terminal-Grade. The save key is a 4, like a card. Drawn at three times size.">
      <div className="sc-flow">
        {CORNERS.map(([px, role, what, r]) => (
          <Cell key={role} name={`${px}px ${role}`}>
            <span className={`sc-corner${role === 'saves' ? ' is-plus' : ''}`} style={{ borderRadius: r * 3 }}>
              {role === 'saves' && <Plus aria-hidden="true" />}
            </span>
            <small>{what}</small>
          </Cell>
        ))}
      </div>
    </Row>
    <Row label="Nested corners" note="Inner = outer − gap, never under 2px.">
      <div className="sc-flow">
        {NESTS.map(([name, outer, gap]) => (
          <Cell key={name} name={`${name}: ${outer} − ${gap}${outer - gap < 2 ? ', floor' : ''} = ${Math.max(2, outer - gap)}`}>
            <span className="sc-nest" style={{ borderRadius: outer * 3, padding: gap * 3 }}>
              <i style={{ borderRadius: Math.max(2, outer - gap) * 3 }} />
            </span>
          </Cell>
        ))}
      </div>
    </Row>
    <Row label="Hairlines and elevation" note="Lines separate; shadow is only for what floats. A line is one device pixel: 0.5px on a retina screen.">
      <div className="sc-flow">
        {(
          [
            ['Line: cards, rows', '0 0 0 var(--sc-hair) var(--sc-line)'],
            ['Line 2: controls', '0 0 0 var(--sc-hair) var(--sc-line-2)'],
            ['Line 3: hover, checkbox', '0 0 0 var(--sc-hair) var(--sc-line-3)'],
            ['Signal: on, selected', '0 0 0 1px var(--sc-blue-line)'],
            ['Float: menu, toast', 'var(--mc-sh-pop)'],
            ['Sheet', 'var(--mc-sh-sheet)'],
          ] as const
        ).map(([name, shadow]) => (
          <Cell key={name} name={name}>
            <span className="sc-slab" style={{ boxShadow: shadow }} />
          </Cell>
        ))}
      </div>
    </Row>
    <Row label="Motion" note="A response is instant on the way in. Only leaving and travelling take time.">
      <Motion />
    </Row>
    <Row label="Icons" note="Lucide at 16px, 1.6 stroke (2 on the save key). A filled glyph means pinned, nothing else.">
      <div className="sc-inline is-icons">
        <Search aria-hidden="true" />
        <Layers aria-hidden="true" />
        <ExternalLink aria-hidden="true" />
        <Copy aria-hidden="true" />
        <Pin aria-hidden="true" />
        <Pin aria-hidden="true" className="is-live" />
        <MoreHorizontal aria-hidden="true" />
      </div>
    </Row>
  </div>
);

/* ---------- The page ---------- */

export const LabCombined = () => {
  const [params] = useSearchParams();
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const only = params.get('only');
  useEffect(() => {
    document.title = 'Speed, combined · design lab · memex';
  }, []);
  const worn = new URLSearchParams([...params].filter(([key]) => ['bg', 'grain', 'plus', 'plusStyle', 'char', 'deckSel', 'logo'].includes(key)));
  const frame = { theme, options: worn.toString() };
  /** The same options with some of them set. */
  const wearing = (set: Record<string, string>) => new URLSearchParams({ ...Object.fromEntries(worn), ...set }).toString();
  return (
    <main className="sc-lab" data-shoot="">
      {!only && (
        <header className="sc-head">
          <span className="mc-wm">
            <Wordmark />
          </span>
          <nav aria-label="Design lab">
            {[
              ['screens', 'Screens'],
              ['plus', 'The +'],
              ['character', 'Character'],
              ['deck', 'Open deck'],
              ['logo', 'Logo'],
              ['compare', 'Compare'],
              ['components', 'Components'],
              ['tokens', 'Tokens'],
            ].map(([id, name]) => (
              <a key={id} href={`#${id}`}>
                {name}
              </a>
            ))}
            <a href={`/lab/speed-combined/bg?theme=${theme}`}>Backgrounds</a>
            <a href="/lab">Design lab</a>
          </nav>
        </header>
      )}
      {!only && (
        <div className="sc-intro">
          <h1>Combined</h1>
          <p>Instrument Panel’s cards, type and hairlines, with Terminal-Grade’s tight corners and blue and green light in depth behind them. One new blue marks where you are, what has focus, what is selected and what is pinned.</p>
        </div>
      )}
      {!only && <OptionLinks show={['theme', 'bg', 'grain', 'plus', 'char', 'deckSel', 'logo']} />}
      <Section id="screens" only={only} title="Screens" note="The real app on made-up data. Every frame is live.">
        <div className="sc-frames">
          <Frame {...frame} phone title="Everything, Cozy" path={GRID} density="cozy" />
          <Frame {...frame} phone title="Everything, Compact" path={GRID} />
          <Frame {...frame} phone title="Timeline" path="/everything?view=timeline" density="cozy" />
          <Frame {...frame} phone title="Decks" path="/decks" />
          <Frame {...frame} phone title="Deck builder" path={BUILDER} />
          <Frame {...frame} phone title="Card detail" path={DETAIL} density="cozy" />
          <Frame {...frame} phone title="Shared deck" path={SHARE} />
        </div>
        <div className="sc-frames">
          <Frame {...frame} title="Everything with the deck builder" path={BUILDER} />
          <Frame {...frame} title="Card detail" path={DETAIL} />
          <Frame {...frame} title="Decks" path="/decks" />
          <Frame {...frame} title="Everything, Dense list" path="/everything?view=list" density="dense" />
          <Frame {...frame} title="Timeline" path="/everything?view=timeline" density="cozy" />
          <Frame {...frame} title="Shared deck" path={SHARE} />
        </div>
      </Section>
      <Section id="plus" only={only} title="The + in the field" note="One component instead of two. It saves exactly as before; the Timeline's composer and the floating + on Decks keep theirs.">
        <div className="sc-frames">
          {[['', 'Separate', 'As it is now.'] as const, ...PLUSES].map(([style, name, note]) => (
            <div key={name} className="sc-variant">
              <p>{note}</p>
              <Frame theme={theme} options={wearing(style ? { plus: 'inline', plusStyle: style } : { plus: 'separate' })} phone title={name} path={GRID} density="cozy" />
            </div>
          ))}
        </div>
        <div className="sc-frames">
          {[['', 'Separate'] as const, ...PLUSES].map(([style, name]) => (
            <Frame key={name} theme={theme} options={wearing(style ? { plus: 'inline', plusStyle: style } : { plus: 'separate' })} title={name} path={GRID} />
          ))}
        </div>
      </Section>
      <Section id="character" only={only} title="Character" note="Four switches, off unless asked for. They can be worn together.">
        <div className="sc-frames">
          {[['', 'Off', 'As it is now.'] as const, ...CHARACTER].map(([char, name, note]) => (
            <div key={name} className="sc-variant">
              <p>{note}</p>
              <Frame theme={theme} options={wearing({ char })} phone title={name} path={char === 'mono' ? '/decks' : GRID} />
            </div>
          ))}
        </div>
        <div className="sc-frames">
          {[['', 'Off'] as const, ...CHARACTER].map(([char, name]) => (
            <Frame key={name} theme={theme} options={wearing({ char })} title={name} path={char === 'mono' ? '/decks' : GRID} />
          ))}
        </div>
      </Section>
      <Section id="compare" only={only} title="Compare" note="Instrument Panel, then Combined: the same screen and the same cards.">
        <div className="sc-frames">
          <Frame {...frame} phone look="speed-instrument" title="Instrument Panel, Cozy" path={GRID} density="cozy" />
          <Frame {...frame} phone title="Combined, Cozy" path={GRID} density="cozy" />
        </div>
        <div className="sc-frames">
          <Frame {...frame} look="speed-instrument" title="Instrument Panel, deck builder" path={BUILDER} />
          <Frame {...frame} title="Combined, deck builder" path={BUILDER} />
        </div>
      </Section>
      <Section id="deck" only={only} title="The open deck" note="Which deck in the list is open. A phone opens a deck on its own page, so there it is a desktop state.">
        <div className="sc-frames">
          {([['', 'Now: a 1.5px blue edge', ''], ...DECK_SELECTIONS] as const).map(([deckSel, name]) => (
            <Frame key={name} theme={theme} options={wearing({ deckSel })} title={name} path="/decks" />
          ))}
        </div>
      </Section>
      <Section id="logo" only={only} title="Logo" note="The closed mark, and light running along it from the open end, anticlockwise. With reduced motion every version is the closed mark, still.">
        <div className="sc-logo-plates">
          <LogoVersions t={LIGHT} />
          <LogoVersions t={DARK} />
        </div>
      </Section>
      <Section id="components" only={only} title="Components" note="The app's own components and classes.">
        <Components />
      </Section>
      <Section id="tokens" only={only} title="Tokens" note="design/explorations/speed-combined/tokens.css">
        <Tokens />
      </Section>
    </main>
  );
};
