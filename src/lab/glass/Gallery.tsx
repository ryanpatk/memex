import '../boot';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Moon, Sun } from 'lucide-react';
import Wordmark from '../../components/ui/Wordmark';
import { LAB_SHARE_TOKEN } from '../data';
import { Components, Tokens } from './Sheets';
import './gallery.css';

const grid = '/everything?view=grid';
const share = `/d/${LAB_SHARE_TOKEN}`;
const detail = `${grid}&link=ln-4`;
const screens = [
  ['Everything · Cozy', grid, 'cozy'],
  ['Everything · Compact', grid, 'compact'],
  ['Timeline', '/everything?view=timeline', 'cozy'],
  ['Decks', '/decks', 'compact'],
  ['Card detail', detail, 'cozy'],
  ['Shared deck', share, 'compact'],
  ['Everything · Deck builder', `${grid}&build=dk-tiles`, 'compact', true],
  ['Card detail', detail, 'cozy', true],
  ['Shared deck', share, 'compact', true],
] as const;

// Scale only the viewport, never the app. Its media queries and virtual grid
// always see the target dimensions even in a narrow review window.
function Screen({ title, url, desktop }: { title: string; url: string; desktop: boolean }) {
  const [width, height] = desktop ? [1440, 900] : [390, 844];
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [width]);

  return (
    <figure className={desktop ? 'sg-wide' : undefined}>
      <figcaption>
        <a href={url} target="_blank" rel="noreferrer">{title} <ArrowUpRight size={16} /></a>
        <span>{width} × {height}</span>
      </figcaption>
      <div ref={box} style={{ aspectRatio: `${width} / ${height}` }}>
        <iframe title={`${title} · ${width}`} src={url} loading="lazy" width={width} height={height} style={{ transform: `scale(${scale})` }} />
      </div>
    </figure>
  );
}

export function GlassGallery({ theme }: { theme: string }) {
  const [params] = useSearchParams();
  const tab = params.get('only') || 'screens';
  const dark = theme === 'dark';
  return (
    <main className="sg-gallery">
      <header>
        <a href="/lab" aria-label="Design lab"><Wordmark /></a>
        <h1>Glass and Light</h1>
        <a className="mc-btn" href={`?only=${tab}&theme=${dark ? 'light' : 'dark'}`}>
          {dark ? <Sun /> : <Moon />} {dark ? 'Light' : 'Dark'}
        </a>
        <nav aria-label="Design sheets">
          {['Screens', 'Tokens', 'Components'].map((label) => (
            <a key={label} aria-current={tab === label.toLowerCase() ? 'page' : undefined} href={`?only=${label.toLowerCase()}&theme=${theme}`}>{label}</a>
          ))}
        </nav>
      </header>
      {tab === 'tokens' ? <Tokens /> : tab === 'components' ? <Components /> : (
        <div className="sg-screens">
          {screens.map(([title, path, density, desktop = false]) => (
            <Screen key={title + desktop} title={title} desktop={desktop}
              url={`${path}${path.includes('?') ? '&' : '?'}data=demo&lab=speed-glass&theme=${theme}&density=${density}`} />
          ))}
        </div>
      )}
    </main>
  );
}
