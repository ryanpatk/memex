import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Inbox, Pin, Plus } from 'lucide-react';
import { DEFAULT_SORT, EMPTY_QUERY, queryChips, type SearchQuery } from '@memex/core';
import EverythingBar from '../components/cards/EverythingBar';
import { EmptySlot } from '../components/cards/Controls';
import Wordmark from '../components/ui/Wordmark';
import { GlassGallery } from './glass/Gallery';
import { Gallery } from './round3/Gallery';
import { Gallery as Round4Gallery } from './round4/Gallery';
import { LAB_POSTS, LAB_SHARE_TOKEN } from './data';
import { XPostCard, XPostRow } from './XPostCard';

/*
 * The design lab (design/explorations/README.md): /lab links to four pages,
 * /lab/current (today's look) and the three directions. Each page shows the
 * real app on made-up data in phone- and desktop-sized frames, then the
 * pieces a frame can't show at rest: the search bar's states, the text-led
 * post card at each density, an empty state, the one playful element in its
 * states, and the direction's tokens. Dev with made-up data only: the router
 * adds these routes behind `import.meta.env.DEV && VITE_MEMEX_FIXTURES`.
 */

export const LAB = {
  current: { name: 'Current', line: 'Memory Cards as it ships today, in the same frames.', signature: 'plus' },
  swiss: { name: 'Swiss grid', line: 'A strict grid, hairline rules, ink on white. One round blue +.', signature: 'plus' },
  index: { name: 'Utilitarian index', line: 'Ruled lists, monospaced metadata, colour only for state. One gold key.', signature: 'pinned' },
  signal: { name: 'Joyful signal', line: 'A neutral, crisp base; the palette in its named places. The wordmark plays.', signature: 'wordmark' },
  'round-2': { name: 'Round 2 · Swiss Hyperlink', line: "Ryan's references synthesized onto Swiss: sharp 0px cards & square images, 2px controls, raw HTML hyperlink Share page, 2-panel deck builder, sharp Card Detail.", signature: 'plus' },
  'round-3': { name: 'Round 3 · Pocket Cards', line: 'A pressable save key, coloured labels and a deck that fits under your thumb. Try Calm and Lively.', signature: 'plus' },
  'round-4': { name: 'Round 4 · Pocket Cards', line: 'Lively, refined: flat keys with no ledges, soft tints, one spring for a confirmation. Every control in every state.', signature: 'plus' },
  'speed-glass': { name: 'Glass and Light', line: 'Electric blue, quiet cards and translucent controls. Phone and desktop, light and dark.', signature: 'plus' },
} as const;
type Direction = keyof typeof LAB;
const isDirection = (value: string | undefined): value is Direction => Boolean(value && value in LAB);

/* ---------- Frames: the real app, one direction each ---------- */

interface FrameProps {
  title: string;
  path: string;
  direction: Direction;
  theme: string;
  density?: string;
  phone?: boolean;
}

/** The app in a frame the size of a phone (390×844) or a laptop (1440×900, drawn at half size). */
const Frame = ({ title, path, direction, theme, density, phone = false }: FrameProps) => {
  const name = `lab:${[direction, theme, density].filter(Boolean).join('|')}`;
  const [w, h, scale] = phone ? [390, 844, 1] : [1440, 900, 0.5];
  return (
    <figure className={`lab-frame${phone ? ' is-phone' : ''}`} style={{ width: w * scale }}>
      <figcaption>
        <span>{title}</span>
        <a href={`${path}${path.includes('?') ? '&' : '?'}lab=${direction}&theme=${theme}${density ? `&density=${density}` : ''}`} target="_blank" rel="noreferrer">
          Open
        </a>
      </figcaption>
      <div className="lab-frame-box" style={{ width: w * scale, height: h * scale }}>
        <iframe title={`${LAB[direction].name}: ${title}`} name={name} src={path} width={w} height={h} loading="lazy" style={{ transform: `scale(${scale})` }} />
      </div>
    </figure>
  );
};

/* ---------- The search bar, at rest and in use ---------- */

