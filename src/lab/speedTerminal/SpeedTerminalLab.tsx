import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Check,
  Copy,
  ExternalLink,
  FolderPlus,
  Layers,
  Moon,
  Pin,
  Plus,
  Search,
  Share2,
  Sun,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_SORT, EMPTY_QUERY, queryChips, type SearchQuery } from '@memex/core';
import EverythingBar from '../../components/cards/EverythingBar';
import LabelStrip from '../../components/cards/LabelStrip';
import CardsSkeleton from '../../components/cards/CardsSkeleton';
import { KeyCap, Switch, ToggleGroup } from '../../components/cards/Controls';
import { SiteIcon } from '../../components/cards/SiteIcons';
import Wordmark from '../../components/ui/Wordmark';
import { LAB_SHARE_TOKEN } from '../data';

/*
 * Speed Design Exploration — Direction: "Terminal-Grade Utility"
 *
 * Route: /lab/speed-terminal (dev + VITE_MEMEX_FIXTURES only; zero network,
 * zero Supabase). Renders:
 *   A. Token sheet (light + dark neutral ramp, electric blue states, semantics,
 *      type scale, nested corner radii, borders/elevation, motion).
 *   B. Component sheet (buttons, hardware Pin states, inputs & search bar,
 *      chips/deck labels/LabelStrip, menus, toasts, focus rings, skeletons).
 *   C. Real memex screens in phone (390×844) and desktop (1440×900) frames,
 *      restyled purely via html[data-theme-speed="terminal"].
 */

const NEUTRAL_RAMP = [
  { step: 'N0', hex: '#FFFFFF', role: 'Light paper / card', darkText: true },
  { step: 'N1', hex: '#F7F7F8', role: 'Light canvas', darkText: true },
  { step: 'N2', hex: '#EFEFF1', role: 'Light well / strip', darkText: true },
  { step: 'N3', hex: '#E4E4E7', role: 'Light hover tint', darkText: true },
  { step: 'N4', hex: '#D1D1D6', role: 'Light 1px hairline', darkText: true },
  { step: 'N5', hex: '#9E9EA8', role: 'Light strong rule', darkText: true },
  { step: 'N6', hex: '#5E5E66', role: 'Light faint meta', darkText: false },
  { step: 'N7', hex: '#47474F', role: 'Light muted ink', darkText: false },
  { step: 'N8', hex: '#2E2E35', role: 'Dark 1px hairline', darkText: false },
  { step: 'N9', hex: '#1E1E24', role: 'Dark well / strip', darkText: false },
  { step: 'N10', hex: '#141417', role: 'Dark paper / card', darkText: false },
  { step: 'N11', hex: '#0A0A0C', role: 'Dark canvas / ink', darkText: false },
] as const;

const ELECTRIC_LIGHT = [
  { name: 'Primary / Save', token: '--st-blue', hex: '#0052FF', fg: '#FFFFFF', ratio: '5.75:1' },
  { name: 'Hover', token: '--st-blue-hover', hex: '#0042D1', fg: '#FFFFFF', ratio: '7.78:1' },
  { name: 'Pressed', token: '--st-blue-press', hex: '#0035A8', fg: '#FFFFFF', ratio: '10.12:1' },
  { name: 'Focus / Ink / Link', token: '--st-blue-ink', hex: '#0046DB', fg: '#FFFFFF', ratio: '7.24:1' },
  { name: 'Selection / Cursor', token: '--st-blue-subtle', hex: '#E8F0FF', fg: '#0046DB', ratio: '6.33:1' },
  { name: 'Active Hairline', token: '--st-blue-border', hex: '#8CB3FF', fg: '#0A0A0C', ratio: '8.70:1' },
] as const;

const ELECTRIC_DARK = [
  { name: 'Primary / Save', token: '--st-blue', hex: '#145EFF', fg: '#FFFFFF', ratio: '5.15:1' },
  { name: 'Hover', token: '--st-blue-hover', hex: '#0B4FE0', fg: '#FFFFFF', ratio: '6.55:1' },
  { name: 'Pressed', token: '--st-blue-press', hex: '#0640BD', fg: '#FFFFFF', ratio: '8.39:1' },
  { name: 'Focus / Ink / Link', token: '--st-blue-ink', hex: '#5E9BFF', fg: '#0A0A0C', ratio: '7.17:1' },
  { name: 'Selection / Cursor', token: '--st-blue-subtle', hex: '#0D2247', fg: '#5E9BFF', ratio: '5.69:1' },
  { name: 'Active Hairline', token: '--st-blue-border', hex: '#2856A8', fg: '#F4F4F6', ratio: '5.30:1' },
] as const;

