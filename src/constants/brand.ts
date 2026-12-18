/**
 * The product's name and monogram (design/hypergarden/README.md → Name and
 * wordmark). memex is now HyperGarden: every word a person reads says
 * HyperGarden; package names (`@memex/core`), storage keys, the API's paths
 * and the deployment keep `memex`, so nothing saved or linked breaks.
 */
export const BRAND_NAME = 'HyperGarden';
/** The wordmark's two halves: “Hyper” bold, “Garden” regular, no space. */
export const BRAND_HALVES = ['Hyper', 'Garden'] as const;

/** A page title: “Everything · HyperGarden”, or the name alone. */
export const pageTitle = (name?: string | null) => (name ? `${name} · ${BRAND_NAME}` : BRAND_NAME);

/**
 * The HG monogram for icons (favicon, PWA icons, the link preview), drawn as
 * geometry so it is crisp without a webfont: a bold H (filled) and a
 * regular-weight G (one stroked path, open at the top right, its bar at the
 * middle). In a 46 × 24 box. public/favicon.svg is the same drawing.
 */
export const MONOGRAM = {
  width: 46,
  height: 24,
  /** H: two 5.5 stems and a 4.75 bar. */
  h: 'M0 0h5.5v9.5h7V0H18v24h-5.5v-9.75h-7V24H0z',
  /** G: an arc of radius 10.625 round (34, 12), then the bar in to the middle. */
  g: 'M42.14 5.17A10.625 10.625 0 1 0 44.625 12H34.5',
  gStroke: 2.75,
} as const;

/** The monogram as SVG, `size` units wide, its top left at (x, y), in one colour. */
export const monogramSvg = (color: string, x: number, y: number, size: number) => {
  const scale = size / MONOGRAM.width;
  return (
    `<g transform="translate(${x} ${y}) scale(${scale})">` +
    `<path fill="${color}" d="${MONOGRAM.h}"/>` +
    `<path fill="none" stroke="${color}" stroke-width="${MONOGRAM.gStroke}" stroke-linejoin="miter" d="${MONOGRAM.g}"/>` +
    `</g>`
  );
};
