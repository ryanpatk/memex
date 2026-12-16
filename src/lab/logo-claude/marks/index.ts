/*
 * The three marks as strings, for this lab and for any page that compares them
 * with other sets. Every SVG draws in `currentColor`, so the parent picks the ink.
 */
import clasp from './clasp.svg?raw';
import clasp16 from './clasp-16.svg?raw';
import openBook from './open-book.svg?raw';
import openBook16 from './open-book-16.svg?raw';
import register from './register.svg?raw';
import register16 from './register-16.svg?raw';

export interface LogoConcept {
  id: string;
  name: string;
  line: string;
  /** The master, on a 64 grid */
  svg: string;
  /** Redrawn on the 16 px grid; used at 16 px only */
  favicon: string;
  faviconNote: string;
  stroke: string;
  terminals: string;
  rationale: string;
}

export const CLAUDE_MARKS: LogoConcept[] = [
  {
    id: 'register',
    name: 'Register',
    line: 'A card moves forward; the ones before it stay in register behind.',
    svg: register,
    favicon: register16,
    faviconNote: 'One trailing plane instead of two, with a wider gap',
    stroke: 'Band 9 of 62 (15%), gap 4',
    terminals: 'Flat cut',
    rationale:
      'The card stack, reduced to one solid plane and two thick corner bands. The newest card leads and earlier ones trail it, so the same shape says memory and motion. Everything leans forward one unit in five, and every end is a straight cut.',
  },
  {
    id: 'open-book',
    name: 'Open Book',
    line: 'Two pages and a bookmark ribbon make a lowercase m.',
    svg: openBook,
    favicon: openBook16,
    faviconNote: 'Redrawn on whole pixels; ribbon one pixel wider than the pages',
    stroke: 'Band 12 of 60 (20%), gap 5',
    terminals: 'Flat cut, with a 45° ribbon notch',
    rationale:
      'An open book seen from its end: a page curving away on each side and the ribbon hanging between them. Three bands of one width also spell the m of memex, so it is the only mark here that carries the name. It is the heaviest of the three and the most upright: quick to recognise rather than drawn as movement.',
  },
  {
    id: 'clasp',
    name: 'Clasp',
    line: 'One hook, turned around and linked into itself: a saved link.',
    svg: clasp,
    favicon: clasp16,
    faviconNote: 'Stroke up to 3 px, gap down to 1 px',
    stroke: 'Stroke 10 of 58 (17%), gap 6',
    terminals: 'Rounded',
    rationale:
      'Two identical hooks hold each other without touching, part chain link and part paperclip. One is you, the other is the thing you kept. The line weight never changes and the gap stays even around every bend, so the eye runs through it in one pass, like a track.',
  },
];
