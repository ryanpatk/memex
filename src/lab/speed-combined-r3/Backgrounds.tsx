import '../boot';
import '../speed-combined/lab.css';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import Wordmark from '../../components/ui/Wordmark';

/*
 * /lab/speed-combined-r3-grok/bg — four blue-only canvases on Combined,
 * phone Cozy, light and dark. ?bg= picks one. Grain is on unless ?grain=0.
 * ?marks=1 and ?plate=1 are the two character prototypes.
 */

const CONCEPTS = [
  ['ramp', 'Ramp', 'A vertical run: lit electric at the top, a denser blue paper toward the bottom, with a corner core.'],
  ['points', 'Points', 'Three blooms — top-right, left edge, bottom — on a blue field. No second hue.'],
  ['horizon', 'Horizon', 'A precise band across the upper quarter, like a gauge line, then a quieter field below.'],
  ['beam', 'Beam', 'A wide diagonal shaft of deeper blue, and a cooler counter-light in the far corner.'],
] as const;

type Slug = (typeof CONCEPTS)[number][0];
const isSlug = (value: string | null): value is Slug => CONCEPTS.some(([slug]) => slug === value);

const Frame = ({ title, theme, bg, grain, marks, plate }: { title: string; theme: string; bg: Slug; grain: boolean; marks: boolean; plate: boolean }) => {
  const [w, h] = [390, 844];
  const query = `lab=speed-combined-r3-grok&theme=${theme}&density=cozy&bg=${bg}&grain=${grain ? '1' : '0'}&marks=${marks ? '1' : '0'}&plate=${plate ? '1' : '0'}`;
  const src = `/everything?view=grid&${query}`;
  return (
    <figure className="sc-frame" style={{ width: w }}>
      <figcaption>
        <span>{title}</span>
        <a href={src} target="_blank" rel="noreferrer" aria-label={`Open ${title} in a new tab`}>
          {w}×{h}
        </a>
      </figcaption>
      <div style={{ width: w, height: h }}>
        <iframe title={title} name={`lab:speed-combined-r3-grok|${theme}|cozy|${bg}|${grain ? '1' : '0'}|${marks ? '1' : '0'}|${plate ? '1' : '0'}`} src={src} width={w} height={h} style={{ transform: 'scale(1)' }} />
      </div>
    </figure>
  );
};

export const Backgrounds = () => {
  const [params] = useSearchParams();
  const only = params.get('theme');
  const themes = only === 'light' || only === 'dark' ? [only] : ['light', 'dark'];
  const picked = params.get('bg');
  const concepts = isSlug(picked) ? CONCEPTS.filter(([slug]) => slug === picked) : CONCEPTS;
  const grain = params.get('grain') !== '0';
  const marks = params.get('marks') === '1';
  const plate = params.get('plate') === '1';

  const href = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams();
    if (only === 'light' || only === 'dark') next.set('theme', only);
    if (isSlug(picked)) next.set('bg', picked);
    if (!grain) next.set('grain', '0');
    if (marks) next.set('marks', '1');
    if (plate) next.set('plate', '1');
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const search = next.toString();
    return search ? `?${search}` : '?';
  };

  useEffect(() => {
    document.title = 'Blue backgrounds · Combined round 3 · design lab · memex';
  }, []);

  return (
    <main className="sc-lab is-flat" data-shoot="">
      <header className="sc-head">
        <span className="mc-wm">
          <Wordmark />
        </span>
        <nav aria-label="Design lab">
          <a href="/lab/speed-combined">Combined</a>
          <a href={href({ bg: null })} aria-current={!isSlug(picked) ? 'page' : undefined}>
            All
          </a>
          {CONCEPTS.map(([slug, name]) => (
            <a key={slug} href={href({ bg: slug })} aria-current={picked === slug ? 'page' : undefined}>
              {name}
            </a>
          ))}
          <a href={href({ grain: null })} aria-current={grain ? 'page' : undefined}>
            Grain on
          </a>
          <a href={href({ grain: '0' })} aria-current={!grain ? 'page' : undefined}>
            Grain off
          </a>
          <a href={href({ marks: marks ? null : '1' })} aria-current={marks ? 'page' : undefined}>
            Marks
          </a>
          <a href={href({ plate: plate ? null : '1' })} aria-current={plate ? 'page' : undefined}>
            Plate
          </a>
          <a href={href({ theme: null })}>Both</a>
          <a href={href({ theme: 'light' })}>Light</a>
          <a href={href({ theme: 'dark' })}>Dark</a>
        </nav>
      </header>
      <div className="sc-intro">
        <h1>Blue, richer</h1>
        <p>
          Four blue-only fields for Combined. Each one covers the page, with a fine grain over the whole ground unless Grain off is set. Phone, Cozy. Green stays out.
        </p>
      </div>
      {themes.map((theme) => (
        <section key={theme} className="sc-section" aria-label={theme === 'dark' ? 'Dark' : 'Light'}>
          <header>
            <h2>{theme === 'dark' ? 'Dark' : 'Light'}</h2>
            <p>{grain ? 'Grain on' : 'Grain off'}</p>
          </header>
          <div className="sc-frames">
            {concepts.map(([slug, name, note]) => (
              <div key={slug} className="sc-variant">
                <p>
                  <strong>{name}</strong> · ?bg={slug}. {note}
                </p>
                <Frame title={`${name}, ${theme}${grain ? ', grain' : ''}`} theme={theme} bg={slug} grain={grain} marks={marks} plate={plate} />
              </div>
            ))}
          </div>
        </section>
      ))}
      <section className="sc-section" aria-labelledby="character-h">
        <header>
          <h2 id="character-h">Character</h2>
          <p>Industrial, fast, precise. Two of these are on the frames when Marks or Plate is set.</p>
        </header>
        <ul className="r3-ideas">
          <li>
            <strong>Registration marks</strong>
            <span>8px hairline ticks in the four corners, ink at the third step. A plate on a jig. Toggle: Marks. No layout shift.</span>
          </li>
          <li>
            <strong>Plate stamp</strong>
            <span>A mono serial, MX-04 and the concept name, tracked, fixed on the count row. Toggle: Plate. It does not take a line of layout.</span>
          </li>
          <li>
            <strong>Machined focus</strong>
            <span>The focus ring becomes a 1px blue stroke, 2px outside the control, square to the 3px corner. No glow.</span>
          </li>
          <li>
            <strong>Gauge ticks</strong>
            <span>A short run of 1px ticks under the search, 32px apart, like a scale. Best on Horizon, where the band already reads as an instrument.</span>
          </li>
          <li>
            <strong>Rule travel</strong>
            <span>The active Everything / Decks underline moves to the new word in 140ms, with Combined’s existing ease. Once, no bounce.</span>
          </li>
          <li>
            <strong>Notch fiducial</strong>
            <span>The Neon Notch, drawn at 10px, stands in for a deck’s colour dot. One mark, the same blue, no second palette.</span>
          </li>
        </ul>
      </section>
    </main>
  );
};
