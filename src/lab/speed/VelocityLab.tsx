import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Copy, Pin, Plus, Share2 } from 'lucide-react';
import { DEFAULT_SORT, EMPTY_QUERY, queryChips, type SearchQuery } from '@memex/core';
import EverythingBar from '../../components/cards/EverythingBar';
import MemoryCard from '../../components/cards/MemoryCard';
import Wordmark from '../../components/ui/Wordmark';
import { LAB_SHARE_TOKEN } from '../data';
import '../../../design/explorations/speed-velocity/lab.css';

/*
 * /lab/speed-velocity — the Velocity spec, on the real components.
 * Tokens and the skin are applied by src/lab/boot.ts (html:root[data-theme-speed="velocity"]).
 * This file also imports the spec-page layout. Fixtures only; the route is
 * registered behind DEV && VITE_MEMEX_FIXTURES.
 */

const RAMP = ['n0', 'n50', 'n100', 'n150', 'n200', 'n300', 'n400', 'n500', 'n600', 'n700', 'n800', 'n900', 'n950'] as const;

const BLUE = [
  ['blue', 'Fill'],
  ['blue-hover', 'Hover'],
  ['blue-press', 'Pressed'],
  ['blue-bright', 'Gradient end'],
  ['blue-ink', 'Text on neutral'],
  ['blue-tint', 'Tint'],
  ['blue-soft', 'Soft'],
  ['on-blue', 'On blue'],
] as const;

const ROLES = ['bg', 'paper', 'well', 'ink', 'mut', 'faint', 'line', 'line-strong', 'pri', 'pri-ink', 'ring', 'ok', 'warn', 'err'] as const;

const TYPE = [
  ['t-hero', '36', false],
  ['t-h1', '26', true],
  ['t-h2', '20', false],
  ['t-body', '14', false],
  ['t-lab', '12', false],
] as const;

const MOTION = [
  ['Press', '80ms', 'scale 0.975'],
  ['Hover / colour', '100ms', 'ease-out'],
  ['Release, sheet, list entry', '120ms', 'cubic-bezier(0.2, 0, 0, 1)'],
  ['Exit', '80ms', 'same curve'],
  ['Loading streak', '720ms loop', 'background position'],
] as const;

const FILTERED: SearchQuery = { ...EMPTY_QUERY, sites: ['pinterest.com'], saved: 'month' };
const noop = () => {};

const themeOf = (value: string | null) => (value === 'dark' ? 'dark' : 'light');

const Frame = ({ title, path, phone = false }: { title: string; path: string; phone?: boolean }) => (
  <figure className={`vel-frame${phone ? '' : ' is-desk'}`}>
    <figcaption>
      <span>{title}</span>
      <a href={path}>Open</a>
    </figcaption>
    <div className="vel-frame-box">
      <iframe title={title} src={path} loading="lazy" />
    </div>
  </figure>
);

const Bar = ({ value, query, count }: { value: string; query: SearchQuery; count: number }) => {
  const fieldRef = useRef<HTMLInputElement>(null);
  const saveDeckRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="mc-ev-page">
      <EverythingBar
        fieldRef={fieldRef}
        value={value}
        onChange={noop}
        onKeyDown={noop}
        onSubmit={noop}
        onPasteSave={noop}
        count={count}
        noun={['card', 'cards']}
        sort={DEFAULT_SORT}
        onSort={noop}
        chips={queryChips(query)}
        onRemoveChip={noop}
        onClear={noop}
        query={query}
        onQuery={noop}
        sites={[{ site: 'pinterest.com', count: 6 }]}
        decks={[{ id: 'dk-morning', name: 'Morning reading', color: 'var(--mc-blue)' }]}
        tools={null}
        saveDeckRef={saveDeckRef}
        onSaveAsDeck={noop}
        canSaveDeck={queryChips(query).length > 0}
      />
    </div>
  );
};

