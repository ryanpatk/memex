import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LOGO_MARKS, type LogoMark } from './marks';
import './lab.css';

/*
 * /lab/logo-grok — three placeholder monograms (thick line work).
 * Dev with made-up data only; the route is registered behind that flag.
 * `?theme=dark` flips the sheet. `?only=stride|hum|mix` and `?sheet=1`
 * are for screenshots. Nothing here is the live icon.
 */

const BLUE = '#0135E1';
const BLUE_DARK = '#1A4FFF';
const INK = '#111317';
const PAPER = '#ffffff';
const NEUTRAL = '#f4f5f7';
const NIGHT = '#0a0b0e';

const Mark = ({ svg, label }: { svg: string; label: string }) => (
  <span className="lg-mark" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />
);

const Face = ({ size, bg, color, svg, label, squircle }: { size: number; bg: string; color: string; svg: string; label: string; squircle?: boolean }) => (
  <div className={squircle ? 'lg-face is-squircle' : 'lg-face'} style={{ width: size, height: size, background: bg, color }}>
    <Mark svg={svg} label={label} />
  </div>
);

const Tile = ({ caption, ...face }: { caption: string; size: number; bg: string; color: string; svg: string; label: string; squircle?: boolean }) => (
  <figure className="lg-tile">
    <Face {...face} />
    <figcaption>
      {face.size}px {caption}
    </figcaption>
  </figure>
);

/** Raster of the mark at `size` CSS pixels, drawn again at 4× with smoothing off. */
const Zoom = ({ svg, size, color, bg, label }: { svg: string; size: number; color: string; bg: string; label: string }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const zoom = 4;
    canvas.width = size * zoom;
    canvas.height = size * zoom;
    let cancel = false;
    const xml = svg.replace('<svg', `<svg width="${size}" height="${size}"`).split('currentColor').join(color);
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
      if (cancel) return;
      const small = document.createElement('canvas');
      small.width = size;
      small.height = size;
      const src = small.getContext('2d');
      if (!src) return;
      src.fillStyle = bg;
      src.fillRect(0, 0, size, size);
      src.drawImage(img, 0, 0, size, size);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, size * zoom, size * zoom);
      canvas.dataset.painted = '1';
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      canvas.dataset.painted = '1';
      URL.revokeObjectURL(url);
    };
    img.src = url;
    return () => {
      cancel = true;
      URL.revokeObjectURL(url);
    };
  }, [svg, size, color, bg]);

  return (
    <figure className="lg-fav-pair">
      <div>
        <Face size={size} bg={bg} color={color} svg={svg} label={`${label} at ${size} pixels`} />
        <figcaption style={cap}>{size}px</figcaption>
      </div>
      <div>
        <canvas ref={ref} className="lg-zoom" data-zoom="" style={{ width: size * 4, height: size * 4 }} aria-label={`${label} at ${size} pixels, enlarged 4 times`} />
        <figcaption style={cap}>{size}×4</figcaption>
      </div>
    </figure>
  );
};

const cap: CSSProperties = { marginTop: 6, color: 'var(--lg-ink-3)', font: '400 11px/1.3 var(--lg-mono)' };

const Lockup = ({ mark, bg, word, glyph }: { mark: LogoMark; bg: string; word: string; glyph: string }) => (
  <div className="lg-lockup" style={{ background: bg, color: word }}>
    <span className="lg-lock-mark" style={{ color: glyph }}>
      <Mark svg={mark.svg} label={`${mark.name} mark`} />
    </span>
    <span className="lg-word" translate="no">
      memex
    </span>
  </div>
);

const Grid = ({ mark }: { mark: LogoMark }) => (
  <figure className="lg-tile">
    <div className="lg-gridtile">
      <svg className="lg-gridlines" viewBox="0 0 64 64" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <g key={i} stroke={BLUE} strokeOpacity={i % 2 === 0 ? 0.45 : 0.18} strokeWidth="0.3">
            <line x1={i * 8} y1="0" x2={i * 8} y2="64" />
            <line x1="0" y1={i * 8} x2="64" y2={i * 8} />
          </g>
        ))}
        <rect x="4" y="4" width="56" height="56" fill="none" stroke={BLUE} strokeOpacity="0.8" strokeWidth="0.45" />
      </svg>
      <Mark svg={mark.svg} label={`${mark.name} on an 8 by 8 grid`} />
    </div>
    <figcaption>64 grid · keyline inset 4</figcaption>
  </figure>
);

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="lg-block">
    <h3>{title}</h3>
    <div className="lg-row">{children}</div>
  </div>
);

