import '@fontsource-variable/geist-mono';
import './lab.css';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { NEON_LOGO_CONCEPTS, type NeonLogoConcept } from './marks';

/*
 * /lab/logo-neon — Thick line work placeholder-logo exploration (neon angle).
 * Purely local with fixtures only, no network, no Supabase.
 * Query params:
 *   ?theme=dark|light
 *   ?only=sheet|notch|deck|iris
 */

const Mark = ({ svg, size, color, label }: { svg: string; size: number; color?: string; label?: string }) => (
  <span
    className="ln-mark"
    style={{ width: size, height: size, color }}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    dangerouslySetInnerHTML={{ __html: svg }}
  />
);

const IconTile = ({
  svg,
  size,
  shape,
  variant,
  markScale = 0.74,
}: {
  svg: string;
  size: number;
  shape: 'squircle' | 'square';
  variant: 'blue' | 'blue-dark' | 'neutral' | 'white' | 'neutral-ink';
  markScale?: number;
}) => (
  <div className={`ln-icon-tile is-${shape} is-${variant}`} style={{ width: size, height: size }}>
    <Mark svg={svg} size={Math.round(size * markScale)} />
  </div>
);

const FaviconTile = ({ svg, size, variant }: { svg: string; size: number; variant: 'blue' | 'light' | 'dark' }) => {
  // Our 64x64 viewBox already carries ~10-12% margin, so 88% inside a blue tile keeps 16px bold and uncramped.
  const markPx = variant === 'blue' ? Math.round(size * 0.88) : size;
  return (
    <span className={`ln-fav-box is-${variant}`} style={{ width: size, height: size }}>
      <Mark svg={svg} size={markPx} />
    </span>
  );
};

const ConstructionGrid = ({ concept }: { concept: NeonLogoConcept }) => {
  const { bounds, circles, lines } = concept.gridGuides;
  const gridSteps = [0, 8, 16, 24, 32, 40, 48, 56, 64];
  const subSteps = [4, 12, 20, 28, 36, 44, 52, 60];
  return (
    <div className="ln-grid-card">
      <div className="ln-grid-stage" role="img" aria-label={`${concept.name} on 64 by 64 construction grid`}>
        <svg className="ln-grid-svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {subSteps.map((p) => (
            <g key={`sub-${p}`} stroke="currentColor" strokeOpacity="0.06" strokeWidth="0.25">
              <line x1={p} y1={0} x2={p} y2={64} />
              <line x1={0} y1={p} x2={64} y2={p} />
            </g>
          ))}
          {gridSteps.map((p) => (
            <g key={`maj-${p}`} stroke="currentColor" strokeOpacity="0.14" strokeWidth="0.3">
              <line x1={p} y1={0} x2={p} y2={64} />
              <line x1={0} y1={p} x2={64} y2={p} />
            </g>
          ))}
          {/* Optical bounding keyline */}
          <rect
            x={bounds.x}
            y={bounds.y}
            width={bounds.width}
            height={bounds.height}
            stroke="var(--ln-guide)"
            strokeOpacity="0.55"
            strokeWidth="0.4"
            strokeDasharray="1.5 1.2"
          />
          {circles?.map((c, i) => (
            <circle
              key={`c-${i}`}
              cx={c.cx}
              cy={c.cy}
              r={c.r}
              stroke="var(--ln-guide)"
              strokeOpacity="0.48"
              strokeWidth="0.35"
              strokeDasharray="1.5 1.2"
            />
          ))}
          {lines?.map((l, i) => (
            <line
              key={`l-${i}`}
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke="var(--ln-guide)"
              strokeOpacity="0.42"
              strokeWidth="0.35"
              strokeDasharray="1.2 1.2"
            />
          ))}
        </svg>
        <span className="ln-grid-mark ln-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: concept.svg }} />
      </div>
      <div className="ln-grid-notes">
        <div>
          <b>ViewBox:</b> {concept.viewBox} (4u sub-grid = 1px @ 16px)
        </div>
        <div>
          <b>Bounds:</b> {bounds.width.toFixed(1)} × {bounds.height.toFixed(1)}u
        </div>
        <div>
          <b>Band weight:</b> {concept.strokeUnits}u ({concept.strokePercent} of mark width)
        </div>
        <div>
          <b>Openings:</b> {concept.gapUnits}
        </div>
        <div>
          <b>Terminals:</b> {concept.terminals} · <b>Parts:</b> {concept.parts}
        </div>
        <div>
          <b>16px check:</b> {concept.faviconNote}
        </div>
      </div>
    </div>
  );
};

