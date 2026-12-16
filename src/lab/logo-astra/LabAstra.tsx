import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import '@fontsource-variable/geist-mono';
import draft from './marks/draft.svg?raw';
import apex from './marks/apex.svg?raw';
import relay from './marks/relay.svg?raw';
import './lab.css';

const concepts = [
  { name: 'Draft', svg: draft, weight: '18.0%', description:
    'Three parallel strokes lean into the direction of travel. Dropping the middle stroke gives the m a deep notch that stays open at tab size.' },
  { name: 'Apex', svg: apex, weight: '15.6%', description:
    'Three lanes sweep through a quarter turn and exit on the same line. A constant ten-unit stroke carries the eye from the short vertical starts into a longer horizontal run.' },
  { name: 'Relay', svg: relay, weight: '19.2%', description:
    'Two arrowheads repeat at a fixed interval, like a shortcut for opening a deck at once. Broad diagonal bands frame a single zigzag of open space that points forward.' },
];

function Favicon({ svg, size }: { svg: string; size: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const image = new Image();
    image.onload = () => canvas.current?.getContext('2d')?.drawImage(image, 0, 0, size, size);
    image.src = 'data:image/svg+xml,' + encodeURIComponent(svg.replace('currentColor', '#0135e1')
      .replace('<svg ', `<svg width="${size}" height="${size}" `));
    return () => { image.onload = null; };
  }, [svg, size]);
  return <figure>
    <div>
      <span dangerouslySetInnerHTML={{ __html: svg }} style={{ width: size }} />
      <canvas ref={canvas} width={size} height={size} style={{ width: size * 4 }} />
    </div>
    <figcaption>{size} px / 4×</figcaption>
  </figure>;
}

export function LabAstra() {
  const [params] = useSearchParams();
  const dark = params.get('theme') === 'dark';
  return <main className="astra" data-dark={dark}>
    <header>
      <h1>memex <span>/</span> Motion studies</h1>
      <a href={dark ? '?theme=light' : '?theme=dark'}>{dark ? 'Light' : 'Dark'} mode</a>
    </header>
    {concepts.map(({ name, svg, weight, description }, index) => {
      const mark = <span className="as-mark" dangerouslySetInnerHTML={{ __html: svg }} />;
      return <section key={name}>
        <div className="as-title">
          <h2><small>0{index + 1}</small>{name}</h2>
          <p>{description}</p>
          <small>64 × 64 / {weight} / Flat cut</small>
        </div>
        <div className="as-proof">
          <div className="as-icons">
            {[180, 96].map(size => <div key={size}>
              {['blue', 'paper'].map(tone => <div key={tone} className={tone}
                style={{ width: size, height: size }}>{mark}</div>)}
              <small>{size} px · {size === 180 ? 'Masked' : 'Square'}</small>
            </div>)}
          </div>
          <div className="as-tabs">
            {[16, 32, 48].map(size => <Favicon key={size} size={size} svg={svg} />)}
          </div>
        </div>
        <div className="as-strip">
          {['light', 'dark'].map(tone => <div key={tone} className={tone}>{mark}memex</div>)}
          {['mono', 'reverse', 'night', 'electric'].map(tone => <div key={tone} className={tone}>{mark}</div>)}
        </div>
      </section>;
    })}
  </main>;
}
