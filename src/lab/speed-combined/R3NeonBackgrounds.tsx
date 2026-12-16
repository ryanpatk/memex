import '../boot';
import './lab.css';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Switch } from '../../components/cards/Controls';
import Wordmark from '../../components/ui/Wordmark';
import { Frame } from './LabCombined';
import { R3_CONCEPTS, type BgConcept } from './r3NeonConcepts';

/*
 * /lab/speed-combined-r3-neon/bg: Round 3 exploration of four richer,
 * blue-only background concepts (no green) with a full-page inline SVG grain
 * overlay (on/off), plus six industrial-grade character proposals (two live
 * toggles). Dev with fixtures only.
 */

interface CharacterIdea {
  id: string;
  title: string;
  proto?: 'reticles' | 'calibration';
  summary: string;
  detail: string;
}

const CHARACTER_IDEAS: readonly CharacterIdea[] = [
  {
    id: 'reticles',
    title: 'Optical Registration Reticles',
    proto: 'reticles',
    summary: 'Precision 7px corner L-brackets snap onto focused inputs and selected cards in 0ms.',
    detail: 'Pure CSS corner gradients (zero extra DOM, zero layout shift) plus a cool cobalt-tinted card hover hairline so scanning feels optical and locked-in.',
  },
  {
    id: 'calibration',
    title: 'Calibrated Hardware Details',
    proto: 'calibration',
    summary: 'Micro-etched ruler ticks along the top rail hairline, milled specular bevel on +, and a squared telemetry dot before the card count.',
    detail: 'Adds tactile hardware authority (repeating 8px/40px hairline ticks, subtle top highlight & recessed press detent on +, keycap bottom bevel on shortcuts) without touching layout.',
  },
  {
    id: 'detent',
    title: 'Tactile Micro-Switch Detent',
    summary: '0ms instant arrival paired with a crisp 0.5px inner shadow drop and 70ms mechanical release on primary and + keys.',
    detail: 'No scale bounce or spring overshoot — just the physical click of a calibrated hardware switch.',
  },
  {
    id: 'mono-spec',
    title: 'Avionics Mono Spec Readouts',
    summary: 'Uppercase Geist Mono metadata with slashed zeroes and hairline pipe separators (`14 CARDS | DEC 15 | PINTEREST.COM`).',
    detail: 'Turns counts, timestamps, and hosts into uniform tabular telemetry that never jitters when numbers update.',
  },
  {
    id: 'save-pulse',
    title: 'Instant-Save Telemetry LED',
    summary: 'A 5px squared electric-blue indicator beside the count flashes crisp cobalt for 600ms on every instant save.',
    detail: 'Visually reinforces the <2s capture promise with zero layout shift and calm slate neutrality at rest.',
  },
  {
    id: 'edge-focus',
    title: 'Cool Steel-Blue Hover Hairline',
    summary: 'Card borders shift from neutral hairline to 42% cobalt-steel on pointer hover, reserving full `#0135E1` for active selection and focus.',
    detail: 'Creates a clear three-step precision hierarchy: neutral rest -> steel-blue scan -> electric lock.',
  },
];

const isR3Slug = (v: string | null): v is BgConcept['slug'] => Boolean(v && R3_CONCEPTS.some((c) => c.slug === v));