const FILTERED: SearchQuery = { ...EMPTY_QUERY, sites: ['pinterest.com'], saved: 'month' };
const noop = () => {};

const Bar = ({ value, query, focused, count }: { value: string; query: SearchQuery; focused?: boolean; count: number }) => {
  const ref = useRef<HTMLInputElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const chips = queryChips(query);
  return (
    <div className={`mc-ev-page lab-bar${focused ? ' is-lab-focus' : ''}`}>
      <EverythingBar
        fieldRef={ref}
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
      />
    </div>
  );
};

/* ---------- The one playful element, in its states ---------- */

const STATES = [
  ['Rest', ''],
  ['Hover', 'is-lab-hover'],
  ['Pressed', 'is-lab-press'],
  ['Focus', 'is-lab-focus'],
  ['Disabled', 'is-lab-disabled'],
] as const;

const Signature = ({ kind }: { kind: 'plus' | 'pinned' | 'wordmark' }) => (
  <div className="lab-states">
    {STATES.map(([label, state]) => (
      <div key={label} className="lab-state">
        {kind === 'plus' && (
          <button type="button" className={`mc-plus ${state}`} aria-label="Save something" disabled={state === 'is-lab-disabled'}>
            <Plus aria-hidden="true" />
          </button>
        )}
        {kind === 'pinned' && (
          <button type="button" className={`mc-rb mc-pins-btn ${state}`} aria-label="Pinned, 5" disabled={state === 'is-lab-disabled'}>
            <Pin aria-hidden="true" />
          </button>
        )}
        {kind === 'wordmark' &&
          (state === 'is-lab-disabled' ? (
            <span className="lab-na">No disabled state: it is always the way home.</span>
          ) : (
            <a href="#signature" className={`mc-wm ${state}`} aria-label="memex">
              <Wordmark />
            </a>
          ))}
        <span className="lab-state-name">{label}</span>
      </div>
    ))}
    <div className="lab-state">
      <span className="lab-na">Reduced motion: the colour and edge change; nothing travels.</span>
      <span className="lab-state-name">Reduced motion</span>
    </div>
  </div>
);

/** The other two named controls, quiet, for comparison beside the signature. */
const Quiet = () => (
  <div className="lab-states is-quiet">
    <div className="lab-state">
      <button type="button" className="mc-plus" aria-label="Save something">
        <Plus aria-hidden="true" />
      </button>
      <span className="lab-state-name">+ / Save</span>
    </div>
    <div className="lab-state">
      <button type="button" className="mc-rb mc-pins-btn" aria-label="Pinned, 5">
        <Pin aria-hidden="true" />
      </button>
      <span className="lab-state-name">Pinned</span>
    </div>
    <div className="lab-state">
      <a href="#signature" className="mc-wm" aria-label="memex">
        <Wordmark />
      </a>
      <span className="lab-state-name">Wordmark</span>
    </div>
    <div className="lab-state">
      <button type="button" className="mc-btn is-primary">
        Open 6 tabs
      </button>
      <span className="lab-state-name">Primary</span>
    </div>
    <div className="lab-state">
      <button type="button" className="mc-btn">
        Share
      </button>
      <span className="lab-state-name">Button</span>
    </div>
    <div className="lab-state">
      <button type="button" className="mc-btn is-quiet">
        Copy as Markdown
      </button>
      <span className="lab-state-name">Quiet</span>
    </div>
  </div>
);

/* ---------- The token sheet: read from the page, so it can't drift from the CSS ---------- */

