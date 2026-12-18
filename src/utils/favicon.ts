import { MARK_BUD, MARK_PLANT } from '../constants/brand';

/**
 * Repaint the favicon in the current theme: the Hypergarden mark on paper,
 * as public/favicon.svg draws it. Rendered as an inline data: URI on the
 * SVG icon link, so it updates instantly with no network fetch.
 *
 * Safari ignores runtime favicon swaps and keeps the static neutral icon —
 * that is expected and fine (progressive nicety).
 */
/** Keep the browser UI (mobile address bar, PWA chrome) matching the canvas. */
export function updateThemeColorMeta(baseColor: string): void {
  if (typeof document === 'undefined') return;

  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  // The page's colour, not the swatch it's mixed from (--mc-bg in tokens.css)
  const page = getComputedStyle(document.documentElement).backgroundColor;
  meta.content = page && page !== 'rgba(0, 0, 0, 0)' ? page : baseColor;
}

export function updateThemedFavicon(
  _topColor: string,
  _baseColor: string,
  darkMode: boolean,
): void {
  if (typeof document === 'undefined') return;

  // The Hypergarden mark on e-ink paper (public/favicon.svg), in the theme the app is wearing
  const paper = darkMode ? '#181b21' : '#fafbfd';
  const edge = darkMode ? '#ffffff' : '#111318';
  const ink = darkMode ? '#eceef2' : '#111318';
  const bud = darkMode ? '#7d9bff' : '#0135e1';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="crispEdges">` +
    `<rect x="1" y="1" width="62" height="62" rx="6" fill="${paper}" stroke="${edge}" stroke-opacity="${darkMode ? 0.2 : 0.18}" stroke-width="2" shape-rendering="geometricPrecision"/>` +
    `<g transform="translate(11 11) scale(6)"><path fill="${ink}" d="${MARK_PLANT}"/><path fill="${bud}" d="${MARK_BUD}"/></g>` +
    `</svg>`;

  // Chrome picks ONE icon among all declared links and ignores href changes
  // on the others — so drop every static rel="icon" (ico + pngs included)
  // and insert a single fresh link node per update. apple-touch-icon and the
  // manifest icons are untouched.
  document
    .querySelectorAll('link[rel="icon"]')
    .forEach((el) => el.parentElement?.removeChild(el));

  const link = document.createElement('link');
  link.rel = 'icon';
  link.type = 'image/svg+xml';
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  document.head.appendChild(link);
}
