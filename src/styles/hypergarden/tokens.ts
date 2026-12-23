/*
 * The palette as data, so the token sheet can draw light and dark side by
 * side and print each pair's contrast. tokens.test.ts fails if a value here
 * differs from tokens.css beside it.
 */

export const NEUTRALS: readonly [step: string, hex: string, light: string, dark: string][] = [
  ['0', '#ffffff', '', ''],
  ['25', '#fafbfd', 'surface (paper)', ''],
  ['50', '#eff1f4', 'ground (e-ink)', ''],
  ['100', '#e7e9ee', 'well, pressed', ''],
  ['200', '#dcdfe5', '', ''],
  ['300', '#c6cad3', '', 'key, pressed'],
  ['400', '#9aa1b0', '', 'disabled words'],
  ['500', '#7c8393', 'disabled words', ''],
  ['600', '#5d6473', '', ''],
  ['700', '#3d4350', 'key, hover', ''],
  ['800', '#262a32', '', 'switch thumb, toast'],
  ['850', '#1f2229', '', 'well, pressed'],
  ['900', '#181b21', '', 'surface'],
  ['950', '#111318', 'ink, the key', 'ground'],
];

export interface Theme {
  name: 'Light' | 'Dark';
  bg: string;
  surface: string;
  ink: string;
  ink2: string;
  ink3: string;
  blue: string;
  blueHover: string;
  bluePress: string;
  blueInk: string;
  blueTint: string;
  blueLine: string;
  ok: string;
  warn: string;
  err: string;
}

export const LIGHT: Theme = {
  name: 'Light',
  bg: '#eff1f4',
  surface: '#fafbfd',
  ink: '#111318',
  ink2: '#4e5565',
  ink3: '#5d6473',
  blue: '#0135e1',
  blueHover: '#002fcc',
  bluePress: '#0027a8',
  blueInk: '#0135e1',
  blueTint: '#e8edfe',
  blueLine: '#0135e1',
  ok: '#0b6b43',
  warn: '#8a5200',
  err: '#c2232d',
};

export const DARK: Theme = {
  name: 'Dark',
  bg: '#111318',
  surface: '#181b21',
  ink: '#eceef2',
  ink2: '#a9b0bd',
  ink3: '#9aa1b0',
  // The signal in dark is visited-link purple (tokens.css); the names stay `blue`
  blue: '#8a2bd6',
  blueHover: '#7a22c2',
  bluePress: '#6a1bab',
  blueInk: '#c88aff',
  blueTint: '#2e1846',
  blueLine: '#c88aff',
  ok: '#4fd39a',
  warn: '#f0b45a',
  err: '#ff8a92',
};

const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG 2 contrast of two opaque colours. */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