const X_COLOURS_R2 = ['bg', 'paper', 'well', 'ink', 'ink-2', 'ink-3', 'line', 'line-strong', 'pri', 'accent', 'accent-ink', 'link', 'link-visited', 'ring', 'sel-bg', 'ok', 'warn', 'err', 'gold'];
const X_DECKS = ['coral', 'cyan', 'gold', 'blue', 'violet', 'green', 'orange', 'pink'];
const X_TYPE = ['display', 'h1', 'h2', 'h3', 'lg', 'md', 'body', 'sm'];
const X_SPACE = ['s1', 's2', 's3', 's4', 's5', 's6', 's8', 's10', 's12'];
const X_RADII = ['r-1', 'r-2', 'r-3', 'r-pill'];
const X_SIZES = ['ctl', 'ctl-sm', 'field', 'hit', 'row-dense', 'row-touch', 'grid-gap', 'card-strip', 'bw', 'ring-w', 'm-press', 'm-base', 'm-write'];
const MC_COLOURS = ['bg', 'paper', 'well', 'ink', 'mut', 'faint', 'line', 'pri', 'pri-ink', 'ring', 'ok', 'warn', 'err', 'gold'];
const MC_DECKS = ['coral', 'cyan', 'gold', 'blue', 'vio', 'green', 'orange', 'pink'];
const MC_TYPE = ['t-hero', 't-h1', 't-h2', 't-h3', 't-body', 't-lab'];
const MC_SPACE = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'];
const MC_RADII = ['r-chip', 'r-pic', 'r-card', 'r-sheet', 'r-pill'];
const MC_SIZES = ['ctl', 'ctl-sm', 'hit', 'label-h', 'm-press', 'm-base', 'm-write'];

const Tokens = ({ direction }: { direction: Direction }) => {
  const now = direction === 'current';
  const p = now ? '--mc-' : '--x-';
  const xColours = direction.startsWith('round-') ? X_COLOURS_R2 : X_COLOURS_R2.filter((c) => c !== 'link' && c !== 'link-visited');
  const [values, setValues] = useState<Record<string, string>>({});
  const names = now ? [...MC_COLOURS, ...MC_DECKS, ...MC_TYPE, ...MC_SPACE, ...MC_RADII, ...MC_SIZES] : [...xColours, ...X_DECKS.map((d) => `deck-${d}`), ...X_TYPE.map((t) => `t-${t}`), ...X_SPACE, ...X_RADII, ...X_SIZES];
  const theme = useSearchParams()[0].get('theme');
  useEffect(() => {
    // After the lab's stylesheet and theme are on the page
    const id = window.setTimeout(() => {
      const style = getComputedStyle(document.documentElement);
      setValues(Object.fromEntries(names.map((name) => [name, style.getPropertyValue(`${p}${name}`).trim()])));
    }, 60);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction, theme]);
  const v = (name: string) => `var(${p}${name})`;
  const Row = ({ name, children }: { name: string; children: ReactNode }) => (
    <li>
      {children}
      <code translate="no">
        {p}
        {name}
      </code>
      <span>{values[name]?.startsWith('var(') || values[name]?.includes('var(--') ? '' : values[name]}</span>
    </li>
  );
  return (
    <div className="lab-tokens">
      <div>
        <h3>Colour</h3>
        <ul className="lab-swatches">
          {(now ? MC_COLOURS : xColours).map((name) => (
            <Row key={name} name={name}>
              <i style={{ background: v(name) }} />
            </Row>
          ))}
        </ul>
      </div>
      <div>
        <h3>Deck colours</h3>
        <ul className="lab-swatches">
          {(now ? MC_DECKS : X_DECKS.map((d) => `deck-${d}`)).map((name) => (
            <Row key={name} name={name}>
              <i style={{ background: v(name) }} />
            </Row>
          ))}
        </ul>
        <h3>Radii</h3>
        <ul className="lab-swatches">
          {(now ? MC_RADII : X_RADII).map((name) => (
            <Row key={name} name={name}>
              <i className="is-radius" style={{ borderRadius: v(name) }} />
            </Row>
          ))}
        </ul>
      </div>
      <div>
        <h3>Type</h3>
        <ul className="lab-type">
          {(now ? MC_TYPE : X_TYPE.map((t) => `t-${t}`)).map((name) => (
            <Row key={name} name={name}>
              <b style={{ fontSize: v(name) }}>Saved 1,284</b>
            </Row>
          ))}
        </ul>
      </div>
      <div>
        <h3>Space</h3>
        <ul className="lab-space">
          {(now ? MC_SPACE : X_SPACE).map((name) => (
            <Row key={name} name={name}>
              <i style={{ width: v(name) }} />
            </Row>
          ))}
        </ul>
        <h3>Sizes, borders, motion</h3>
        <ul className="lab-plain">
          {(now ? MC_SIZES : X_SIZES).map((name) => (
            <Row key={name} name={name}>
              {null}
            </Row>
          ))}
        </ul>
      </div>
    </div>
  );
};

