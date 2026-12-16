import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import '@fontsource-variable/geist-mono';
import { LOGO_MARKS } from '../logo-grok/marks';
import { CLAUDE_MARKS } from '../logo-claude/marks';
import draft from '../logo-astra/marks/draft.svg?raw';
import apex from '../logo-astra/marks/apex.svg?raw';
import relay from '../logo-astra/marks/relay.svg?raw';
import { NEON_LOGO_CONCEPTS } from '../logo-neon/marks';
import './index.css';

type Mark = { name: string; svg: string; favicon?: string };
const groups: { model: string; marks: readonly Mark[] }[] = [
  { model: 'Grok', marks: LOGO_MARKS },
  { model: 'Claude', marks: CLAUDE_MARKS },
  { model: 'Astra', marks: [
    { name: 'Draft', svg: draft },
    { name: 'Apex', svg: apex },
    { name: 'Relay', svg: relay },
  ] },
  { model: 'Neon', marks: NEON_LOGO_CONCEPTS },
];

function Ink({ mark, size, tile = false }: { mark: Mark; size: number; tile?: boolean }) {
  return <span className={tile ? 'li-tile' : 'li-ink'} aria-hidden="true"
    style={{ width: size, height: size }}
    dangerouslySetInnerHTML={{ __html: size === 16 && mark.favicon ? mark.favicon : mark.svg }} />;
}

function Pixels({ mark, size, blue }: { mark: Mark; size: number; blue: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const svg = size === 16 && mark.favicon ? mark.favicon : mark.svg;
  useEffect(() => {
    const canvas = ref.current!;
    const image = new Image();
    image.onload = () => {
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(image, 0, 0, size, size);
    };
    const source = svg.replace(/currentColor/g, blue)
      .replace('<svg ', `<svg width="${size}" height="${size}" `);
    image.src = 'data:image/svg+xml,' + encodeURIComponent(source);
    return () => { image.onload = null; };
  }, [svg, size, blue]);
  return <div>
    <div className="li-pair">
      <Ink mark={mark} size={size} />
      <canvas ref={ref} width={size} height={size} style={{ width: size * 4, height: size * 4 }} />
    </div>
    <small>{size} px · 4×</small>
  </div>;
}

export function LogoIndex() {
  const [params] = useSearchParams();
  const dark = params.get('theme') === 'dark';
  const blue = dark ? '#1A4FFF' : '#0135E1';
  return <main className="li-page" data-dark={dark} style={{ color: blue }}>
    <div className="li-wrap">
      <header>
        <h1>memex <span>Logo index</span></h1>
        <a href={dark ? '?' : '?theme=dark'}>{dark ? 'Light' : 'Dark'} theme</a>
      </header>
      <section aria-label="At a glance" className="li-glance">
        <h2>At a glance</h2>
        <div className="li-scroll">
          {groups.map(({ model, marks }) => <div className="li-group" key={model}>
            <small>{model}</small>
            {marks.map(mark => <a key={mark.name} href={'#' + mark.name.replace(' ', '-')} aria-label={model + ' ' + mark.name}>
              <Ink mark={mark} size={64} tile />
              <strong>{mark.name}</strong>
              <span className="li-pair"><Ink mark={mark} size={16} /><Ink mark={mark} size={32} /></span>
            </a>)}
          </div>)}
        </div>
      </section>
      {groups.map(({ model, marks }) => <section key={model}>
        <header>
          <h2>{model}</h2>
          <a href={'/lab/logo-' + model.toLowerCase() + (dark ? '?theme=dark' : '')}>Open {model} lab ↗</a>
        </header>
        <div className="li-grid">
          {marks.map(mark => <article key={mark.name} id={mark.name.replace(' ', '-')}>
            <header><h3>{mark.name}</h3><small>{model}</small></header>
            <div className="li-icons">
              {[96, 64].map(size => <Ink key={size} mark={mark} size={size} tile />)}
              {[64, 96].map(size => <Ink key={size} mark={mark} size={size} />)}
            </div>
            <div className="li-zoom">
              <Pixels size={16} mark={mark} blue={blue} />
              <Pixels size={32} mark={mark} blue={blue} />
            </div>
            <footer>
              <Ink mark={mark} size={40} />
              <div className="li-pair"><Ink mark={mark} size={36} />memex</div>
            </footer>
          </article>)}
        </div>
      </section>)}
    </div>
  </main>;
}