export const R3NeonBackgrounds = () => {
  const [params, setParams] = useSearchParams();
  const onlyTheme = params.get('theme');
  const themes: readonly ('light' | 'dark')[] = onlyTheme === 'light' || onlyTheme === 'dark' ? [onlyTheme] : ['light', 'dark'];
  const selectedBg = params.get('bg');
  const activeBg = isR3Slug(selectedBg) ? selectedBg : null;
  const grain: 'on' | 'off' = params.get('grain') === 'off' ? 'off' : 'on';

  const rawChar = (params.get('char') ?? '')
    .split(/[,\s]+/)
    .filter((t): t is 'reticles' | 'calibration' => t === 'reticles' || t === 'calibration');
  const hasReticles = rawChar.includes('reticles');
  const hasCalibration = rawChar.includes('calibration');
  const charValue = rawChar.join(',');

  const visibleConcepts = activeBg ? R3_CONCEPTS.filter((c) => c.slug === activeBg) : R3_CONCEPTS;

  useEffect(() => {
    document.title = 'Round 3 Blue Backgrounds · Combined · design lab · memex';
  }, []);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const toggleChar = (token: 'reticles' | 'calibration', on: boolean) => {
    const set = new Set(rawChar);
    if (on) set.add(token);
    else set.delete(token);
    const joined = [...set].join(',');
    update({ char: joined || null });
  };

  const themeHref = (t: 'light' | 'dark' | null) => {
    const next = new URLSearchParams(params);
    if (t) next.set('theme', t);
    else next.delete('theme');
    const qs = next.toString();
    return qs ? `?${qs}` : '?';
  };

  return (
    <main className="sc-lab is-flat" data-shoot="">
      <header className="sc-head">
        <span className="mc-wm">
          <Wordmark />
        </span>
        <nav aria-label="Round 3 lab">
          <a href="#concepts">Concepts</a>
          <a href="#swatches">Swatches</a>
          <a href="#character">Character</a>
          <a href="/lab/speed-combined">Combined</a>
          <a href="/lab/speed-combined/bg">Original A/B/C</a>
        </nav>
        <div className="sc-r3-head-actions">
          <div className="mc-tg" role="group" aria-label="Theme">
            <a className="sc-r3-tg-link" href={themeHref(null)} aria-current={!onlyTheme ? 'true' : undefined}>
              Both
            </a>
            <a className="sc-r3-tg-link" href={themeHref('light')} aria-current={onlyTheme === 'light' ? 'true' : undefined}>
              Light
            </a>
            <a className="sc-r3-tg-link" href={themeHref('dark')} aria-current={onlyTheme === 'dark' ? 'true' : undefined}>
              Dark
            </a>
          </div>
        </div>
      </header>

      <div className="sc-intro sc-r3-intro">
        <p className="sc-r3-kicker">ROUND 3 · BLUE-ONLY EXPLORATION (NEON)</p>
        <h1>Bolder blue-only backgrounds + industrial character</h1>
        <p>
          Four distinct blue-only lighting concepts (zero green), each with a full-page inline SVG grain overlay (on/off) and verified WCAG AA contrast (&ge; 4.5:1). Every frame below is the live app in Phone Cozy (390&times;844).
        </p>
      </div>

      {/* Live interactive control strip */}
      <div className="sc-r3-toolbar" role="region" aria-label="Exploration controls">
        <div className="sc-r3-group">
          <span className="sc-r3-label">Concept (?bg=)</span>
          <div className="sc-r3-pills">
            <button type="button" className={`mc-ev-facet${!activeBg ? ' is-on' : ''}`} aria-pressed={!activeBg} onClick={() => update({ bg: null })}>
              All 4
            </button>
            {R3_CONCEPTS.map((c) => (
              <button key={c.slug} type="button" className={`mc-ev-facet${activeBg === c.slug ? ' is-on' : ''}`} aria-pressed={activeBg === c.slug} onClick={() => update({ bg: activeBg === c.slug ? null : c.slug })}>
                {c.slug}
              </button>
            ))}
          </div>
        </div>

        <div className="sc-r3-group">
          <span className="sc-r3-label">Full-page grain</span>
          <label className="sc-r3-toggle">
            <Switch checked={grain === 'on'} onChange={(on) => update({ grain: on ? 'on' : 'off' })} label="Full-page grain overlay" />
            <code>{grain === 'on' ? 'ON (144px SVG)' : 'OFF'}</code>
          </label>
        </div>

        <div className="sc-r3-group">
          <span className="sc-r3-label">Character prototypes</span>
          <div className="sc-r3-toggles">
            <label className="sc-r3-toggle">
              <Switch checked={hasReticles} onChange={(on) => toggleChar('reticles', on)} label="Optical reticles" />
              <span>Reticles</span>
            </label>
            <label className="sc-r3-toggle">
              <Switch checked={hasCalibration} onChange={(on) => toggleChar('calibration', on)} label="Calibrated hardware details" />
              <span>Calibration</span>
            </label>
          </div>
        </div>
      </div>

      {/* Phone Cozy frames */}
      <div id="concepts">
        {activeBg ? (
          <section className="sc-section" aria-label={visibleConcepts[0].name}>
            <header>
              <h2>{visibleConcepts[0].name}</h2>
              <p>
                <code>?bg={visibleConcepts[0].slug}&amp;grain={grain}</code> &mdash; {visibleConcepts[0].line}
              </p>
            </header>
            <div className="sc-frames">
              {themes.map((theme) => (
                <div key={theme} className="sc-variant">
                  <div className="sc-r3-meta">
                    <code>{theme.toUpperCase()} · GRAIN {grain.toUpperCase()}</code>
                    <span className="sc-r3-cr">
                      min {theme === 'light' ? (grain === 'on' ? visibleConcepts[0].contrast.lightOn : visibleConcepts[0].contrast.lightOff) : grain === 'on' ? visibleConcepts[0].contrast.darkOn : visibleConcepts[0].contrast.darkOff}
                    </span>
                  </div>
                  <Frame
                    phone
                    title={`${visibleConcepts[0].name} (${theme})`}
                    path="/everything?view=grid"
                    density="cozy"
                    theme={theme}
                    bg={visibleConcepts[0].slug}
                    grain={grain}
                    char={charValue}
                  />
                </div>
              ))}
            </div>
          </section>
        ) : (
          themes.map((theme) => (
            <section key={theme} className="sc-section" aria-label={`Phone Cozy · ${theme}`}>
              <header>
                <h2>Phone Cozy · {theme === 'dark' ? 'Dark' : 'Light'}</h2>
                <p>
                  Grain <strong>{grain}</strong>
                  {charValue ? ` · Character: ${charValue}` : ''} · Click dimensions on any frame to open full-screen.
                </p>
              </header>
              <div className="sc-r3-frames">
                {visibleConcepts.map((c) => {
                  const minCr = theme === 'light' ? (grain === 'on' ? c.contrast.lightOn : c.contrast.lightOff) : grain === 'on' ? c.contrast.darkOn : c.contrast.darkOff;
                  return (
                    <div key={c.slug} className="sc-variant">
                      <div className="sc-r3-meta">
                        <code>?bg={c.slug}</code>
                        <span className="sc-r3-cr">min {minCr}</span>
                      </div>
                      <p>{c.line}</p>
                      <Frame phone title={`${c.name}, ${theme}`} path="/everything?view=grid" density="cozy" theme={theme} bg={c.slug} grain={grain} char={charValue} />
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* Pure canvas swatches (no cards) */}
      <section id="swatches" className="sc-section" aria-labelledby="swatches-h">
        <header>
          <h2 id="swatches-h">Pure canvas plates</h2>
          <p>Lighting geometry and grain tooth unobstructed by cards, with live ink contrast readouts.</p>
        </header>
        <div className="sc-r3-swatches">
          {visibleConcepts.map((c) => (
            <div key={c.slug} className="sc-r3-swatch-pair">
              <div className="sc-r3-swatch-head">
                <strong>{c.name}</strong>
                <code>{c.geometry}</code>
              </div>
              <div className="sc-plates">
                {themes.map((theme) => (
                  <div
                    key={theme}
                    className={`sc-canvas is-r3 is-${c.slug}${theme === 'dark' ? ' is-dark' : ''}${grain === 'off' ? ' is-grain-off' : ''} sc-r3-canvas`}
                    style={{ color: theme === 'dark' ? '#f1f3f6' : '#111317' }}
                  >
                    <div className="sc-r3-canvas-top">
                      <span className="sc-r3-sample-ink" style={{ color: theme === 'dark' ? '#f1f3f6' : '#111317' }}>
                        Everything
                      </span>
                      <span className="sc-r3-sample-ink" style={{ color: theme === 'dark' ? '#adb4c0' : '#464d59' }}>
                        Decks
                      </span>
                      <span className="sc-r3-sample-ink is-mono" style={{ color: theme === 'dark' ? '#99a0ac' : '#4f5662' }}>
                        14 CARDS
                      </span>
                      <span className="sc-r3-sample-ink is-mono" style={{ color: theme === 'dark' ? '#7091ff' : '#0135e1' }}>
                        #0135E1
                      </span>
                    </div>
                    <span className="sc-r3-canvas-chip" style={{ background: theme === 'dark' ? '#111317' : '#ffffff', color: theme === 'dark' ? '#f1f3f6' : '#111317' }}>
                      <b>
                        {theme === 'dark' ? 'Dark' : 'Light'} · grain {grain}
                      </b>
                      <code>?bg={c.slug}&amp;grain={grain}</code>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Character proposals */}
      <section id="character" className="sc-section" aria-labelledby="character-h">
        <header>
          <h2 id="character-h">Character proposals · industrial, fast, precise, confident</h2>
          <p>Six targeted refinements that add hardware character without changing layout, adding neobrutalism, or slowing interaction. Two are live toggles above.</p>
        </header>
        <div className="sc-r3-chars">
          {CHARACTER_IDEAS.map((idea, idx) => {
            const isOn = idea.proto === 'reticles' ? hasReticles : idea.proto === 'calibration' ? hasCalibration : false;
            return (
              <article key={idea.id} className={`sc-r3-char-card${idea.proto ? ' is-proto' : ''}`}>
                <div className="sc-r3-char-top">
                  <code>{String(idx + 1).padStart(2, '0')}</code>
                  <h3>{idea.title}</h3>
                  {idea.proto ? (
                    <label className="sc-r3-toggle">
                      <Switch checked={isOn} onChange={(on) => toggleChar(idea.proto!, on)} label={`Toggle ${idea.title}`} />
                      <code>{isOn ? 'LIVE' : 'TRY'}</code>
                    </label>
                  ) : (
                    <span className="sc-r3-badge">PROPOSAL</span>
                  )}
                </div>
                <p className="sc-r3-char-summary">{idea.summary}</p>
                <p className="sc-r3-char-detail">{idea.detail}</p>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
};