/* ---------- Pages ---------- */

const Section = ({ id, title, note, only, children }: { id: string; title: string; note?: string; only: string | null; children: ReactNode }) =>
  only && only !== id ? null : (
    <section id={id} className="lab-section">
      {!only && (
        <header>
          <h2>{title}</h2>
          {note && <p>{note}</p>}
        </header>
      )}
      {children}
    </section>
  );

const Nav = ({ direction, theme }: { direction?: Direction; theme: string }) => (
  <nav className="lab-nav" aria-label="Design lab">
    <Link to="/lab" className="lab-nav-home">
      Design lab
    </Link>
    {(Object.keys(LAB) as Direction[]).map((key) => (
      // A full load: the lab's stylesheet is worn by the document (src/lab/boot.ts)
      <a key={key} href={`/lab/${key}?theme=${theme}`} aria-current={key === direction ? 'page' : undefined}>
        {LAB[key].name}
      </a>
    ))}
    {direction && (
      <a className="lab-nav-theme" href={`/lab/${direction}?theme=${theme === 'dark' ? 'light' : 'dark'}`}>
        {theme === 'dark' ? 'Light' : 'Dark'}
      </a>
    )}
  </nav>
);

export const LabIndex = () => (
  <main className="lab-page">
    <Nav theme="light" />
    <h1>Swiss minimal + Joyful accents</h1>
    <p className="lab-lead">
      Design directions for memex, each on the real components with made-up data. Exploration only: nothing here ships. The write-up is in <code>design/explorations/README.md</code>.
    </p>
    <ul className="lab-index">
      <li>
        <a href="/lab/speed">
          <strong>Speed</strong>
          <span>Compare the four directions, and the one that combines them, in light and dark.</span>
          <code>/lab/speed</code>
        </a>
      </li>
      {(Object.keys(LAB) as Direction[]).map((key) => (
        <li key={key}>
          <a href={`/lab/${key}`}>
            <strong>{LAB[key].name}</strong>
            <span>{LAB[key].line}</span>
            <code>/lab/{key}</code>
          </a>
        </li>
      ))}
    </ul>
  </main>
);

