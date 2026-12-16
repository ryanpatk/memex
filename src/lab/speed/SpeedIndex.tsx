import { useEffect } from 'react';
import { ArrowUpRight, Columns2, Monitor, Moon, Smartphone, Sun } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import Wordmark from '../../components/ui/Wordmark';
import './index.css';

const images = import.meta.glob<string>('./*/compare-*.png', { eager: true, query: '?url', import: 'default' });

// Each fixture is a before/after pair with its own caption and gutters.
// [image width, right gutter, bottom gutter, pixel ratio] lets us align the
// proposed screens at the same scale without making another set of PNGs.
const directions = [
  {
    id: 'combined', name: 'Combined', model: 'Claude Opus 5.5', port: 5474,
    summary: 'Instrument’s cards and type, Terminal’s corners, Glass’s light and one new blue.',
    phone: [1752, 64, 64, 2], desktop: [2976, 32, 32, 1],
  },
  {
    id: 'velocity', name: 'Velocity', model: 'Grok 4.7', port: 5470,
    summary: 'Cool aluminum, an italic wordmark and quick transitions under 120 ms.',
    phone: [1656, 32, 32, 2], desktop: [2928, 16, 16, 1],
  },
  {
    id: 'instrument', name: 'Instrument Panel', model: 'Claude Opus 5.5', port: 5471,
    summary: 'Fine rules and fixed-width figures keep dense information easy to scan.',
    phone: [1752, 64, 64, 2], desktop: [2976, 32, 32, 1],
  },
  {
    id: 'glass', name: 'Glass and Light', model: 'GPT-6.3 Astra', port: 5472,
    summary: 'Translucent controls float above opaque cards with soft, rounded edges.',
    phone: [852, 24, 24, 1], desktop: [2952, 24, 24, 1],
  },
  {
    id: 'terminal', name: 'Terminal-Grade', model: 'Gemini 4 Neon', port: 5473,
    summary: 'Sharp corners, monospaced details and blue focus rings for keyboard use.',
    phone: [1720, 56, 56, 2], desktop: [3040, 56, 56, 1],
  },
] as const;

export function SpeedIndex() {
  const [params, setParams] = useSearchParams();
  const desktop = params.get('screen') === 'desktop';
  const dark = params.get('theme') === 'dark';
  const paired = params.has('compare');
  const screen = desktop ? 'desktop-builder' : 'phone-cozy';
  const [width, height] = desktop ? [1440, 900] : [390, 844];

  useEffect(() => { document.title = 'Speed · Design lab · memex'; }, []);

  const choose = (key: string, value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { preventScrollReset: true });
  };

  return (
    <main className="speed-index" data-dark={dark} data-wide={desktop || paired} data-paired={paired}>
      <header>
        <a href="/lab"><Wordmark /> Design lab</a>
        <div className="speed-tools">
          <h1>Speed</h1>
          <div role="group" aria-label="Screen">
            <button aria-pressed={!desktop} onClick={() => choose('screen')}><Smartphone />Phone · Cozy</button>
            <button aria-pressed={desktop} onClick={() => choose('screen', 'desktop')}><Monitor />Desktop · Builder</button>
          </div>
          <button aria-pressed={paired} onClick={() => choose('compare', paired ? undefined : '1')}>
            <Columns2 />Show current
          </button>
          <button onClick={() => choose('theme', dark ? undefined : 'dark')}>
            {dark ? <Sun /> : <Moon />}{dark ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>
      <div className="speed-directions">
        {directions.map((direction) => {
          const [imageWidth, right, bottom, scale] = desktop ? direction.desktop : direction.phone;
          const src = images[`./${direction.id}/compare-${screen}${dark ? '-dark' : ''}.png`];
          const lab = `http://localhost:${direction.port}/lab/speed-${direction.id}`;
          return (
            <article key={direction.id}>
              <h2>
                <a href={dark ? lab + '?theme=dark' : lab} target="_blank" rel="noreferrer">
                  {direction.name} <ArrowUpRight aria-hidden="true" />
                </a>
              </h2>
              <p className="speed-model">{direction.model}</p>
              <p>{direction.summary}</p>
              <a className="speed-preview" href={src} target="_blank" rel="noreferrer"
                aria-label={`Open full comparison of Pocket Cards and ${direction.name} in a new tab`}
                style={{ aspectRatio: paired ? undefined : width / height }}>
                <img src={src} alt={`${direction.name} · ${desktop ? 'Desktop builder' : 'Phone Cozy'} · ${dark ? 'Dark' : 'Light'}`}
                  style={paired ? undefined : {
                    width: `${100 * imageWidth / (width * scale)}%`,
                    right: `${-100 * right / (width * scale)}%`,
                    bottom: `${-100 * bottom / (height * scale)}%`,
                  }} />
              </a>
            </article>
          );
        })}
      </div>
    </main>
  );
}
