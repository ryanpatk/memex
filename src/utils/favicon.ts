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