const Concept = ({ mark }: { mark: LogoMark }) => (
  <section className="lg-section" id={mark.id} aria-labelledby={`${mark.id}-h`}>
    <header>
      <h2 id={`${mark.id}-h`}>{mark.name}</h2>
      <p className="lg-meta">
        {mark.weight} of the mark width · {mark.terminals} · {mark.parts} parts · 64×64
      </p>
      <p className="lg-rationale">{mark.rationale}</p>
    </header>
    <Block title="App icon">
      <Tile size={180} bg={BLUE} color={PAPER} svg={mark.svg} label={`${mark.name} on blue`} squircle caption="squircle · white on blue" />
      <Tile size={180} bg={BLUE} color={PAPER} svg={mark.svg} label={`${mark.name} on blue, square`} caption="square · white on blue" />
      <Tile size={180} bg={NEUTRAL} color={BLUE} svg={mark.svg} label={`${mark.name} on neutral`} squircle caption="squircle · blue on neutral" />
      <Tile size={180} bg={NEUTRAL} color={BLUE} svg={mark.svg} label={`${mark.name} on neutral, square`} caption="square · blue on neutral" />
      <Tile size={96} bg={BLUE} color={PAPER} svg={mark.svg} label={`${mark.name}, 96, on blue`} squircle caption="squircle · white on blue" />
      <Tile size={96} bg={BLUE} color={PAPER} svg={mark.svg} label={`${mark.name}, 96, on blue, square`} caption="square · white on blue" />
      <Tile size={96} bg={NEUTRAL} color={BLUE} svg={mark.svg} label={`${mark.name}, 96, on neutral`} squircle caption="squircle · blue on neutral" />
      <Tile size={96} bg={NEUTRAL} color={BLUE} svg={mark.svg} label={`${mark.name}, 96, on neutral, square`} caption="square · blue on neutral" />
    </Block>
    <Block title="Favicon — same drawing, no separate small version">
      {[16, 32, 48].map((size) => (
        <span key={size} style={{ display: 'contents' }}>
          <Zoom svg={mark.svg} size={size} color={BLUE} bg={PAPER} label={mark.name} />
          <Zoom svg={mark.svg} size={size} color={PAPER} bg={BLUE} label={`${mark.name} on blue`} />
        </span>
      ))}
    </Block>
    <Block title="Monochrome">
      <Tile size={96} bg={PAPER} color={INK} svg={mark.svg} label={`${mark.name} in ink`} caption="ink on white" />
      <Tile size={96} bg={INK} color={PAPER} svg={mark.svg} label={`${mark.name} in white`} caption="white on ink" />
    </Block>
    <Block title="Dark">
      <Tile size={96} bg={NIGHT} color={BLUE_DARK} svg={mark.svg} label={`${mark.name} in dark blue`} caption="blue on #0a0b0e" />
      <Tile size={96} bg={INK} color={PAPER} svg={mark.svg} label={`${mark.name} in white on ink`} caption="white on #111317" />
      <Tile size={96} bg={NIGHT} color={PAPER} svg={mark.svg} label={`${mark.name} in white on night`} caption="white on #0a0b0e" />
      <Tile size={96} bg={BLUE_DARK} color={PAPER} svg={mark.svg} label={`${mark.name} on dark blue`} caption="white on #1A4FFF" />
      <Tile size={180} bg={NIGHT} color={BLUE_DARK} svg={mark.svg} label={`${mark.name} large, dark blue`} caption="blue on #0a0b0e" />
      <Tile size={180} bg={BLUE_DARK} color={PAPER} svg={mark.svg} label={`${mark.name} large, on dark blue`} caption="white on #1A4FFF" />
    </Block>
    <Block title="Lockup">
      <Lockup mark={mark} bg={PAPER} word={INK} glyph={BLUE} />
      <Lockup mark={mark} bg={NIGHT} word={PAPER} glyph={BLUE_DARK} />
    </Block>
    <Block title="Construction">
      <Grid mark={mark} />
    </Block>
  </section>
);

