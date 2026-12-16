import '../boot';
import './lab.css';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import Wordmark from '../../components/ui/Wordmark';
import { Frame } from './LabCombined';
import { BLUES, EARLIER, GRAINS, OptionLinks } from './options';

/*
 * /lab/speed-combined/bg: every background behind the real app on made-up data
 * (design/explorations/speed-combined/canvas.css and canvas-blue.css).
 * `?theme=light|dark` shows one theme, `?grain=off|low|med` sets the six blue
 * ones, `?only=blue|grain|earlier` shows one group.
 */
export const Backgrounds = () => {
  const [params] = useSearchParams();
  const one = params.get('theme');
  const themes = one === 'light' || one === 'dark' ? [one] : ['light', 'dark'];
  const only = params.get('only');
  const grain = params.get('grain') ?? '';
  useEffect(() => {
    document.title = 'Backgrounds · Combined · design lab · memex';
  }, []);
  const wears = (bg: string, strength = grain) => new URLSearchParams({ bg, ...(strength && { grain: strength }) }).toString();
  return (
    <main className="sc-lab is-flat" data-shoot="">
      <header className="sc-head">
        <span className="mc-wm">
          <Wordmark />
        </span>
        <nav aria-label="Design lab">
          <a href="/lab/speed-combined">Combined</a>
        </nav>
      </header>
      <div className="sc-intro">
        <h1>Backgrounds</h1>
        <p>Six bolder versions in blue only, each under a fine grain, then the three from before. The full blue stays in the corner, behind keys that cover it.</p>
      </div>
      <OptionLinks show={['theme', 'grain']} />
      {themes.map((theme) => (
        <div key={theme}>
          {(!only || only === 'blue') && (
            <section className="sc-section" aria-labelledby={`blue-${theme}`}>
              <header>
                <h2 id={`blue-${theme}`}>Blue, {theme}</h2>
              </header>
              <div className="sc-frames">
                {BLUES.map(([bg, name, note]) => (
                  <div key={bg} className="sc-variant">
                    <p>{note}</p>
                    <Frame phone title={`${bg} · ${name}`} path="/everything?view=grid" density="cozy" theme={theme} options={wears(bg)} />
                  </div>
                ))}
              </div>
              <div className="sc-frames">
                {BLUES.map(([bg, name]) => (
                  <Frame key={bg} title={`${bg} · ${name}`} path="/everything?view=grid" theme={theme} options={wears(bg)} />
                ))}
              </div>
            </section>
          )}
          {(!only || only === 'grain') && (
            <section className="sc-section" aria-labelledby={`grain-${theme}`}>
              <header>
                <h2 id={`grain-${theme}`}>Grain, {theme}</h2>
                <p>The same background, a1, at each strength.</p>
              </header>
              <div className="sc-frames">
                {GRAINS.map((strength) => (
                  <Frame key={strength} phone title={`grain=${strength}`} path="/everything?view=grid" density="cozy" theme={theme} options={wears('a1', strength)} />
                ))}
              </div>
            </section>
          )}
          {(!only || only === 'earlier') && (
            <section className="sc-section" aria-labelledby={`earlier-${theme}`}>
              <header>
                <h2 id={`earlier-${theme}`}>Earlier, {theme}</h2>
                <p>Kept to compare. B is still what the lab wears unless told.</p>
              </header>
              <div className="sc-frames">
                {EARLIER.map(([bg, name, note]) => (
                  <div key={bg} className="sc-variant">
                    <p>{note}</p>
                    <Frame phone title={`${bg} · ${name}`} path="/everything?view=grid" density="cozy" theme={theme} options={wears(bg, '')} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ))}
    </main>
  );
};
