// Resolve the skin before the first layout pass, including the grid's scroll parent.
import '../boot';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import { Segmented, Switch } from './parts';

const scenes = { everything: 'Everything', builder: 'Builder', detail: 'Card detail', decks: 'Decks', share: 'Share', grid: 'App grid' };
type Scene = keyof typeof scenes;

/** The Round 4 review page: one direction, each screen in a phone frame and a desktop frame. */
export function Gallery({ theme, tokens }: { theme: string; tokens: ReactNode }) {
  const [params] = useSearchParams();
  const requested = params.get('screen') ?? '';
  const [scene, setScene] = useState<Scene>(Object.keys(scenes).includes(requested) ? (requested as Scene) : 'everything');
  const [cozy, setCozy] = useState(params.get('density') === 'cozy');
  const [worst, setWorst] = useState(params.get('data') === 'worst');
  const density = cozy ? 'cozy' : 'compact';
  const path = (more = '') => {
    const base = scene === 'grid' ? '/everything?view=grid&lab=round-4&' : `/lab/round-4/${scene}?`;
    return `${base}theme=${theme}&density=${density}${worst && scene !== 'grid' ? '&data=worst' : ''}${more}`;
  };
  // What a phone frame can't show in one picture gets a second one
  const phones: [string, string][] =
    scene === 'builder'
      ? [
          ['Tray shut', path()],
          ['Tray open', path('&tray=open')],
        ]
      : [[scenes[scene], path()]];
  if (params.get('only') === 'tokens') return <main className="lab-page">{tokens}</main>;
  return (
    <main className="r4-gallery">
      <header>
        <a className="r4-btn" href="/lab">
          Design lab
        </a>
        <h1>Round 4 · Pocket Cards</h1>
        <a className="r4-btn is-soft" href={`/lab/round-4/controls?theme=${theme}`}>
          <SlidersHorizontal />
          Controls
        </a>
        <a className="r4-btn is-soft" href={`?screen=${scene}&density=${density}${worst ? '&data=worst' : ''}&theme=${theme === 'dark' ? 'light' : 'dark'}`}>
          {theme === 'dark' ? <Sun /> : <Moon />}
          {theme === 'dark' ? 'Light' : 'Dark'}
        </a>
      </header>
      <nav aria-label="Preview">
        {Object.entries(scenes).map(([id, name]) => (
          <button type="button" className="r4-btn" key={id} aria-pressed={scene === id} onClick={() => setScene(id as Scene)}>
            {name}
          </button>
        ))}
        <span>
          {['everything', 'builder', 'grid'].includes(scene) && (
            <Segmented
              label="Density"
              value={density}
              options={[
                { id: 'compact', name: 'Compact' },
                { id: 'cozy', name: 'Cozy' },
              ]}
              onChange={(id) => setCozy(id === 'cozy')}
            />
          )}
          {scene !== 'grid' && (
            <Switch on={worst} onChange={setWorst}>
              Worst-case data
            </Switch>
          )}
        </span>
      </nav>
      <div className="r4-frames">
        {phones.map(([name, src]) => (
          <figure key={name}>
            <figcaption>
              <b>{name}</b>
              <a className="r4-btn" href={src}>
                Open full size <ArrowUpRight />
              </a>
            </figcaption>
            <iframe title={`Phone: ${name}`} src={src} width="390" height="844" />
          </figure>
        ))}
      </div>
      <div className="r4-row r4-desktop-label">
        <b>Desktop</b>
        <a className="r4-btn" href={path()}>
          Open full size <ArrowUpRight />
        </a>
      </div>
      <iframe className="r4-desktop-frame" title="Desktop" src={path()} loading="lazy" height="900" />
      <details className="lab-page">
        <summary>Design tokens</summary>
        {tokens}
      </details>
    </main>
  );
}
