// Resolve the skin before the first layout pass, including the grid's scroll parent.
import '../boot';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Moon, Sun } from 'lucide-react';

const scenes = { everything: 'Everything', builder: 'Builder', detail: 'Card detail', decks: 'Decks', share: 'Share', grid: 'App grid' };
type Scene = keyof typeof scenes;

export function Gallery({ theme, tokens }: { theme: string; tokens: ReactNode }) {
  const [params] = useSearchParams();
  const requested = params.get('screen') ?? '';
  const [scene, setScene] = useState<Scene>(Object.keys(scenes).includes(requested) ? (requested as Scene) : 'everything');
  const [cozy, setCozy] = useState(params.get('density') === 'cozy');
  const [calm, setCalm] = useState(params.get('dial') === 'calm');
  const dial = calm ? 'calm' : 'lively';
  const path = (intensity: string) => {
    const base = scene === 'grid' ? '/everything?view=grid&lab=round-3&' : `/lab/round-3/${scene}?`;
    return `${base}theme=${theme}&dial=${intensity}&density=${cozy ? 'cozy' : 'compact'}`;
  };
  if (params.get('only') === 'tokens') return <main className="lab-page">{tokens}</main>;
  return (
    <main className="r3-gallery">
      <header>
        <a href="/lab">Design lab</a>
        <h1>Round 3 · Pocket Cards</h1>
        <a href={`?screen=${scene}&density=${cozy ? 'cozy' : 'compact'}&dial=${dial}&theme=${theme === 'dark' ? 'light' : 'dark'}`}>
          {theme === 'dark' ? <Sun /> : <Moon />}
          {theme === 'dark' ? 'Light' : 'Dark'}
        </a>
      </header>
      <nav aria-label="Preview">
        {Object.entries(scenes).map(([id, name]) => (
          <button key={id} aria-pressed={scene === id} onClick={() => setScene(id as Scene)}>
            {name}
          </button>
        ))}
        {['everything', 'builder', 'grid'].includes(scene) && (
          <div className="r3-row">
            <button aria-pressed={!cozy} onClick={() => setCozy(false)}>
              Compact
            </button>
            <button aria-pressed={cozy} onClick={() => setCozy(true)}>
              Cozy
            </button>
          </div>
        )}
      </nav>
      <div className="r3-comparison">
        {['calm', 'lively'].map((mode, i) => (
          <figure key={mode}>
            <figcaption>
              <b>{i ? 'Lively' : 'Calm'}</b>
              <a href={path(mode)}>
                Open full size <ArrowUpRight />
              </a>
            </figcaption>
            <iframe title={`${scenes[scene]} · ${mode}`} src={path(mode)} width="390" height="844" />
          </figure>
        ))}
      </div>
      <div className="r3-row r3-desktop-label">
        <b>Desktop</b>
        <button aria-pressed={calm} onClick={() => setCalm(true)}>
          Calm
        </button>
        <button aria-pressed={!calm} onClick={() => setCalm(false)}>
          Lively
        </button>
        <a href={path(dial)}>
          Open full size <ArrowUpRight />
        </a>
      </div>
      <iframe className="r3-desktop-frame" title="Desktop" src={path(dial)} loading="lazy" height="900" />
      <details className="lab-page">
        <summary>Design tokens</summary>
        {tokens}
      </details>
    </main>
  );
}
