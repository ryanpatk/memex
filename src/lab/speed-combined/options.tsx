import { useSearchParams } from 'react-router-dom';
import { DECK_SELECTIONS } from './deckSelections';
import { LOGO_VERSIONS } from './logo';

/*
 * What the Combined lab can wear (read by src/lab/boot.ts, drawn by
 * canvas-blue.css and options.css), and the row of links that switches it.
 */
export const BLUES = [
  ['a1', 'Core', 'One dense electric core off the corner, falling fast.'],
  ['a2', 'Twin', 'Two lights in facing corners, so the page has a diagonal.'],
  ['a3', 'Navy', 'A navy middle in an electric ring: a ramp from deep to bright.'],
  ['a4', 'Edge', 'The top edge lit from end to end, like a panel, and faintly from below.'],
  ['a5', 'Horizon', 'A blue field closed by one precise line of light, eight degrees off level.'],
  ['a6', 'Flood', 'The whole page in blue, brightest at the corner.'],
] as const;
export const EARLIER = [
  ['a', 'Blue depth', 'The first blue-only version.'],
  ['b', 'Blue and green', 'The default. A blue core in a mint halo.'],
  ['c', 'Deeper, with grain', 'B pushed harder.'],
] as const;
export const GRAINS = ['off', 'low', 'med'] as const;
export const PLUSES = [
  ['filled', 'Filled', 'A blue key at the end of the field.'],
  ['divider', 'Divider', 'The glyph alone, past a hairline.'],
  ['expand', 'Expand', 'Tinted at rest. Click into the field: it fills and says Save.'],
] as const;
export const CHARACTER = [
  ['ticks', 'Ticks', 'A ruler on the lines that frame the page.'],
  ['mono', 'Mono', 'Places and filters in Geist Mono, decks numbered.'],
  ['focus', 'Focus', 'Corner marks close on what you aim at. Try Tab, or the pointer over a card.'],
  ['scan', 'Scan', 'One pass of light: the field when it wakes or saves, a picture under the pointer.'],
] as const;

type Group = 'theme' | 'bg' | 'grain' | 'plus' | 'char' | 'deckSel' | 'logo';
const GROUPS: Record<Group, { label: string; choices: { name: string; set: Record<string, string>; toggles?: boolean }[] }> = {
  theme: { label: 'Theme', choices: ['light', 'dark'].map((theme) => ({ name: theme, set: { theme } })) },
  bg: { label: 'Background', choices: [...BLUES, ...EARLIER].map(([bg, name]) => ({ name: `${bg} ${name}`, set: { bg } })) },
  grain: { label: 'Grain', choices: GRAINS.map((grain) => ({ name: grain, set: { grain } })) },
  plus: { label: '+', choices: [{ name: 'separate', set: { plus: 'separate', plusStyle: '' } }, ...PLUSES.map(([plusStyle]) => ({ name: plusStyle, set: { plus: 'inline', plusStyle } }))] },
  char: { label: 'Character', choices: CHARACTER.map(([char]) => ({ name: char, set: { char }, toggles: true })) },
  deckSel: { label: 'Open deck', choices: DECK_SELECTIONS.map(([deckSel]) => ({ name: deckSel, set: { deckSel } })) },
  logo: { label: 'Logo', choices: LOGO_VERSIONS.map(([logo]) => ({ name: logo, set: { logo } })) },
};

/** One row of links per option. Each keeps the rest of the address; a character switch adds to the others. */
export const OptionLinks = ({ show }: { show: readonly Group[] }) => {
  const [params] = useSearchParams();
  const worn = (params.get('char') ?? '').split(',').filter(Boolean);
  const characters = worn.includes('all') ? CHARACTER.map(([one]) => one as string) : worn;
  return (
    <nav className="sc-options" aria-label="Lab options">
      {show.map((group) => (
        <div key={group}>
          <b>{GROUPS[group].label}</b>
          {GROUPS[group].choices.map(({ name, set, toggles }) => {
            const on = toggles ? characters.includes(set.char) : Object.entries(set).every(([key, value]) => (params.get(key) ?? '') === value);
            const next = new URLSearchParams(params);
            const words = toggles ? { char: (on ? characters.filter((one) => one !== set.char) : [...characters, set.char]).join(',') } : on && group !== 'theme' ? Object.fromEntries(Object.keys(set).map((key) => [key, ''])) : set;
            for (const [key, value] of Object.entries(words)) {
              if (value) next.set(key, value);
              else next.delete(key);
            }
            return (
              <a key={name} href={`?${next}`} aria-current={on ? 'true' : undefined}>
                {name}
              </a>
            );
          })}
        </div>
      ))}
    </nav>
  );
};