export const LabDirection = () => {
  const { direction } = useParams<{ direction: string }>();
  const [params] = useSearchParams();
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const only = params.get('only');
  useEffect(() => {
    if (isDirection(direction)) document.title = `${LAB[direction].name} · design lab · memex`;
  }, [direction]);
  if (!isDirection(direction)) return <LabIndex />;
  if (direction === 'speed-glass') return <GlassGallery theme={theme} />;
  if (direction === 'round-3') return <Gallery theme={theme} tokens={<Tokens direction={direction} />} />;
  if (direction === 'round-4') return <Round4Gallery theme={theme} tokens={<Tokens direction={direction} />} />;
  const lab = LAB[direction];
  const frame = { direction, theme };

  return (
    <main className={`lab-page${only ? ' is-only' : ''}`}>
      {!only && (
        <>
          <Nav direction={direction} theme={theme} />
          <h1>{lab.name}</h1>
          <p className="lab-lead">{lab.line}</p>
        </>
      )}

      <Section id="phone" title="Phone, 390 px" note="The installed web app is the main client: these come first." only={only}>
        <div className="lab-frames">
          <Frame {...frame} phone title="Everything · Timeline" path="/everything?view=timeline" density="compact" />
          <Frame {...frame} phone title="Everything · Compact grid" path="/everything?view=grid" density="compact" />
          <Frame {...frame} phone title="A deck" path="/decks/dk-pins" />
          <Frame {...frame} phone title="Shared deck (public)" path={`/d/${LAB_SHARE_TOKEN}`} />
        </div>
      </Section>

      <Section id="desktop" title="Desktop, 1440 px (at half size)" note="“Open” shows a frame at full size in its own tab." only={only}>
        <div className="lab-frames">
          <Frame {...frame} title="Everything · Compact grid" path="/everything?view=grid" density="compact" />
          <Frame {...frame} title="Everything · Dense list" path="/everything?view=list" density="dense" />
          <Frame {...frame} title="A deck that follows a site" path="/decks/dk-pins" />
          <Frame {...frame} title="A hand-picked deck" path="/decks/dk-watch" />
          <Frame {...frame} title="Decks" path="/decks" />
          <Frame {...frame} title="Shared deck (public)" path={`/d/${LAB_SHARE_TOKEN}`} />
        </div>
      </Section>

      {direction === 'round-2' && (
        <Section
          id="r2-mocks"
          title="Round 2 reference mocks (fixture data only)"
          note="Raw-hyperlink public Share page (ref 11), optional desktop 2-panel deck builder with phone fallback (ref 2), and sharp Card Detail view (ref 9)."
          only={only}
        >
          <div className="lab-frames">
            <Frame {...frame} phone title="Share · Raw hyperlink (390 px)" path="/lab/round-2/share" />
            <Frame {...frame} phone title="Card detail · Sharp (390 px)" path="/lab/round-2/detail" />
            <Frame {...frame} phone title="Builder · Phone fallback (390 px)" path="/lab/round-2/builder" />
            <Frame {...frame} title="Share · Raw hyperlink (1440 px)" path="/lab/round-2/share" />
            <Frame {...frame} title="2-Panel Deck Builder (1440 px)" path="/lab/round-2/builder" />
            <Frame {...frame} title="Card detail · Sharp (1440 px)" path="/lab/round-2/detail" />
          </div>
        </Section>
      )}

      <Section id="bar" title="The search bar and chips" note="At rest; then focused, with an operator chip and a facet chip on." only={only}>
        <div className="lab-stage">
          <Bar value="" query={EMPTY_QUERY} count={1284} />
          <Bar value="kitchen" query={FILTERED} focused count={6} />
        </div>
      </Section>

      <Section id="xpost" title="A text-led X post" note="Cozy, Compact and Dense. The author line and the post's own words lead; a photo is optional; an avatar is never the picture." only={only}>
        <div className="lab-stage lab-xposts">
          <div>
            <h3>Cozy</h3>
            <div className="mc-density-cozy lab-xpost-grid">
              <XPostCard post={LAB_POSTS[0]} />
              <XPostCard post={LAB_POSTS[1]} />
            </div>
          </div>
          <div>
            <h3>Compact</h3>
            <div className="mc-density-compact is-work lab-xpost-grid is-compact">
              {LAB_POSTS.map((post) => (
                <XPostCard key={post.id} post={post} />
              ))}
            </div>
          </div>
          <div>
            <h3>Dense</h3>
            <div className="mc-density-dense is-work">
              <div className="mc-list memex-stream-list lab-xpost-list">
                {LAB_POSTS.map((post) => (
                  <XPostRow key={post.id} post={post} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </Section>

      <Section id="empty" title="An empty state" note="One calm line. No illustration beyond the empty slot." only={only}>
        <div className="lab-stage">
          <EmptySlot glyph={<Inbox />} title="Nothing saved yet" body="Paste a link or type a thought in the bar above. It lands here as a card." color={'var(--mc-blue)'} />
        </div>
      </Section>

      <Section id="signature" title="The one playful element" note="Everything else stays quiet. The other named controls are shown under it for comparison." only={only}>
        <div className="lab-stage" style={{ '--lab-cols': 6 } as CSSProperties}>
          <Signature kind={lab.signature} />
          <Quiet />
        </div>
      </Section>

      <Section id="tokens" title="Tokens" note={direction === 'current' ? 'src/styles/cards/tokens.css' : `design/explorations/${direction}/tokens.css`} only={only}>
        <div className="lab-stage">
          <Tokens direction={direction} />
        </div>
      </Section>
    </main>
  );
};
