/*
 * Pocket Cards (Round 4 Memory Cards) design tokens as TS constants, for
 * clients that can't read CSS variables (the Expo app, OG images, MCP renders).
 * The web app's single source of truth is src/styles/cards/tokens.css
 * (`html:root`); a unit test (src/styles/memoryCards.test.ts) fails if these
 * drift from it.
 *
 * Memory Cards is memex's only look since 2026-11-17 (the classic Pastel Sky
 * look is the tag `classic-design-final`), refined to the flat "Pocket Cards"
 * control language in Round 4.
 */

/** Type scale in px. Nothing smaller than `label` anywhere. */
export const MC_TYPE = {
  hero: 36,
  heroPhone: 26,
  h1: 26,
  h2: 20,
  h3: 18,
  body: 14,
  label: 12,
} as const;

/** Spacing scale in px (`--mc-s1`…`--mc-s9`). */
export const MC_SPACE = [4, 8, 12, 16, 24, 32, 40, 48, 64] as const;

export const MC_RADIUS = {
  chip: 6,
  picture: 6,
  card: 12,
  sheet: 20,
  pill: 999,
} as const;

export const MC_SIZE = {
  /** Smallest hit target. */
  hit: 44,
  /** Standard control height. */
  control: 36,
  /** Small control height. */
  controlSmall: 28,
  /** The label strip at the foot of every card. */
  label: 28,
} as const;

/** Motion durations in ms, and the default easing. */
export const MC_MOTION = {
  press: 90,
  base: 180,
  write: 380,
  ease: 'cubic-bezier(0.23, 1, 0.32, 1)',
} as const;

export interface MemoryCardsColors {
  ink: string;
  muted: string;
  faint: string;
  line: string;
  lineStrong: string;
  bg: string;
  paper: string;
  well: string;
  /** Subtle neutral paper tint for notes, jots and card detail note boxes. */
  notePaper: string;
  /** Primary action fill (holds white text at 4.5:1). */
  primary: string;
  primaryHover: string;
  primaryPress: string;
  primaryInk: string;
  /** Joyful blue for the + save key and brand marks. */
  accent: string;
  accentHover: string;
  accentPress: string;
  /** Gold is Pinned, and only Pinned. */
  gold: string;
  goldHover: string;
  goldPress: string;
  onGold: string;
  goldSoft: string;
  onGoldSoft: string;
  /** Raw hyperlinks (public Share page and card detail URL only). */
  link: string;
  linkVisited: string;
  ring: string;
  selBg: string;
  ok: string;
  warn: string;
  error: string;
  errorBg: string;
  toast: string;
  onToast: string;
  toastAction: string;
  toastWarn: string;
  agent: string;
  agentBg: string;
  /** Ink on every colour fill (label strips, deck badges), both themes. */
  onColor: string;
  /** How much of a space's colour tints a note card, as a percentage. */
  noteTint: number;
}

export const MC_COLORS_LIGHT: MemoryCardsColors = {
  ink: '#172039',
  muted: '#45516a',
  faint: '#53607a',
  line: '#c9d2e5',
  lineStrong: '#73809a',
  bg: '#e8effd',
  paper: '#ffffff',
  well: '#eef2f9',
  notePaper: '#f6f8fc',
  primary: '#4668f5',
  primaryHover: '#3c5eea',
  primaryPress: '#3254db',
  primaryInk: '#244bc8',
  accent: '#5077ff',
  accentHover: '#4067f2',
  accentPress: '#3359e0',
  gold: '#ffc928',
  goldHover: '#fbbd0d',
  goldPress: '#edb000',
  onGold: '#392900',
  goldSoft: '#ffe8a5',
  onGoldSoft: '#392900',
  link: '#0033cc',
  linkVisited: '#641dae',
  ring: '#244bc8',
  selBg: '#e4ecff',
  ok: '#136d46',
  warn: '#855300',
  error: '#bd2732',
  errorBg: '#fdecec',
  toast: '#172039',
  onToast: '#ffffff',
  toastAction: '#b9caff',
  toastWarn: '#ff9aa6',
  agent: '#6a43d8',
  agentBg: '#ece5ff',
  onColor: '#111629',
  noteTint: 0,
};

export const MC_COLORS_DARK: MemoryCardsColors = {
  ...MC_COLORS_LIGHT,
  ink: '#f5f7ff',
  muted: '#c3cde1',
  faint: '#a8b6d0',
  line: '#404e68',
  lineStrong: '#8493ae',
  bg: '#10182b',
  paper: '#1d273d',
  well: '#29354d',
  notePaper: '#232e46',
  primaryInk: '#acc2ff',
  goldHover: '#ffd34d',
  goldPress: '#ffdc70',
  goldSoft: '#534e38',
  onGoldSoft: '#ffd65a',
  link: '#90b4ff',
  linkVisited: '#d4a7ff',
  ring: '#acc2ff',
  selBg: '#243969',
  ok: '#6ee5a8',
  warn: '#ffd171',
  error: '#ff939c',
  errorBg: '#432833',
  toast: '#f5f7ff',
  onToast: '#172039',
  toastAction: '#244bc8',
  toastWarn: '#bd2732',
  agent: '#c9b8ff',
  agentBg: '#352c5c',
  noteTint: 0,
};

export interface MemoryCardsSpaceColor {
  key: string;
  label: string;
  value: string;
}

/**
 * The eight space colours, in the order automatic colours are handed out
 * (creation order) and the order the swatch picker shows them.
 */
export const MC_SPACE_COLORS: readonly MemoryCardsSpaceColor[] = [
  { key: 'coral', label: 'Coral', value: '#ff5a6f' },
  { key: 'cyan', label: 'Cyan', value: '#00b8f0' },
  { key: 'gold', label: 'Gold', value: '#ffc928' },
  { key: 'blue', label: 'Blue', value: '#5077ff' },
  { key: 'violet', label: 'Violet', value: '#b38cfd' },
  { key: 'green', label: 'Green', value: '#2fbf71' },
  { key: 'orange', label: 'Orange', value: '#ff9f2e' },
  { key: 'pink', label: 'Pink', value: '#ff8fc8' },
];

/** Font stacks for the two heading families (one token switches them). */
export const MC_FONTS = {
  rounded: { display: 'Nunito', ui: 'Inter' },
  plex: { display: 'IBM Plex Sans', ui: 'IBM Plex Sans' },
} as const;

export type MemoryCardsFont = keyof typeof MC_FONTS;
