import '../boot';
import './lab.css';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import Wordmark from '../../components/ui/Wordmark';
import { Frame } from './LabCombined';

const variants = [
  ['apex', 'Apex', 'A cobalt bloom in the upper right, balanced by a softer light below.'],
  ['datum', 'Datum', 'A narrow line of blue light just above the filters.'],
  ['slipstream', 'Slipstream', 'A diagonal shaft of light cuts across the header.'],
] as const;

export const BlueStudy = () => {
  const [params] = useSearchParams();
  const grain = params.get('grain') !== 'off';
  const selected = variants.find(([slug]) => slug === params.get('bg'));
  const href = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    return '?' + next.toString();
  };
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
          <a href={href('bg', '')}>All</a>
          {variants.map(([slug, name]) => (
            <a key={slug} href={href('bg', slug)} aria-current={selected?.[0] === slug ? 'page' : undefined}>{name}</a>
          ))}
          <a href={href('grain', grain ? 'off' : 'on')}>Turn grain {grain ? 'off' : 'on'}</a>
          <a href={href('theme', '')}>Both themes</a>
          <a href={href('theme', 'light')}>Light</a>
          <a href={href('theme', 'dark')}>Dark</a>
        </nav>
      </header>
      <div className="sc-intro">
        <h1>Blue backgrounds</h1>
        <p>Combined · Cozy · 390 × 844 · Grain {grain ? 'on' : 'off'}</p>
      </div>
      {themes.map((theme) => (
        <section key={theme} className="sc-section" aria-label={theme === 'dark' ? 'Dark' : 'Light'}>
          <div className="sc-frames">
            {(selected ? [selected] : variants).map(([bg, name, note]) => (
              <div key={bg} className="sc-variant">
                <p>{note}</p>
                <Frame phone title={`${name}, ${theme}`} path="/everything?view=grid" density="cozy" theme={theme} bg={`blue-${bg}${grain ? '' : '-smooth'}`} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
};
