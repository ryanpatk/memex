import '../boot';
import './lab.css';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import Wordmark from '../../components/ui/Wordmark';
import { Frame } from './LabCombined';

/*
 * /lab/speed-combined/bg: the background in three versions, behind the real
 * app on made-up data (design/explorations/speed-combined/canvas.css).
 * `?theme=light|dark` shows one theme.
 */
const VARIANTS = [
  ['a', 'A · Blue depth', 'The same light with no green in it.'],
  ['b', 'B · Blue and green', 'The default. A blue core in a mint halo, with a mint glow in the far corner.'],
  ['c', 'C · Deeper, with grain', 'B pushed harder, under a fine grain.'],
] as const;

export const Backgrounds = () => {
  const [params] = useSearchParams();
  const only = params.get('theme');
  const themes = only === 'light' || only === 'dark' ? [only] : ['light', 'dark'];
  useEffect(() => {
    document.title = 'Backgrounds · Combined · design lab · memex';
  }, []);
  return (
    <main className="sc-lab is-flat" data-shoot="">
      <header className="sc-head">
        <span className="mc-wm">
          <Wordmark />
        </span>
        <nav aria-label="Design lab">
          <a href="/lab/speed-combined">Combined</a>
          <a href="?">Both themes</a>
          <a href="?theme=light">Light</a>
          <a href="?theme=dark">Dark</a>
        </nav>
      </header>
      <div className="sc-intro">
        <h1>Backgrounds</h1>
        <p>The same screen with three versions of the light behind it. Blue stays the only colour that means something; green is only ever background.</p>
      </div>
      {themes.map((theme) => (
        <section key={theme} className="sc-section" aria-label={theme === 'dark' ? 'Dark' : 'Light'}>
          <div className="sc-frames">
            {VARIANTS.map(([bg, name, note]) => (
              <div key={bg} className="sc-variant">
                <p>{note}</p>
                <Frame phone title={`${name}, ${theme}`} path="/everything?view=grid" density="cozy" theme={theme} bg={bg} />
              </div>
            ))}
          </div>
          <div className="sc-frames">
            {VARIANTS.map(([bg, name]) => (
              <Frame key={bg} title={`${name}, desktop, ${theme}`} path="/everything?view=grid" theme={theme} bg={bg} />
            ))}
          </div>
        </section>
      ))}
    </main>
  );
};