const SEMANTICS_LIGHT = [
  { name: 'OK / Saved', hex: '#0C7040', fg: '#FFFFFF', ratio: '6.16:1' },
  { name: 'Warning', hex: '#924E00', fg: '#FFFFFF', ratio: '6.34:1' },
  { name: 'Error / Delete', hex: '#C61F2D', fg: '#FFFFFF', ratio: '5.78:1' },
  { name: 'Hardware Pin', hex: '#0A0A0C', fg: '#5E9BFF', ratio: '6.80:1' },
] as const;

const SEMANTICS_DARK = [
  { name: 'OK / Saved', hex: '#3DDA8B', fg: '#0A0A0C', ratio: '10.16:1' },
  { name: 'Warning', hex: '#F5B841', fg: '#0A0A0C', ratio: '10.34:1' },
  { name: 'Error / Delete', hex: '#FF6B78', fg: '#0A0A0C', ratio: '6.68:1' },
  { name: 'Hardware Pin', hex: '#F4F4F6', fg: '#0052FF', ratio: '5.20:1' },
] as const;

const TYPE_SPEC = [
  { token: '--mc-t-hero', size: '28px', weight: 700, family: 'Inter Variable', sample: 'Everything · 1,284 cards' },
  { token: '--mc-t-h1', size: '22px', weight: 700, family: 'Inter Variable', sample: 'Kitchen: tile and plaster shortlist' },
  { token: '--mc-t-h2', size: '17px', weight: 600, family: 'Inter Variable', sample: 'Pinned sites & active decks' },
  { token: '--mc-t-h3', size: '15px', weight: 600, family: 'Inter Variable', sample: 'Warm oak open shelving over zellige' },
  { token: '--mc-t-body', size: '13.5px', weight: 400, family: 'Inter Variable', sample: 'Save anything in two seconds, find it in ten.' },
  { token: '--mc-t-sm', size: '12.5px', weight: 500, family: 'Inter Variable', sample: 'Open 8 tabs · Copy as Markdown' },
  { token: '--mc-t-lab', size: '11.5px', weight: 500, family: 'Geist Mono Variable', sample: 'SITE:PINTEREST.COM · 04 CARDS · 14:08:22', mono: true },
] as const;

const FILTERED_QUERY: SearchQuery = { ...EMPTY_QUERY, sites: ['pinterest.com'], saved: 'month' };
const noop = () => undefined;

interface FrameProps {
  title: string;
  path: string;
  theme: 'light' | 'dark';
  density?: 'cozy' | 'compact' | 'dense';
  phone?: boolean;
  nobuild?: boolean;
  delayMs?: number;
}