const VelocityLab = () => {
  const [params] = useSearchParams();
  const theme = themeOf(params.get('theme'));
  const part = params.get('part');
  const showSheet = part !== 'screens';
  const showScreens = part !== 'sheet';
  const [vars, setVars] = useState<Record<string, string>>({});

  useEffect(() => {
    document.title = 'Velocity · design lab · memex';
    const root = document.documentElement;
    root.dataset.themeSpeed = 'velocity';
    root.dataset.lab = 'speed-velocity';
    if (theme === 'dark') root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
    const read = () => {
      const style = getComputedStyle(root);
      const value = (prop: string) => {
        const raw = style.getPropertyValue(prop).trim();
        const ref = /^var\((--[\w-]+)\)$/.exec(raw);
        return ref ? style.getPropertyValue(ref[1]).trim() : raw;
      };
      const next: Record<string, string> = {};
      for (const step of RAMP) next[step] = value(`--vel-${step}`);
      for (const [name] of BLUE) next[name] = value(`--vel-${name}`);
      for (const name of ROLES) next[name] = value(`--mc-${name}`);
      setVars(next);
    };
    read();
    const id = window.requestAnimationFrame(read);
    return () => window.cancelAnimationFrame(id);
  }, [theme]);

  const v = (name: string) => vars[name] || '';
  const here = (nextTheme: string) => {
    const next = new URLSearchParams();
    next.set('theme', nextTheme);
    if (part) next.set('part', part);
    return `/lab/speed-velocity?${next.toString()}`;
  };
  const screen = (path: string, density?: string) => {
    const [pathname, search] = path.split('?');
    const next = new URLSearchParams(search ?? '');
    next.set('lab', 'speed-velocity');
    next.set('theme', theme);
    if (density) next.set('density', density);
    return `${pathname}?${next.toString()}`;
  };

  return (
    <main className="vel-lab">
      <header className="vel-top">
        <a className="mc-wm" href="/lab/speed-velocity" aria-label="memex">
          <Wordmark />
        </a>
        <a href="/lab">Design lab</a>
        <a className="vel-top-theme" href={here(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? 'Light' : 'Dark'}
        </a>
      </header>

      {showSheet && (
        <>
          <p className="vel-kicker">Speed · Velocity</p>
          <h1>Velocity</h1>
          <p className="vel-lead">
            A cool metal cockpit and one electric blue. The wordmark leans forward, controls answer in under a tenth of a second, and loading is a streak rather than a pulse. Same screens, same controls.
          </p>

          <section id="tokens">
            <h2>Neutrals</h2>
            <p className="vel-note">Cool, slightly blue. Light mode sits on aluminum (150). Dark mode is the cockpit (0). Paper lifts one step off the canvas.</p>
            <ul className="vel-ramps">
              {RAMP.map((step) => (
                <li key={step}>
                  <i style={{ background: `var(--vel-${step})` }} />
                  <code>{step}</code>
                  <span>{v(step)}</span>
                </li>
              ))}
            </ul>

            <h3>Electric blue</h3>
            <ul className="vel-swatches">
              {BLUE.map(([name, label]) => (
                <li key={name}>
                  <i style={{ background: `var(--vel-${name})` }} />
                  <code>{label}</code>
                  <span>{v(name)}</span>
                </li>
              ))}
              <li>
                <i style={{ background: 'var(--mc-ring)', boxShadow: '0 0 0 4px color-mix(in srgb, var(--mc-pri) 28%, transparent)' }} />
                <code>Focus ring</code>
                <span>{v('ring')}</span>
              </li>
            </ul>
            <div className="vel-states" style={{ marginTop: 12 }}>
              <span className="vel-on-blue">On blue</span>
              <span className="vel-tint">Tint + ink</span>
            </div>

            <h3>Roles</h3>
            <ul className="vel-swatches">
              {ROLES.map((name) => (
                <li key={name}>
                  <i style={{ background: `var(--mc-${name})` }} />
                  <code>--mc-{name}</code>
                  <span>{v(name)}</span>
                </li>
              ))}
            </ul>

            <h3>Semantic</h3>
            <ul className="vel-swatches">
              {(['ok', 'warn', 'err'] as const).map((name) => (
                <li key={name}>
                  <i style={{ background: `var(--mc-${name})` }} />
                  <code>{name}</code>
                  <span>{v(name)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section id="type">
            <h2>Type</h2>
            <p className="vel-note">Inter, already on the page, including italic. Screen titles and the wordmark are italic. Everything else stays roman. Numerals are tabular. Sizes match the current scale so the layout does not move.</p>
            <ul className="vel-type">
              {TYPE.map(([token, size, italic]) => (
                <li key={token}>
                  <b className={italic ? 'is-italic' : undefined} style={{ fontSize: `var(--mc-${token})` }}>
                    Saved 1,284
                  </b>
                  <code>
                    {size} / {token}
                  </code>
                </li>
              ))}
            </ul>
          </section>

          <section id="radii">
            <h2>Radii</h2>
            <p className="vel-note">Inner radius = outer − gap, and never under 2px. A 10px card with 6px of padding holds a 4px picture. The floor in the card rule is 4px, and these numbers land on it.</p>
            <div className="vel-nest">
              <div className="vel-nest-card">
                <div className="vel-nest-pic" />
                <p className="vel-nest-cap">10 − 6 = 4</p>
              </div>
              <ul className="vel-rules">
                <li>
                  Card <code>10px</code>
                </li>
                <li>
                  Picture, chip <code>4px</code>
                </li>
                <li>
                  Control, menu row <code>6px</code>
                </li>
                <li>
                  Sheet <code>16px</code>
                </li>
                <li>
                  Field / keycap <code>14 − 10 = 4</code>
                </li>
                <li>
                  Minimum <code>2px</code>
                </li>
              </ul>
            </div>
          </section>

          <section id="motion">
            <h2>Motion</h2>
            <p className="vel-note">No spring and no overshoot. The release curve is cubic-bezier(0.2, 0, 0, 1). Reduced motion keeps the colour change and drops the travel.</p>
            <ul className="vel-rules">
              {MOTION.map(([name, time, curve]) => (
                <li key={name}>
                  {name}
                  <code>
                    {time} · {curve}
                  </code>
                </li>
              ))}
            </ul>
            <h3>List entry</h3>
            <ol className="vel-stagger">
              {['Morning reading', 'Tile & plaster', 'Kyoto, day one', 'Watch later', 'Pinterest finds'].map((name, index) => (
                <li key={name}>
                  {name}
                  <b>0{index + 1}</b>
                </li>
              ))}
            </ol>
          </section>

          <section id="components">
            <h2>Components</h2>
            <h3>Buttons</h3>
            <div className="vel-states">
              {(
                [
                  ['Rest', ''],
                  ['Hover', 'is-vel-hover'],
                  ['Pressed', 'is-vel-press'],
                  ['Focus', 'is-vel-focus'],
                ] as const
              ).map(([label, state]) => (
                <div key={label} className="vel-state">
                  <button type="button" className={`mc-btn ${state}`}>
                    Share
                  </button>
                  <span>{label}</span>
                </div>
              ))}
              <div className="vel-state">
                <button type="button" className="mc-btn" disabled>
                  Share
                </button>
                <span>Disabled</span>
              </div>
              {(['', 'is-vel-hover', 'is-vel-press', 'is-vel-focus'] as const).map((state) => (
                <div key={state || 'pri'} className="vel-state">
                  <button type="button" className={`mc-btn is-primary ${state}`}>
                    Open 6
                  </button>
                  <span>{state ? state.replace('is-vel-', '') : 'Primary'}</span>
                </div>
              ))}
              <div className="vel-state">
                <button type="button" className="mc-btn is-quiet">
                  Copy as Markdown
                </button>
                <span>Quiet</span>
              </div>
              <div className="vel-state">
                <button type="button" className="mc-btn is-danger">
                  Delete
                </button>
                <span>Danger</span>
              </div>
            </div>

            <h3>Pinned</h3>
            <div className="vel-states">
              {(['', 'is-vel-hover', 'is-vel-press', 'is-vel-focus'] as const).map((state) => (
                <div key={state || 'pin'} className="vel-state">
                  <button type="button" className={`mc-rb mc-pins-btn ${state}`} aria-label="Pinned, 5">
                    <Pin aria-hidden="true" />
                    Pinned
                  </button>
                  <span>{state ? state.replace('is-vel-', '') : 'Rest'}</span>
                </div>
              ))}
              <div className="vel-state">
                <button type="button" className="mc-plus" aria-label="Save something">
                  <Plus aria-hidden="true" />
                </button>
                <span>Save</span>
              </div>
            </div>

            <h3>Field and search</h3>
            <div className="vel-stage">
              <label className="vel-state">
                <input className="mc-inp" defaultValue="zellige" aria-label="Example field" />
                <span>Input</span>
              </label>
              <label className="vel-state">
                <input className="mc-inp is-vel-focus" defaultValue="zellige" aria-label="Focused field" readOnly />
                <span>Focus</span>
              </label>
              <Bar value="" query={EMPTY_QUERY} count={1284} />
              <Bar value="kitchen" query={FILTERED} count={6} />
            </div>

            <h3>Cards and the label strip</h3>
            <div className="vel-cards">
              <MemoryCard
                kind="picture"
                title="Warm oak open shelving over a zellige backsplash"
                label={{ name: 'Morning reading', color: 'var(--mc-blue)', extra: 1 }}
                meta="pinterest.com"
                metaDate="Dec 3"
                top={
                  <div className="mc-card-pic-wrap">
                    <div className="mc-card-pic vel-pic" />
                  </div>
                }
              />
              <MemoryCard kind="link" title="Calm Technology: principles for tools that respect attention" label={{ name: null, color: null, extra: 0 }} meta="calmtech.com" pinned />
              <MemoryCard kind="note" title="Kitchen measurements" label={{ name: 'Tile & plaster', color: 'var(--mc-cyan)', extra: 0 }} meta="note" excerpt="Back wall 3.42 m. Ask about the soffit before ordering cabinets." />
            </div>

            <h3>Menu, toast, loading</h3>
            <div className="vel-grid cols-2">
              <div className="mc-menu" role="menu" aria-label="Example menu">
                <button type="button" className="mc-mi">
                  <Pin aria-hidden="true" /> Pin
                </button>
                <button type="button" className="mc-mi">
                  <Share2 aria-hidden="true" /> Share
                </button>
                <button type="button" className="mc-mi is-vel-focus">
                  <Copy aria-hidden="true" /> Copy links
                </button>
              </div>
              <div>
                <div className="mc-toast" role="status">
                  <span className="mc-toast-mark" style={{ '--c': 'var(--mc-pri)' } as CSSProperties}>
                    <Check aria-hidden="true" />
                  </span>
                  <span>Saved to Morning reading</span>
                  <button type="button">Undo</button>
                </div>
                <div className="vel-bones" style={{ marginTop: 12 }}>
                  <span className="mc-sk" />
                  <span className="mc-sk" />
                  <span className="mc-sk" />
                </div>
              </div>
            </div>
            <p className="vel-note" style={{ marginTop: 8 }}>
              The streak on the skeleton is the loading state. It sweeps on a 720ms loop. With reduced motion it is a flat well.
            </p>
          </section>
        </>
      )}

      {showScreens && (
        <section id="screens">
          <h2>Screens</h2>
          <p className="vel-note">The real app on made-up data, in this language. Phone is 390×844. Desktop frames are shown at half size; Open is full size.</p>
          <div className="vel-frames">
            <Frame phone title="Phone · Everything, Cozy" path={screen('/everything?view=grid', 'cozy')} />
            <Frame phone title="Phone · Everything, Compact" path={screen('/everything?view=grid', 'compact')} />
            <Frame phone title="Phone · Timeline" path={screen('/everything?view=timeline', 'compact')} />
            <Frame phone title="Phone · Decks" path={screen('/decks')} />
            <Frame phone title="Phone · Card detail" path={screen('/everything?view=grid&link=ln-1', 'cozy')} />
            <Frame phone title="Phone · Share" path={screen(`/d/${LAB_SHARE_TOKEN}`)} />
            <Frame title="Desktop · Everything, builder open" path={screen('/everything?view=grid&build=dk-morning', 'compact')} />
            <Frame title="Desktop · Card detail" path={screen('/everything?view=grid&link=ln-1', 'compact')} />
            <Frame title="Desktop · Decks" path={screen('/decks', 'compact')} />
            <Frame title="Desktop · Share" path={screen(`/d/${LAB_SHARE_TOKEN}`, 'compact')} />
          </div>
        </section>
      )}
    </main>
  );
};

export default VelocityLab;