const ConceptSection = ({ concept }: { concept: NeonLogoConcept }) => (
  <article id={concept.id} className="ln-concept" aria-labelledby={`${concept.id}-heading`}>
    <header className="ln-concept-head">
      <div>
        <div className="ln-concept-title">
          <span className="ln-num">0{concept.index}</span>
          <h2 id={`${concept.id}-heading`}>{concept.name}</h2>
          <span className="ln-concept-metaphor">{concept.metaphor}</span>
        </div>
        <p className="ln-rationale">{concept.rationale}</p>
      </div>
      <dl className="ln-specs">
        <dt>Weight</dt>
        <dd>
          {concept.strokeUnits}u ({concept.strokePercent})
        </dd>
        <dt>Terminals</dt>
        <dd>{concept.terminals}</dd>
        <dt>Parts</dt>
        <dd>{concept.parts} shapes</dd>
        <dt>Grid</dt>
        <dd>{concept.viewBox}</dd>
        <dt>File</dt>
        <dd>{concept.id}.svg</dd>
      </dl>
    </header>

    {/* 1. App Icons at 180px and 96px */}
    <div className="ln-row">
      <div className="ln-row-label">
        <h3>App icons</h3>
        <p>180px &amp; 96px. White on #0135E1 blue and blue/ink on neutral. Shown in iOS squircle mask and raw square.</p>
      </div>
      <div className="ln-row-stack">
        <div className="ln-row-body">
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={180} shape="squircle" variant="blue" />
            <span className="ln-cap">180px · squircle · #fff on #0135E1</span>
          </div>
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={180} shape="square" variant="blue" />
            <span className="ln-cap">180px · square · #fff on #0135E1</span>
          </div>
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={180} shape="squircle" variant="neutral" />
            <span className="ln-cap">180px · squircle · #0135E1 on #f4f5f7</span>
          </div>
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={180} shape="square" variant="white" />
            <span className="ln-cap">180px · square · #0135E1 on #ffffff</span>
          </div>
        </div>
        <div className="ln-row-body">
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={96} shape="squircle" variant="blue" />
            <span className="ln-cap">96px · squircle · blue</span>
          </div>
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={96} shape="square" variant="blue" />
            <span className="ln-cap">96px · square · blue</span>
          </div>
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={96} shape="squircle" variant="neutral" />
            <span className="ln-cap">96px · squircle · neutral</span>
          </div>
          <div className="ln-cell">
            <IconTile svg={concept.svg} size={96} shape="square" variant="neutral-ink" />
            <span className="ln-cap">96px · square · ink</span>
          </div>
        </div>
      </div>
    </div>

    {/* 2. Favicons at 16, 32, 48 + 4x zoomed */}
    <div className="ln-row">
      <div className="ln-row-label">
        <h3>Favicons</h3>
        <p>True 16px, 32px &amp; 48px beside 4× zoomed copies, plus a live 16px browser-tab strip.</p>
      </div>
      <div className="ln-row-stack">
        <div className="ln-fav-group">
          {([16, 32, 48] as const).map((px) => (
            <div key={px} className="ln-fav-pair">
              <div className="ln-fav-samples">
                <div className="ln-cell">
                  <FaviconTile svg={concept.svg} size={px} variant="blue" />
                  <span className="ln-cap">{px}px tile</span>
                </div>
                <div className="ln-cell">
                  <FaviconTile svg={concept.svg} size={px} variant="light" />
                  <span className="ln-cap">{px}px mark</span>
                </div>
                <div className="ln-cell">
                  <div className="ln-fav-zoom-wrap">
                    <FaviconTile svg={concept.svg} size={px * 4} variant="blue" />
                  </div>
                  <span className="ln-cap">4× zoom ({px * 4}px)</span>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="ln-row-body">
          <div className="ln-cell">
            <div className="ln-tab-strip is-light">
              <div className="ln-tab">
                <FaviconTile svg={concept.svg} size={16} variant="blue" />
                <span>Everything · memex</span>
              </div>
              <div className="ln-tab">
                <Mark svg={concept.svg} size={16} color="#0135e1" />
                <span>Decks · memex</span>
              </div>
            </div>
            <span className="ln-cap">16px in light browser tabs (tile vs bare mark)</span>
          </div>
          <div className="ln-cell">
            <div className="ln-tab-strip is-dark">
              <div className="ln-tab">
                <FaviconTile svg={concept.svg} size={16} variant="blue" />
                <span>Everything · memex</span>
              </div>
              <div className="ln-tab">
                <Mark svg={concept.svg} size={16} color="#ffffff" />
                <span>Decks · memex</span>
              </div>
            </div>
            <span className="ln-cap">16px in dark browser tabs</span>
          </div>
        </div>
      </div>
    </div>

    {/* 3. Monochrome & Dark Mode */}
    <div className="ln-row">
      <div className="ln-row-label">
        <h3>Monochrome &amp; dark</h3>
        <p>Single-ink #111317 / white stress test, plus dark-mode #1A4FFF and white on #0a0b0e / #111317.</p>
      </div>
      <div className="ln-swatch-row">
        <div className="ln-cell">
          <div className="ln-plate is-on-white">
            <Mark svg={concept.svg} size={64} />
          </div>
          <span className="ln-cap">#111317 on #fff</span>
        </div>
        <div className="ln-cell">
          <div className="ln-plate is-on-ink">
            <Mark svg={concept.svg} size={64} />
          </div>
          <span className="ln-cap">#fff on #111317</span>
        </div>
        <div className="ln-cell">
          <div className="ln-plate is-dark-blue-950">
            <Mark svg={concept.svg} size={64} />
          </div>
          <span className="ln-cap">#1A4FFF on #0a0b0e</span>
        </div>
        <div className="ln-cell">
          <div className="ln-plate is-dark-white-950">
            <Mark svg={concept.svg} size={64} />
          </div>
          <span className="ln-cap">#fff on #0a0b0e</span>
        </div>
        <div className="ln-cell">
          <div className="ln-plate is-dark-blue-900">
            <Mark svg={concept.svg} size={64} />
          </div>
          <span className="ln-cap">#1A4FFF on #111317</span>
        </div>
        <div className="ln-cell">
          <div className="ln-plate is-dark-white-blue">
            <Mark svg={concept.svg} size={64} />
          </div>
          <span className="ln-cap">#fff on #1A4FFF</span>
        </div>
      </div>
    </div>

    {/* 4. Horizontal Lockup */}
    <div className="ln-row">
      <div className="ln-row-label">
        <h3>Horizontal lockup</h3>
        <p>Inter Variable 640, -0.045em tracking. Shown at hero (30px) and top-bar (18px) scales on light and dark.</p>
      </div>
      <div className="ln-lockup-grid">
        <div className="ln-lockup-panel is-light">
          <div className="ln-lockup is-hero" translate="no">
            <Mark svg={concept.svg} size={34} color="#0135e1" />
            <span className="ln-lockup-word">memex</span>
          </div>
          <div className="ln-row-body">
            <div className="ln-lockup is-bar" translate="no">
              <Mark svg={concept.svg} size={20} color="#0135e1" />
              <span className="ln-lockup-word">memex</span>
            </div>
            <div className="ln-lockup is-bar" translate="no">
              <Mark svg={concept.svg} size={20} color="#111317" />
              <span className="ln-lockup-word">memex</span>
            </div>
          </div>
        </div>
        <div className="ln-lockup-panel is-dark">
          <div className="ln-lockup is-hero" translate="no">
            <Mark svg={concept.svg} size={34} color="#1a4fff" />
            <span className="ln-lockup-word">memex</span>
          </div>
          <div className="ln-row-body">
            <div className="ln-lockup is-bar" translate="no">
              <Mark svg={concept.svg} size={20} color="#1a4fff" />
              <span className="ln-lockup-word">memex</span>
            </div>
            <div className="ln-lockup is-bar" translate="no">
              <Mark svg={concept.svg} size={20} color="#f1f3f6" />
              <span className="ln-lockup-word">memex</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    {/* 5. Construction Grid */}
    <div className="ln-row">
      <div className="ln-row-label">
        <h3>Construction grid</h3>
        <p>64×64 keyline grid (8u major, 4u minor). Every band and opening sized for 16px survival.</p>
      </div>
      <ConstructionGrid concept={concept} />
    </div>
  </article>
);

const CropsSheet = () => (
  <section id="sheet" className="ln-sheet" aria-label="All three concepts comparison sheet">
    <header className="ln-sheet-header">
      <h1>Memex placeholder logo — neon (thick-stroke pictograms)</h1>
      <p>3 concepts · 64×64 grid · 14.7–18.2% stroke weight · 2–3 parts</p>
    </header>
    {NEON_LOGO_CONCEPTS.map((c) => (
      <div key={c.id} className="ln-sheet-row">
        <div className="ln-sheet-name">
          <span className="ln-num">0{c.index}</span>
          <h2>{c.name}</h2>
          <p>
            {c.metaphor}
            <br />
            {c.strokeUnits}u ({c.strokePercent}) · {c.terminals} · {c.parts} parts
          </p>
        </div>
        <div className="ln-cell">
          <IconTile svg={c.svg} size={96} shape="squircle" variant="blue" />
          <span className="ln-cap">96px blue</span>
        </div>
        <div className="ln-cell">
          <IconTile svg={c.svg} size={96} shape="squircle" variant="neutral" />
          <span className="ln-cap">96px neutral</span>
        </div>
        <div className="ln-cell">
          <div className="ln-fav-samples">
            <FaviconTile svg={c.svg} size={16} variant="blue" />
            <FaviconTile svg={c.svg} size={32} variant="blue" />
            <FaviconTile svg={c.svg} size={48} variant="blue" />
            <div className="ln-fav-zoom-wrap">
              <FaviconTile svg={c.svg} size={64} variant="blue" />
            </div>
          </div>
          <span className="ln-cap">16 / 32 / 48px + 16px @ 4×</span>
        </div>
        <div className="ln-row-stack">
          <div className="ln-lockup-panel is-light" style={{ padding: '12px 16px' }}>
            <div className="ln-lockup is-bar" translate="no">
              <Mark svg={c.svg} size={22} color="#0135e1" />
              <span className="ln-lockup-word" style={{ fontSize: 20 }}>
                memex
              </span>
            </div>
          </div>
          <div className="ln-lockup-panel is-dark" style={{ padding: '12px 16px' }}>
            <div className="ln-lockup is-bar" translate="no">
              <Mark svg={c.svg} size={22} color="#1a4fff" />
              <span className="ln-lockup-word" style={{ fontSize: 20 }}>
                memex
              </span>
            </div>
          </div>
        </div>
      </div>
    ))}
  </section>
);

export const LabLogoNeon = () => {
  const [params] = useSearchParams();
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const only = params.get('only');

  useEffect(() => {
    document.title = 'Logo exploration: neon · design lab · memex';
  }, []);

  if (only === 'sheet') {
    return (
      <main className="ln-lab" data-theme={theme}>
        <CropsSheet />
      </main>
    );
  }

  const singleConcept = NEON_LOGO_CONCEPTS.find((c) => c.id === only);
  if (singleConcept) {
    return (
      <main className="ln-lab" data-theme={theme} style={{ paddingTop: 20 }}>
        <ConceptSection concept={singleConcept} />
      </main>
    );
  }

  return (
    <main className="ln-lab" data-theme={theme}>
      <header className="ln-head">
        <span className="ln-head-brand" translate="no">
          memex <span className="ln-badge">logo · neon</span>
        </span>
        <nav aria-label="Logo lab sections">
          <a href="#overview">Overview</a>
          {NEON_LOGO_CONCEPTS.map((c) => (
            <a key={c.id} href={`#${c.id}`}>
              0{c.index} {c.name}
            </a>
          ))}
          <a href="?only=sheet">Crops sheet</a>
          <a href="/lab/speed-combined">Speed combined</a>
        </nav>
        <a className="ln-theme-btn" href={`?theme=${theme === 'dark' ? 'light' : 'dark'}`}>
          {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </a>
      </header>

      <div className="ln-intro">
        <h1>Thick-stroke pictograms</h1>
        <p>
          Three placeholder-logo concepts for Memex on the speed-combined neutral + electric-blue palette (#0135E1 light, #1A4FFF dark). Each concept reduces a
          core Memex symbol—bookmark ribbon, card deck, memory lens—to 2–3 heavy flat-colour bands (14.7–18.2% stroke weight) on a 64×64 grid so the silhouette
          survives 16px favicons without losing character.
        </p>
        <div className="ln-meta-strip">
          <span>
            <b>Angle:</b> neon (bold pictograms)
          </span>
          <span>
            <b>Weight:</b> 14.7–18.2% of mark width
          </span>
          <span>
            <b>Wordmark:</b> Inter Variable 640, -0.045em
          </span>
          <span>
            <b>Accent:</b> #0135E1 / #1A4FFF
          </span>
        </div>
      </div>

      <section id="overview" className="ln-section" aria-labelledby="overview-h">
        <div className="ln-section-head">
          <h2 id="overview-h">Side-by-side overview</h2>
          <p>App icons (96px), favicons (16/32/48px + 4× zoom), and lockups at a glance.</p>
        </div>
        <div className="ln-overview-grid">
          {NEON_LOGO_CONCEPTS.map((c) => (
            <div key={c.id} className="ln-overview-card">
              <div className="ln-overview-top">
                <div className="ln-overview-title">
                  <span className="ln-num">0{c.index}</span>
                  <h3>{c.name}</h3>
                </div>
                <span className="ln-overview-spec">
                  {c.strokePercent} · {c.terminals} · {c.parts}p
                </span>
              </div>
              <div className="ln-overview-icons">
                <IconTile svg={c.svg} size={84} shape="squircle" variant="blue" />
                <IconTile svg={c.svg} size={84} shape="squircle" variant="neutral" />
                <IconTile svg={c.svg} size={84} shape="square" variant="blue-dark" />
              </div>
              <div className="ln-overview-favs">
                <FaviconTile svg={c.svg} size={16} variant="blue" />
                <FaviconTile svg={c.svg} size={32} variant="blue" />
                <FaviconTile svg={c.svg} size={48} variant="blue" />
                <div className="ln-fav-zoom-wrap" style={{ marginLeft: 'auto' }}>
                  <FaviconTile svg={c.svg} size={48} variant="light" />
                </div>
              </div>
              <p className="ln-overview-tagline">{c.tagline}</p>
            </div>
          ))}
        </div>
      </section>

      {NEON_LOGO_CONCEPTS.map((concept) => (
        <ConceptSection key={concept.id} concept={concept} />
      ))}
    </main>
  );
};