const Frame = ({ title, path, theme, density = 'compact', phone = false, nobuild = false, delayMs = 0 }: FrameProps) => {
  const [ready, setReady] = useState(delayMs === 0);
  useEffect(() => {
    if (delayMs === 0) return;
    const id = window.setTimeout(() => setReady(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);

  const parts = ['speed-terminal', theme, density, nobuild ? 'nobuild' : ''].filter(Boolean);
  const name = `lab:${parts.join('|')}`;
  const [w, h, scale] = phone ? [390, 844, 1] : [1440, 900, 0.48];
  const sep = path.includes('?') ? '&' : '?';
  const openHref = `${path}${sep}lab=speed-terminal&theme=${theme}&density=${density}${nobuild ? '&nobuild=1' : ''}`;

  return (
    <figure className="st-frame" style={{ width: Math.round(w * scale) }}>
      <figcaption>
        <span>{title}</span>
        <a href={openHref} target="_blank" rel="noreferrer">
          Open ↗
        </a>
      </figcaption>
      <div className="st-frame-box" style={{ width: Math.round(w * scale), height: Math.round(h * scale) }}>
        {ready && (
          <iframe
            title={`Terminal-Grade Utility: ${title}`}
            name={name}
            src={path}
            width={w}
            height={h}
            style={{ transform: `scale(${scale})` }}
          />
        )}
      </div>
    </figure>
  );
};

const LabSection = ({
  id,
  code,
  title,
  note,
  only,
  children,
}: {
  id: string;
  code: string;
  title: string;
  note: string;
  only: string | null;
  children: ReactNode;
}) =>
  only && only !== id ? null : (
    <section id={id} className="st-lab-sec">
      {!only && (
        <header className="st-lab-sec-head">
          <h2>
            <code>{code}</code>
            <span>{title}</span>
          </h2>
          <p>{note}</p>
        </header>
      )}
      {children}
    </section>
  );

export function SpeedTerminalLab() {
  const [params, setParams] = useSearchParams();
  const theme: 'light' | 'dark' = params.get('theme') === 'dark' ? 'dark' : 'light';
  const only = params.get('only');

  const [densityDemo, setDensityDemo] = useState<'compact' | 'cozy' | 'dense'>('compact');
  const [followRule, setFollowRule] = useState(true);
  const [offlineCache, setOfflineCache] = useState(false);
  const [cardPinned, setCardPinned] = useState(true);
  const [topPinnedOpen, setTopPinnedOpen] = useState(false);
  const [plusDone, setPlusDone] = useState(false);
  const [searchText, setSearchText] = useState('zellige');

  const restInputRef = useRef<HTMLInputElement>(null);
  const activeInputRef = useRef<HTMLInputElement>(null);
  const saveDeckRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.title = `Terminal-Grade Utility · Speed Lab · memex`;
    // Clear persisted builder state so non-builder frames start clean.
    try {
      window.localStorage.removeItem('memex.builder.open');
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.themeSpeed = 'terminal';
    if (theme === 'dark') root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
  }, [theme]);

  const toggleTheme = () => {
    const next = new URLSearchParams(params);
    next.set('theme', theme === 'dark' ? 'light' : 'dark');
    setParams(next, { replace: true });
  };

  const electric = theme === 'dark' ? ELECTRIC_DARK : ELECTRIC_LIGHT;
  const semantics = theme === 'dark' ? SEMANTICS_DARK : SEMANTICS_LIGHT;

  return (
    <div className="st-lab">
      {!only && (
        <header className="st-lab-bar">
          <div className="st-lab-brand">
            <Wordmark />
            <span className="st-lab-pill">
              <Terminal size={12} aria-hidden="true" />
              Speed · Terminal-Grade Utility
            </span>
          </div>
          <nav className="st-lab-nav" aria-label="Lab sections">
            <a href="#tokens">01 Tokens</a>
            <a href="#components">02 Components</a>
            <a href="#phone">03 Phone 390px</a>
            <a href="#desktop">04 Desktop 1440px</a>
            <Link to="/lab">All Labs</Link>
          </nav>
          <button type="button" className="mc-btn" onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
            <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </header>
      )}

      <main className={`st-lab-wrap${only ? ' is-only' : ''}`}>
        {!only && (
          <section className="st-lab-intro">
            <div>
              <span className="st-lab-pill">Direction 04 · Keyboard-First Power Tool</span>
              <h1>Terminal-Grade Utility</h1>
              <p>
                Achromatic high-contrast carbon/zinc neutrals paired with a single hyperlink-descended Electric Blue cursor &amp; action
                accent. Sharp 2–4px nested geometry, 1px structural hairlines instead of ambient shadows, Geist Mono metadata and
                keycaps, first-class 2px Electric Blue focus rings, and &le;100ms zero-overshoot motion.
              </p>
            </div>
            <dl className="st-lab-specs">
              <div className="st-lab-spec">
                <dt>Electric Blue</dt>
                <dd>{theme === 'dark' ? '#145EFF fill · #5E9BFF ink' : '#0052FF fill · #0046DB ink'}</dd>
              </div>
              <div className="st-lab-spec">
                <dt>Typography</dt>
                <dd>Inter Variable + Geist Mono</dd>
              </div>
              <div className="st-lab-spec">
                <dt>Nested Radii</dt>
                <dd>4px outer &rarr; 2px inner &rarr; 1px dot</dd>
              </div>
              <div className="st-lab-spec">
                <dt>Motion Budget</dt>
                <dd>45ms press · 65ms hover · 95ms max</dd>
              </div>
            </dl>
          </section>
        )}

        {/* ==================================================================
         * SECTION A: TOKEN SHEET
         * ================================================================ */}
        <LabSection
          id="tokens"
          code="01"
          title="Token Sheet"
          note="Scoped under [data-theme-speed='terminal'] · WCAG AA verified in light & dark"
          only={only}
        >
          <div className="st-panel">
            <h3 className="st-panel-title">Achromatic Neutral Ramp (N0 &ndash; N11)</h3>
            <div className="st-ramp">
              {NEUTRAL_RAMP.map((n) => (
                <div key={n.step} className="st-swatch">
                  <div
                    className="st-swatch-chip"
                    style={{ background: n.hex, color: n.darkText ? '#0A0A0C' : '#F4F4F6' }}
                  >
                    {n.step}
                  </div>
                  <span className="st-swatch-name">{n.hex}</span>
                  <span className="st-swatch-role">{n.role}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="st-grid-2">
            <div className="st-panel">
              <h3 className="st-panel-title">
                Electric Blue Accent &amp; States ({theme === 'dark' ? 'Dark' : 'Light'})
              </h3>
              <div className="st-blue-grid">
                {electric.map((e) => (
                  <div key={e.name} className="st-swatch">
                    <div className="st-swatch-chip" style={{ background: e.hex, color: e.fg }}>
                      {e.ratio}
                    </div>
                    <span className="st-swatch-name">{e.name}</span>
                    <span className="st-swatch-hex">
                      {e.hex} · {e.token}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="st-panel">
              <h3 className="st-panel-title">Semantic Status &amp; Hardware Pin Key</h3>
              <div className="st-blue-grid">
                {semantics.map((s) => (
                  <div key={s.name} className="st-swatch">
                    <div className="st-swatch-chip" style={{ background: s.hex, color: s.fg }}>
                      {s.ratio}
                    </div>
                    <span className="st-swatch-name">{s.name}</span>
                    <span className="st-swatch-hex">{s.hex}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="st-grid-2">
            <div className="st-panel">
              <h3 className="st-panel-title">Type Scale &amp; Tabular Numerics</h3>
              <table className="st-type-table">
                <tbody>
                  {TYPE_SPEC.map((row) => (
                    <tr key={row.token}>
                      <td className="st-type-meta">{row.token}</td>
                      <td className="st-type-meta">
                        {row.size} / {row.weight}
                      </td>
                      <td
                        style={{
                          fontSize: row.size,
                          fontWeight: row.weight,
                          fontFamily: 'mono' in row && row.mono ? 'var(--st-font-mono)' : 'var(--mc-font-ui)',
                          fontVariantNumeric: 'tabular-nums',
                          letterSpacing: row.weight >= 700 ? '-0.025em' : undefined,
                          lineHeight: 1.25,
                        }}
                      >
                        {row.sample}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="st-panel">
              <h3 className="st-panel-title">Nested Corner Radii (outer &minus; gap = inner, 2px floor)</h3>
              <div className="st-radii-demo">
                <div className="st-radius-box">
                  <div className="st-nested-outer">
                    <div className="st-nested-inner">4px &minus; 4px &rarr; 2px floor</div>
                  </div>
                  <div className="st-swatch-name">Card &rarr; Media / Pin</div>
                  <div className="st-swatch-role">Outer 4px, pad 4px, inner 2px</div>
                </div>
                <div className="st-radius-box">
                  <div className="st-nested-seg">
                    <span className="is-on">Compact</span>
                    <span>Cozy</span>
                  </div>
                  <div className="st-swatch-name">Segmented Control</div>
                  <div className="st-swatch-role">Outer 4px &minus; 2px pad = 2px</div>
                </div>
                <div className="st-radius-box">
                  <div className="st-nested-outer" style={{ padding: 6 }}>
                    <div className="st-inline" style={{ justifyContent: 'space-between' }}>
                      <span className="st-swatch-hex">Search field (4px)</span>
                      <KeyCap>/</KeyCap>
                    </div>
                  </div>
                  <div className="st-swatch-name">Field &rarr; Keycap</div>
                  <div className="st-swatch-role">Outer 4px, 6px inset &rarr; 2px</div>
                </div>
              </div>

              <h3 className="st-panel-title" style={{ marginTop: 18 }}>
                Hairlines vs Floating Elevation
              </h3>
              <div className="st-grid-3" style={{ marginTop: 8 }}>
                <div className="st-radius-box" style={{ background: 'var(--mc-paper)', boxShadow: 'var(--mc-sh-card)' }}>
                  <div className="st-swatch-name">Surface (Flat)</div>
                  <div className="st-swatch-hex">1px --mc-line · 0 shadow</div>
                </div>
                <div className="st-radius-box" style={{ background: 'var(--mc-paper)', boxShadow: 'var(--mc-sh-pop)' }}>
                  <div className="st-swatch-name">Menu / Popover</div>
                  <div className="st-swatch-hex">1px strong + tight drop</div>
                </div>
                <div className="st-radius-box" style={{ background: 'var(--mc-paper)', boxShadow: 'var(--mc-sh-sheet)' }}>
                  <div className="st-swatch-name">Dialog / Sheet</div>
                  <div className="st-swatch-hex">1px strong + modal sep.</div>
                </div>
              </div>
            </div>
          </div>

          <div className="st-panel">
            <h3 className="st-panel-title">Motion System &mdash; Instant / &le; 100ms, Zero Overshoot, Reduced-Motion Safe</h3>
            <div className="st-motion-list">
              <div className="st-motion-item">
                <strong>45ms</strong>
                <span>--mc-m-press</span>
                <small>Key press micro-detent (scale 0.985)</small>
              </div>
              <div className="st-motion-item">
                <strong>65ms</strong>
                <span>--mc-m-fast</span>
                <small>Hover hairline, background &amp; focus swap</small>
              </div>
              <div className="st-motion-item">
                <strong>85ms</strong>
                <span>--mc-m-base</span>
                <small>Switch slide, glyph swap, selection wash</small>
              </div>
              <div className="st-motion-item">
                <strong>95ms</strong>
                <span>--mc-m-sheet</span>
                <small>cubic-bezier(0.16, 1, 0.3, 1) · 0 bounce</small>
              </div>
            </div>
          </div>
        </LabSection>

        {/* ==================================================================
         * SECTION B: COMPONENT SHEET
         * ================================================================ */}
        <LabSection
          id="components"
          code="02"
          title="Component Sheet"
          note="Real memex kit components & classes — interactive and static state matrices"
          only={only}
        >
          {/* Buttons + Save Key + Pinned */}
          <div className="st-panel">
            <h3 className="st-panel-title">Buttons &amp; Keys &mdash; Rest, Hover, Pressed, Focus Ring, Disabled</h3>
            <div className="st-comp-matrix">
              <div className="st-comp-row st-comp-row-head">
                <span>Variant</span>
                <span>Rest</span>
                <span>Hover</span>
                <span>Pressed</span>
                <span>Keyboard Focus</span>
                <span>Disabled</span>
              </div>
              {(
                [
                  ['Primary (Blue)', 'mc-btn is-primary', 'Open 8 tabs'],
                  ['Default (Hairline)', 'mc-btn', 'Share deck'],
                  ['Quiet (Ghost)', 'mc-btn is-quiet', 'Copy Markdown'],
                  ['Danger', 'mc-btn is-danger', 'Delete card'],
                ] as const
              ).map(([label, cls, text]) => (
                <div key={label} className="st-comp-row">
                  <span className="st-swatch-name">{label}</span>
                  <div>
                    <button type="button" className={cls}>
                      {text}
                    </button>
                  </div>
                  <div>
                    <button type="button" className={`${cls} is-st-hover`}>
                      {text}
                    </button>
                  </div>
                  <div>
                    <button type="button" className={`${cls} is-st-press`}>
                      {text}
                    </button>
                  </div>
                  <div>
                    <button type="button" className={`${cls} is-st-focus`}>
                      {text}
                    </button>
                  </div>
                  <div>
                    <button type="button" className={cls} disabled>
                      {text}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="st-grid-2" style={{ marginTop: 18 }}>
              <div>
                <h3 className="st-panel-title">Save Key (+) &amp; Confirmation</h3>
                <div className="st-inline">
                  <button
                    type="button"
                    className={`mc-plus${plusDone ? ' is-done' : ''}`}
                    aria-label="Try live save key"
                    onClick={() => {
                      setPlusDone(true);
                      window.setTimeout(() => setPlusDone(false), 900);
                    }}
                  >
                    <span className="mc-glyphs">
                      <Plus aria-hidden="true" />
                      <Check aria-hidden="true" />
                    </span>
                  </button>
                  <button type="button" className="mc-plus is-st-hover" aria-label="Hover save key">
                    <Plus aria-hidden="true" />
                  </button>
                  <button type="button" className="mc-plus is-st-press" aria-label="Pressed save key">
                    <Plus aria-hidden="true" />
                  </button>
                  <button type="button" className="mc-plus is-st-focus" aria-label="Focused save key">
                    <Plus aria-hidden="true" />
                  </button>
                  <button type="button" className="mc-plus is-done" aria-label="Confirmed save key">
                    <span className="mc-glyphs">
                      <Plus aria-hidden="true" />
                      <Check aria-hidden="true" />
                    </span>
                  </button>
                  <span className="st-swatch-role">Click the first + to test 85ms confirmation swap.</span>
                </div>
              </div>

              <div>
                <h3 className="st-panel-title">Pin &amp; Pinned Hardware States</h3>
                <div className="st-inline">
                  <button
                    type="button"
                    className="mc-rb mc-pins-btn"
                    aria-pressed={topPinnedOpen}
                    onClick={() => setTopPinnedOpen((v) => !v)}
                  >
                    <Pin aria-hidden="true" />
                    <span>Pinned</span>
                  </button>
                  <button type="button" className="mc-rb mc-pins-btn is-st-active" aria-pressed="true">
                    <Pin aria-hidden="true" />
                    <span>Pinned</span>
                  </button>
                  <button
                    type="button"
                    className="mc-open-pin-btn"
                    aria-pressed={cardPinned}
                    onClick={() => setCardPinned((v) => !v)}
                  >
                    <Pin aria-hidden="true" />
                    <span>{cardPinned ? 'Pinned' : 'Pin'}</span>
                  </button>
                  <button type="button" className="mc-open-pin-btn" aria-pressed="false">
                    <Pin aria-hidden="true" />
                    <span>Pin</span>
                  </button>
                  <span
                    className="mc-pin"
                    style={{ position: 'static', display: 'inline-grid', placeItems: 'center' }}
                    aria-label="Card corner pin badge"
                  >
                    <Pin aria-hidden="true" />
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Search Bar & Inputs */}
          <div className="st-panel">
            <h3 className="st-panel-title">Command Search Bar (Real EverythingBar) &amp; Text Inputs</h3>
            <div className="st-stack" style={{ gap: 18 }}>
              <div className="mc-ev-page" style={{ padding: 0 }}>
                <EverythingBar
                  fieldRef={restInputRef}
                  value=""
                  onChange={noop}
                  onKeyDown={noop}
                  onSubmit={noop}
                  onPasteSave={noop}
                  count={1284}
                  noun={['card', 'cards']}
                  sort={DEFAULT_SORT}
                  onSort={noop}
                  chips={[]}
                  onRemoveChip={noop}
                  onClear={noop}
                  query={EMPTY_QUERY}
                  onQuery={noop}
                  sites={[{ site: 'pinterest.com', count: 6 }]}
                  decks={[{ id: 'dk-pins', name: 'Pinterest finds', color: '#d94154' }]}
                  tools={null}
                  saveDeckRef={saveDeckRef}
                  onSaveAsDeck={noop}
                  canSaveDeck={false}
                />
              </div>

              <div className="mc-ev-page is-st-focus" style={{ padding: 0, outline: 'none' }}>
                <EverythingBar
                  fieldRef={activeInputRef}
                  value={searchText}
                  onChange={setSearchText}
                  onKeyDown={noop}
                  onSubmit={noop}
                  onPasteSave={noop}
                  count={6}
                  noun={['card', 'cards']}
                  sort={DEFAULT_SORT}
                  onSort={noop}
                  chips={queryChips(FILTERED_QUERY)}
                  onRemoveChip={noop}
                  onClear={() => setSearchText('')}
                  query={FILTERED_QUERY}
                  onQuery={noop}
                  sites={[{ site: 'pinterest.com', count: 6 }]}
                  decks={[{ id: 'dk-pins', name: 'Pinterest finds', color: '#d94154' }]}
                  tools={null}
                  saveDeckRef={saveDeckRef}
                  onSaveAsDeck={noop}
                  canSaveDeck
                  builderOpen
                  onToggleBuilder={noop}
                />
              </div>

              <div className="st-grid-3" style={{ marginTop: 4 }}>
                <label className="st-stack" style={{ gap: 5 }}>
                  <span className="mc-lab">Default input (.mc-inp)</span>
                  <input type="text" className="mc-inp" defaultValue="Kitchen: tile & plaster" readOnly />
                </label>
                <label className="st-stack" style={{ gap: 5 }}>
                  <span className="mc-lab">Keyboard-focused input</span>
                  <input type="text" className="mc-inp is-st-focus" defaultValue="site:x.com from:@typecrit" readOnly />
                </label>
                <label className="st-stack" style={{ gap: 5 }}>
                  <span className="mc-lab">Error state</span>
                  <input
                    type="text"
                    className="mc-inp"
                    defaultValue="not-a-valid-url"
                    readOnly
                    style={{ boxShadow: 'inset 0 0 0 1.5px var(--mc-err)' }}
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Controls, Chips, Deck Labels & LabelStrip */}
          <div className="st-grid-2">
            <div className="st-panel">
              <h3 className="st-panel-title">Segmented Control, Industrial Switches, Keycaps &amp; Deck Pills</h3>
              <div className="st-stack" style={{ gap: 14 }}>
                <div className="st-inline">
                  <ToggleGroup
                    label="Density demo"
                    value={densityDemo}
                    options={[
                      { value: 'compact', label: 'Compact' },
                      { value: 'cozy', label: 'Cozy' },
                      { value: 'dense', label: 'Dense' },
                    ]}
                    onChange={setDensityDemo}
                  />
                  <span className="st-inline" style={{ gap: 6 }}>
                    <KeyCap>/</KeyCap>
                    <KeyCap>⌘K</KeyCap>
                    <KeyCap>S</KeyCap>
                    <KeyCap>A</KeyCap>
                    <KeyCap>Esc</KeyCap>
                  </span>
                </div>

                <div className="st-inline" style={{ gap: 18 }}>
                  <span className="st-inline" style={{ gap: 8 }}>
                    <Switch checked={followRule} onChange={setFollowRule} label="Follow search rule" />
                    <span className="mc-body">Follow search rule</span>
                  </span>
                  <span className="st-inline" style={{ gap: 8 }}>
                    <Switch checked={offlineCache} onChange={setOfflineCache} label="Keep offline copy" />
                    <span className="mc-body">Offline cache</span>
                  </span>
                  <span className="st-inline" style={{ gap: 8 }}>
                    <Switch checked onChange={noop} label="Focused switch" />
                    <span className="mc-lab">4px &rarr; 2px</span>
                  </span>
                </div>

                <div className="st-inline">
                  <span className="mc-pill">
                    <span className="mc-pill-dot" style={{ background: 'var(--mc-coral)' }} />
                    Kitchen reno
                  </span>
                  <span className="mc-pill is-selected">
                    <Layers size={12} aria-hidden="true" />
                    Active deck
                  </span>
                  <span className="mc-ev-chip">
                    <span>site:pinterest.com</span>
                    <button type="button" className="mc-ev-chip-x" aria-label="Remove filter">
                      <X aria-hidden="true" />
                    </button>
                  </span>
                  <span className="mc-ev-facet is-on">Posts</span>
                  <span className="mc-ev-facet">Loose</span>
                </div>
              </div>
            </div>

            <div className="st-panel">
              <h3 className="st-panel-title">Card Footer / LabelStrip (Monospace + 6px Technical Indicator)</h3>
              <div className="st-stack" style={{ gap: 10 }}>
                <div className="mc-card" style={{ padding: 0 }}>
                  <LabelStrip
                    label={{ name: 'Kitchen reno', color: '#d94154', extra: 0 }}
                    meta="pinterest.com"
                    metaIcon={<SiteIcon brand="pinterest" />}
                    date="Dec 12"
                  />
                </div>
                <div className="mc-card" style={{ padding: 0 }}>
                  <LabelStrip
                    label={{ name: 'Type & grids', color: '#008bb8', extra: 2 }}
                    meta="x.com"
                    metaIcon={<SiteIcon brand="x" />}
                    date="2h"
                  />
                </div>
                <div className="mc-card" style={{ padding: 0 }}>
                  <LabelStrip
                    label={{ name: 'Watch later', color: '#0052ff', extra: 0 }}
                    meta="youtube.com"
                    metaIcon={<SiteIcon brand="youtube" />}
                  />
                </div>
                <div className="mc-card" style={{ padding: 0 }}>
                  <LabelStrip label={{ name: null, color: null, extra: 0 }} meta="inkandswitch.com" date="Dec 10" />
                </div>
              </div>
            </div>
          </div>

          {/* Menus, Toasts & Focus Ring Gallery */}
          <div className="st-grid-2">
            <div className="st-panel">
              <h3 className="st-panel-title">Command Menu &amp; Active Cursor Row</h3>
              <div className="mc-menu st-menu-demo" role="menu" aria-label="Card actions demo">
                <div className="mc-menu-search-wrap">
                  <Search size={14} aria-hidden="true" />
                  <input className="mc-menu-search" defaultValue="deck" readOnly aria-label="Filter menu" />
                </div>
                <div className="mc-mhd">Actions</div>
                <button type="button" className="mc-mi is-active" role="menuitem">
                  <span className="mc-mi-icon">
                    <FolderPlus size={14} aria-hidden="true" />
                  </span>
                  <span>Add to deck&hellip;</span>
                  <small>A</small>
                </button>
                <button type="button" className="mc-mi" role="menuitem">
                  <span className="mc-mi-icon">
                    <ExternalLink size={14} aria-hidden="true" />
                  </span>
                  <span>Open in background</span>
                  <small>⌘↵</small>
                </button>
                <button type="button" className="mc-mi" role="menuitem">
                  <span className="mc-mi-icon">
                    <Copy size={14} aria-hidden="true" />
                  </span>
                  <span>Copy URL</span>
                  <small>C</small>
                </button>
                <button type="button" className="mc-mi" role="menuitem">
                  <span className="mc-mi-icon">
                    <Share2 size={14} aria-hidden="true" />
                  </span>
                  <span>Share deck link</span>
                  <small>S</small>
                </button>
                <hr className="mc-msep" />
                <button type="button" className="mc-mi is-danger" role="menuitem">
                  <span className="mc-mi-icon">
                    <Trash2 size={14} aria-hidden="true" />
                  </span>
                  <span>Delete card</span>
                  <small>⌫</small>
                </button>
              </div>
            </div>

            <div className="st-panel">
              <h3 className="st-panel-title">Toasts &amp; First-Class Keyboard Focus Rings</h3>
              <div className="st-stack" style={{ gap: 12 }}>
                <div className="mc-toast st-toast-demo" role="status">
                  <span>Saved to Everything</span>
                </div>
                <div className="mc-toast st-toast-demo" role="status">
                  <span>Removed from Watch later</span>
                  <button type="button">Undo</button>
                </div>
                <div className="mc-toast st-toast-demo" role="status">
                  <span style={{ color: 'var(--mc-toast-warn)' }}>Offline &mdash; queued in change log</span>
                  <button type="button">Retry</button>
                </div>

                <h3 className="st-panel-title" style={{ marginTop: 10, marginBottom: 4 }}>
                  Visible Keyboard Focus (2px Solid Electric Blue)
                </h3>
                <div className="st-inline" style={{ gap: 14, padding: '4px 2px' }}>
                  <button type="button" className="mc-btn is-st-focus">
                    Focused Button
                  </button>
                  <button type="button" className="mc-ev-facet is-on is-st-focus">
                    Active Facet
                  </button>
                  <button type="button" className="mc-rb mc-pins-btn is-st-focus">
                    <Pin aria-hidden="true" />
                    <span>Pinned</span>
                  </button>
                  <div className="mc-card is-selected is-st-focus" style={{ padding: '6px 10px' }}>
                    <span className="mc-lab" style={{ color: 'var(--mc-pri-ink)' }}>
                      SELECTED + FOCUSED CARD
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Skeletons / Loading */}
          <div className="st-panel">
            <h3 className="st-panel-title">Loading &amp; Skeletons &mdash; Fast 950ms Technical Scanline Sweep</h3>
            <div className="st-grid-2" style={{ marginTop: 0 }}>
              <div style={{ maxHeight: 280, overflow: 'hidden' }}>
                <CardsSkeleton view="grid" />
              </div>
              <div>
                <CardsSkeleton view="list" />
              </div>
            </div>
          </div>
        </LabSection>

        {/* ==================================================================
         * SECTION C1: REAL KEY SCREENS — PHONE 390×844 FIRST
         * ================================================================ */}
        <LabSection
          id="phone"
          code="03"
          title="Phone PWA Screens (390×844)"
          note="Phone first · Same layout, same controls, 44px touch targets · Real app on fixtures"
          only={only}
        >
          <div className="st-frames">
            <Frame title="Everything · Cozy (390×844)" path="/everything?view=grid" theme={theme} density="cozy" phone nobuild />
            <Frame title="Everything · Compact (390×844)" path="/everything?view=grid" theme={theme} density="compact" phone nobuild />
            <Frame title="Journal / Timeline (390×844)" path="/everything?view=timeline" theme={theme} density="compact" phone nobuild />
            <Frame title="Decks (390×844)" path="/decks" theme={theme} density="compact" phone nobuild />
            <Frame title="Card Detail (390×844)" path="/everything?view=grid&link=ln-4" theme={theme} density="cozy" phone nobuild />
            <Frame title="Public Share Page (390×844)" path={`/d/${LAB_SHARE_TOKEN}`} theme={theme} density="compact" phone />
          </div>
        </LabSection>

        {/* ==================================================================
         * SECTION C2: REAL KEY SCREENS — DESKTOP 1440×900
         * ================================================================ */}
        <LabSection
          id="desktop"
          code="04"
          title="Desktop Screens (1440×900)"
          note="Scaled preview · Click Open ↗ for full-resolution 1440×900 interactive inspection"
          only={only}
        >
          <div className="st-frames">
            <Frame
              title="Everything + Deck Builder Open (1440×900)"
              path="/everything?view=grid&build=dk-watch"
              theme={theme}
              density="compact"
              delayMs={350}
            />
            <Frame title="Everything · Cozy (1440×900)" path="/everything?view=grid" theme={theme} density="cozy" nobuild />
            <Frame title="Card Detail (1440×900)" path="/everything?view=grid&link=ln-4" theme={theme} density="cozy" nobuild />
            <Frame title="Decks (1440×900)" path="/decks" theme={theme} density="compact" nobuild />
            <Frame title="Public Share Page (1440×900)" path={`/d/${LAB_SHARE_TOKEN}`} theme={theme} density="compact" />
          </div>
        </LabSection>
      </main>
    </div>
  );
}

export default SpeedTerminalLab;
