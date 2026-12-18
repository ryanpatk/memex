/**
 * The product's name and mark (design/hypergarden/README.md). memex is now
 * Hypergarden: every word a person reads says Hypergarden; package names
 * (`@memex/core`), storage keys, the API's paths and the deployment keep
 * `memex`, so nothing saved or linked breaks.
 */
export const BRAND_NAME = 'Hypergarden';

/** A page title: “Decks · Hypergarden”, or the name alone. */
export const pageTitle = (name?: string | null) => (name ? `${name} · ${BRAND_NAME}` : BRAND_NAME);

/** The mark's 7 × 7 pixel drawing: a sprout growing out of a hyperlink's underline… */
export const MARK_PLANT = 'M0 1h2v1H0zM3 1h1v5H3zM1 2h2v1H1zM5 2h2v1H5zM4 3h2v1H4zM0 6h7v1H0z';
/** …and its royal-blue bud. */
export const MARK_BUD = 'M3 0h1v1H3z';
