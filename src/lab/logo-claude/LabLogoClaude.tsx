/*
 * /lab/logo-claude: three placeholder-logo concepts in thick line work, around
 * memory and extension. Dev with made-up data only; nothing here touches the
 * live icons, favicon or wordmark. `?only=<id>` shows one concept, `?sheet=1`
 * the three side by side at icon and favicon sizes, `?theme=dark` the dark page.
 */
import { useEffect, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/geist-mono';
import './lab.css';
import { CLAUDE_MARKS, type LogoConcept } from './marks';

const Mark = ({ svg, size, label }: { svg: string; size: number; label?: string }) => (
  <span
    className="lc-mark"
    style={{ '--s': `${size}px` } as CSSProperties}
    {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    // Our own files, imported at build time
    dangerouslySetInnerHTML={{ __html: svg }}
  />
);

type Ink = 'on-blue' | 'blue' | 'ink' | 'on-ink' | 'on-blue-dark' | 'blue-dark' | 'white-dark';

const Icon = ({ mark, size, ink, square }: { mark: LogoConcept; size: number; ink: Ink; square?: boolean }) => (
  <span className={`lc-icon lc-${ink}${square ? ' is-square' : ''}`} style={{ '--i': `${size}px` } as CSSProperties}>
    <Mark svg={mark.svg} size={Math.round(size * 0.64)} />
  </span>
);

const FAVICONS = [16, 32, 48] as const;
const Favicons = ({ mark, dark }: { mark: LogoConcept; dark?: boolean }) => (
  <div className={`lc-favs ${dark ? 'lc-white-dark' : 'lc-blue'}`}>
    {FAVICONS.map((size) => {
      const svg = size === 16 ? mark.favicon : mark.svg;
      return (
        <figure key={size}>
          <div>
            <Mark svg={svg} size={size} />
            <PixelZoom svg={svg} size={size} />
          </div>
          <figcaption>{size}&nbsp;px, and 4×</figcaption>
        </figure>
      );
    })}
  </div>
);

/** The mark drawn at its true size into a canvas, then enlarged without smoothing: the pixels a tab shows. */
const PixelZoom = ({ svg, size }: { svg: string; size: number }) => (
  <canvas
    className="lc-zoom"
    width={size}
    height={size}
    style={{ width: size * 4, height: size * 4 }}
    aria-hidden
    ref={(canvas) => {
      if (!canvas) return;
      const img = new Image();
      img.onload = () => {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, size, size);
        ctx?.drawImage(img, 0, 0, size, size);
      };
      const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" color="${getComputedStyle(canvas).color}" `);
      img.src = `data:image/svg+xml,${encodeURIComponent(sized)}`;
    }}
  />
);

const Lockup = ({ mark, ink }: { mark: LogoConcept; ink: 'light' | 'dark' }) => (
  <div className={`lc-lockup is-${ink}`}>
    <Mark svg={mark.svg} size={52} />
    <span translate="no">memex</span>
  </div>
);

const Grid = ({ mark }: { mark: LogoConcept }) => (
  <div className="lc-grid">
    <svg viewBox="0 0 64 64" aria-hidden>
      {Array.from({ length: 17 }, (_, i) => (
        <path key={i} className={i % 8 === 0 ? 'is-key' : undefined} d={`M${i * 4} 0V64M0 ${i * 4}H64`} />
      ))}
      <circle cx="32" cy="32" r="32" />
    </svg>
    <Mark svg={mark.svg} size={288} label={`${mark.name} on its 64-unit grid`} />
  </div>
);

const Concept = ({ mark, index }: { mark: LogoConcept; index: number }) => (
  <section className="lc-concept" id={mark.id} aria-labelledby={`${mark.id}-name`}>
    <div className="lc-lead">
      <Grid mark={mark} />
      <div className="lc-words">
        <h2 id={`${mark.id}-name`}>
          {index + 1}. {mark.name}
        </h2>
        <p className="lc-line">{mark.line}</p>
        <p>{mark.rationale}</p>
        <dl>
          <dt>Weight</dt>
          <dd>{mark.stroke}</dd>
          <dt>Ends</dt>
          <dd>{mark.terminals}</dd>
          <dt>16&nbsp;px</dt>
          <dd>{mark.faviconNote}</dd>
        </dl>
      </div>
    </div>

    <h3>App icon</h3>
    <div className="lc-row">
      <Icon mark={mark} size={180} ink="on-blue" />
      <Icon mark={mark} size={96} ink="on-blue" />
      <Icon mark={mark} size={180} ink="blue" />
      <Icon mark={mark} size={96} ink="blue" />
      <Icon mark={mark} size={96} ink="on-blue" square />
      <Icon mark={mark} size={96} ink="blue" square />
    </div>

    <h3>Favicon</h3>
    <div className="lc-pair">
      <Favicons mark={mark} />
      <Favicons mark={mark} dark />
    </div>

    <div className="lc-pair">
      <div>
        <h3>One ink</h3>
        <div className="lc-row">
          <Icon mark={mark} size={96} ink="ink" />
          <Icon mark={mark} size={96} ink="on-ink" />
        </div>
      </div>
      <div>
        <h3>Dark mode</h3>
        <div className="lc-row">
          <Icon mark={mark} size={96} ink="blue-dark" />
          <Icon mark={mark} size={96} ink="white-dark" />
          <Icon mark={mark} size={96} ink="on-blue-dark" />
        </div>
      </div>
    </div>

    <h3>With the name</h3>
    <div className="lc-pair">
      <Lockup mark={mark} ink="light" />
      <Lockup mark={mark} ink="dark" />
    </div>
  </section>
);

const Sheet = () => (
  <div className="lc-sheet">
    {CLAUDE_MARKS.map((mark, i) => (
      <div key={mark.id}>
        <h2>
          {i + 1}. {mark.name}
        </h2>
        <div className="lc-row">
          <Icon mark={mark} size={180} ink="on-blue" />
          <Icon mark={mark} size={96} ink="blue" />
        </div>
        <Favicons mark={mark} />
        <Favicons mark={mark} dark />
        <Lockup mark={mark} ink="light" />
      </div>
    ))}
  </div>
);

export const LabLogoClaude = () => {
  const [params] = useSearchParams();
  const dark = params.get('theme') === 'dark';
  const only = params.get('only');
  const sheet = params.get('sheet') === '1';

  useEffect(() => {
    const before = document.title;
    document.title = 'Logo: memory and extension · memex lab';
    return () => {
      document.title = before;
    };
  }, []);

  const swap = new URLSearchParams(params);
  swap.set('theme', dark ? 'light' : 'dark');

  return (
    <main className={`lc-lab${dark ? ' is-dark' : ''}`}>
      {!only && (
        <header className="lc-head">
          <div>
            <h1>Memory and extension</h1>
            <p>Three placeholder logos in thick line work: one colour, two or three bands, nothing thin.</p>
          </div>
          <nav aria-label="Concepts">
            {!sheet &&
              CLAUDE_MARKS.map((mark) => (
                <a key={mark.id} href={`#${mark.id}`}>
                  {mark.name}
                </a>
              ))}
            <a href={`?${swap}`}>{dark ? 'Light' : 'Dark'}</a>
          </nav>
        </header>
      )}
      {sheet ? <Sheet /> : CLAUDE_MARKS.map((mark, i) => (!only || only === mark.id) && <Concept key={mark.id} mark={mark} index={i} />)}
    </main>
  );
};
