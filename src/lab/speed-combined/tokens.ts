/*
 * The palette as data, so the token sheet can draw light and dark side by
 * side and print each pair's contrast. tokens.test.ts fails if a value here
 * differs from design/explorations/speed-combined/tokens.css.
 */

export const NEUTRALS: readonly [step: string, hex: string, light: string, dark: string][] = [
  ['0', '#ffffff', 'surface', ''],
  ['25', '#fafbfc', 'table head', ''],
  ['50', '#f4f5f7', 'ground', ''],
  ['100', '#eceef1', 'well, pressed', ''],
  ['200', '#dfe2e7', '', ''],
  ['300', '#c8ccd4', '', 'key, pressed'],
  ['400', '#9aa1ad', '', 'disabled words'],
  ['500', '#7c8390', 'LED grey, disabled words', 'LED grey'],
  ['600', '#5b626e', '', ''],
  ['700', '#3c424d', 'key, hover', ''],
  ['800', '#242830', '', 'switch thumb'],
  ['850', '#1e2229', '', 'well, pressed'],
  ['900', '#111317', 'ink, the key', 'surface'],
  ['950', '#0a0b0e', '', 'ground'],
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
  bg: '#f2f3f5',
  surface: '#fafbfd',
  ink: '#111317',
  ink2: '#464d59',
  ink3: '#4f5662',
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
  ink: '#f1f3f6',
  ink2: '#adb4c0',
  ink3: '#99a0ac',
  blue: '#1a4fff',
  blueHover: '#3362ff',
  bluePress: '#0f44e6',
  blueInk: '#87a5ff',
  blueTint: '#101f4a',
  blueLine: '#87a5ff',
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