const Sheet = () => (
  <section className="lg-section" id="sheet" aria-labelledby="sheet-h">
    <header>
      <h2 id="sheet-h">Crops</h2>
      <p className="lg-rationale">Icon and favicon sizes for all three. The enlarged copies are the real 16, 32 and 48 pixel rasters, scaled with smoothing off.</p>
    </header>
    <div className="lg-sheet">
      {LOGO_MARKS.map((mark) => (
        <article className="lg-sheet-card" key={mark.id}>
          <h2>{mark.name}</h2>
          <p className="lg-meta">
            {mark.weight} · {mark.terminals}
          </p>
          <div className="lg-sheet-icons">
            <Face size={180} bg={BLUE} color={PAPER} svg={mark.svg} label={`${mark.name} icon`} />
            <Face size={96} bg={NEUTRAL} color={BLUE} svg={mark.svg} label={`${mark.name} on neutral`} />
          </div>
          <div className="lg-sheet-fav">
            {[16, 32, 48].map((size) => (
              <Zoom key={size} svg={mark.svg} size={size} color={INK} bg={PAPER} label={mark.name} />
            ))}
          </div>
        </article>
      ))}
    </div>
  </section>
);

export const LabLogoGrok = () => {
  const [params] = useSearchParams();
  const dark = params.get('theme') === 'dark';
  const only = params.get('only');
  const sheetOnly = params.get('sheet') === '1';
  const lab = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
    return () => root.removeAttribute('data-theme');
  }, [dark]);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const node = lab.current;
      if (!node) return;
      const zooms = [...node.querySelectorAll('canvas[data-zoom]')];
      if (zooms.length === 0 || zooms.every((canvas) => canvas.getAttribute('data-painted') === '1')) {
        node.dataset.lgReady = '1';
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [only, sheetOnly, dark]);

  const themeHref = (() => {
    const next = new URLSearchParams(params);
    if (dark) next.delete('theme');
    else next.set('theme', 'dark');
    const q = next.toString();
    return q ? `?${q}` : '?';
  })();

  const marks = LOGO_MARKS.filter((mark) => !only || mark.id === only);

  return (
    <main className={dark ? 'lg-lab is-dark' : 'lg-lab'} ref={lab} data-lg-ready="0">
      <header className="lg-head">
        <nav>
          <a href="#sheet">Crops</a>
          {LOGO_MARKS.map((mark) => (
            <a key={mark.id} href={`#${mark.id}`}>
              {mark.name}
            </a>
          ))}
        </nav>
        <Link className="lg-theme" to={themeHref}>
          {dark ? 'Light' : 'Dark'}
        </Link>
      </header>
      {!only && (
        <div className="lg-intro">
          <p className="lg-kicker">Placeholder logo · grok · monogram</p>
          <h1>Thick line, letterform</h1>
          <p>
            Three marks built from m and mx as heavy bands, for a speed-direction placeholder. One flat colour, no gradient, no shadow. The live icon, favicon and wordmark are unchanged.
          </p>
        </div>
      )}
      {!only && <Sheet />}
      {!sheetOnly && marks.map((mark) => <Concept key={mark.id} mark={mark} />)}
      {!only && !sheetOnly && (
        <section className="lg-choices">
          <h2>Choices</h2>
          <ul>
            <li>Stride’s peaks are flat bevels, not needle points. The sharp miters dropped out at 16px; the blunt cuts keep the M.</li>
            <li>Hum uses semicircular arches and round caps. The middle stem is stroked twice, in the same colour, so it stays the same weight as the others.</li>
            <li>Mix is the lightest stroke, 14%, so the m and the x keep a gap. Flat cuts throughout, matching Stride’s terminals and not Hum’s.</li>
          </ul>
        </section>
      )}
    </main>
  );
};
