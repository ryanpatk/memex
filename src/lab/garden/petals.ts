/*
 * The garden's palette and beds (src/lab/garden/README.md). Six flowers, each
 * a hue and a form. A flower only ever says which bed (deck) something is in;
 * the app's own signal (royal blue, visited-link purple in the dark) stays the
 * one colour that means “press me”.
 *
 * garden.css carries the same values as `--gd-<flower>` and
 * `--gd-<flower>-ink`; garden.test.ts fails if the two drift or a word drops
 * under WCAG AA.
 */

export const FLOWERS = ['cornflower', 'iris', 'poppy', 'marigold', 'rose', 'sage'] as const;
export type Flower = (typeof FLOWERS)[number];

export interface Hue {
  name: string;
  /** Fills: dots, petals, rings. Never the only cue: the bed's name or the season is always beside it, and each flower has its own form. */
  light: string;
  dark: string;
  /** Words in the hue: at least 4.5:1. */
  lightInk: string;
  darkInk: string;
}

export const HUES: Record<Flower, Hue> = {
  cornflower: { name: 'Cornflower', light: '#3f6be8', dark: '#7d9dff', lightInk: '#2a51c4', darkInk: '#a3baff' },
  iris: { name: 'Iris', light: '#8b4fd9', dark: '#b88aff', lightInk: '#6d35b8', darkInk: '#cfb0ff' },
  poppy: { name: 'Poppy', light: '#ea4e30', dark: '#ff7a5c', lightInk: '#b5341a', darkInk: '#ffa48f' },
  marigold: { name: 'Marigold', light: '#e89a10', dark: '#ffbe47', lightInk: '#855000', darkInk: '#ffd07a' },
  rose: { name: 'Peony', light: '#e0508c', dark: '#ff86b4', lightInk: '#ad2a62', darkInk: '#ffabcb' },
  sage: { name: 'Sage', light: '#5f9468', dark: '#8fc596', lightInk: '#3b6a45', darkInk: '#abd6b0' },
};

export interface Bed {
  id: string;
  name: string;
  flower: Flower;
  /** A living bed plants itself: its rule, as you would type it in the search field. */
  rule?: string;
}

/** Nineteen beds. Neighbours never share a flower, so the row reads as a border in bloom. */
export const BEDS: readonly Bed[] = [
  { id: 'quiet', name: 'Quiet tools', flower: 'cornflower', rule: 'calm -crypto' },
  { id: 'glaze', name: 'Glaze & kiln', flower: 'poppy' },
  { id: 'type', name: 'Type specimens', flower: 'iris' },
  { id: 'supper', name: 'Slow suppers', flower: 'marigold' },
  { id: 'colour', name: 'Colour theory', flower: 'rose', rule: 'colour type:link' },
  { id: 'botany', name: 'Botany', flower: 'sage', rule: 'site:fieldguide.example' },
  { id: 'maps', name: 'Maps & charts', flower: 'cornflower' },
  { id: 'lamps', name: 'Light & lamps', flower: 'marigold' },
  { id: 'local', name: 'Local-first', flower: 'iris', rule: '"local-first" last month' },
  { id: 'press', name: 'Letterpress', flower: 'rose' },
  { id: 'signs', name: 'Wayfinding', flower: 'poppy' },
  { id: 'walks', name: 'Long walks', flower: 'sage' },
  { id: 'dials', name: 'Knobs & dials', flower: 'cornflower' },
  { id: 'weave', name: 'Weaving', flower: 'rose' },
  { id: 'houses', name: 'Small houses', flower: 'marigold' },
  { id: 'sound', name: 'Field recording', flower: 'iris', rule: 'type:video sound' },
  { id: 'repair', name: 'Repair', flower: 'poppy' },
  { id: 'plots', name: 'Garden plans', flower: 'sage' },
  { id: 'paper', name: 'Paper & ink', flower: 'cornflower' },
];

export const bedOf = (id: string | null): Bed | null => BEDS.find((bed) => bed.id === id) ?? null;

/* ---------- The flower's form: petals as plain geometry, on a 24-unit square ---------- */

export interface Petal {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Degrees, about the petal's own middle. */
  turn: number;
}

const ring = (n: number, distance: number, rx: number, ry: number, start = 0): Petal[] =>
  Array.from({ length: n }, (_, i) => {
    const turn = start + (360 / n) * i;
    const a = ((turn - 90) * Math.PI) / 180;
    return { cx: 12 + distance * Math.cos(a), cy: 12 + distance * Math.sin(a), rx, ry, turn };
  });

/** Each flower has its own count and shape, so beds are told apart by form as well as hue. */
export const PETALS: Record<Flower, Petal[]> = {
  cornflower: ring(8, 7.2, 1.55, 4.2),
  iris: ring(6, 6.6, 2.5, 4.6),
  poppy: ring(4, 5.6, 4.5, 4.5, 45),
  marigold: ring(12, 8.6, 1.75, 1.75),
  rose: ring(5, 6.4, 3.9, 4.3),
  sage: ring(6, 6.6, 1.9, 4.6, 30),
};
/** The flower's middle: a dot, sized so there is always a clear ring of ground around it. */
export const HEART: Record<Flower, number> = { cornflower: 2.1, iris: 1.5, poppy: 0, marigold: 4.4, rose: 1.7, sage: 1.4 };
