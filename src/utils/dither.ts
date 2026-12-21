/**
 * The canvas' dithered light (design/hypergarden/README.md → Canvas): soft
 * pools of light, printed the way an e-ink panel or a Risograph prints them.
 * Every pixel is either inked or bare paper, never a shade between, and how
 * strong the light is somewhere is how many pixels there are inked.
 *
 * Which ones is an ordered 8×8 Bayer screen: at any strength the inked pixels
 * are as far apart as they can be, so it reads as a fine, even weave and never
 * as noise. Pure maths, no DOM; `src/components/ui/Breath.tsx` draws it.
 */

/** A pool of light. `x`, `y` are shares of the page; `rx`, `ry` how far it reaches, as shares of the page's longer side. */
interface Pool {
  x: number;
  y: number;
  rx: number;
  ry: number;
  /** Share of pixels it inks at its middle */
  a: number;
}

/** One ink on the page, as a print has a plate per ink. */
export interface Plate {
  ink: readonly [number, number, number];
  /** How strongly an inked pixel prints over the paper, 0 to 1 */
  alpha: number;
  /** The light that is always there */
  rest: readonly Pool[];
  /** What each breath adds around it: one list per layer that fades in and out */
  breaths: readonly (readonly Pool[])[];
}

/** The still layer, then one per breath */
export const DITHER_LAYERS = 3;

/** No more than half the pixels: past that the paper becomes the dots and the page turns busy */
const MOST = 0.5;
/** Taken off everywhere, so a pool ends in bare paper soon after its last sparse dots instead of trailing a dot grid across the page */
const TOE = 0.06;

/* The same light in both themes, off the top right corner (where the page's keys are), low right and left of centre */
const REST: readonly Pool[] = [
  { x: 1, y: -0.06, rx: 0.4, ry: 0.27, a: 0.62 },
  { x: 0.86, y: 1.06, rx: 0.34, ry: 0.24, a: 0.42 },
  { x: 0.02, y: 0.42, rx: 0.17, ry: 0.2, a: 0.24 },
];
const BREATHS: readonly (readonly Pool[])[] = [
  [
    { x: 0.1, y: 0.36, rx: 0.3, ry: 0.27, a: 0.28 },
    { x: 0.82, y: 0, rx: 0.3, ry: 0.2, a: 0.14 },
  ],
  [
    { x: 0.76, y: 0.9, rx: 0.36, ry: 0.3, a: 0.28 },
    { x: 0.55, y: 0.45, rx: 0.26, ry: 0.2, a: 0.16 },
  ],
];

/** Royal blue, and a warm paper white low on the left where there is no blue */
export const LIGHT_PLATES: readonly Plate[] = [
  { ink: [1, 53, 225], alpha: 0.15, rest: REST, breaths: BREATHS },
  { ink: [255, 233, 199], alpha: 0.6, rest: [{ x: 0.06, y: 1.02, rx: 0.36, ry: 0.27, a: 0.56 }, { x: 0.36, y: -0.04, rx: 0.24, ry: 0.13, a: 0.26 }], breaths: [] },
];

/** One midnight royal ink. A lit pixel stands out more on ink than a dark one does on paper, so it prints softer than its colour suggests */
export const DARK_PLATES: readonly Plate[] = [{ ink: [68, 104, 245], alpha: 0.19, rest: REST, breaths: BREATHS }];

/** The 8×8 ordered screen: each cell's place in the order pixels are inked, as a threshold between 0 and 1. */
export const SCREEN: Float64Array = (() => {
  let ranks = [[0]];
  while (ranks.length < 8) {
    const n = ranks.length;
    ranks = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * ranks[y % n][x % n] + (y < n ? (x < n ? 0 : 2) : x < n ? 3 : 1)));
  }
  return Float64Array.from(ranks.flat(), (rank) => (rank + 0.5) / 64);
})();

/**
 * Works out `width` × `height` pixels as DITHER_LAYERS RGBA layers, clear
 * where nothing is inked. A pixel is on one layer only: a breath holds just
 * what it adds, so fading one in grows the light and never darkens a pixel.
 */
export const ditherLayers = (width: number, height: number, plates: readonly Plate[]): Uint8ClampedArray<ArrayBuffer>[] => {
  const layers = Array.from({ length: DITHER_LAYERS }, () => new Uint8ClampedArray(width * height * 4));
  // One write a pixel: the four bytes at once, in whatever order this machine keeps them
  const words = layers.map((layer) => new Uint32Array(layer.buffer));
  const long = Math.max(width, height);
  const falloff = (length: number, middle: number, reach: number) => Float64Array.from({ length }, (_, i) => Math.exp(-(((i - middle * length) / (reach * long)) ** 2)));
  const inked = new Uint8Array(width * height);
  plates.forEach(({ ink, alpha, rest, breaths }, plate) => {
    const word = new Uint32Array(Uint8Array.of(...ink, Math.round(alpha * 255)).buffer)[0];
    // A round pool is its falloff across times its falloff down, so a pixel costs one multiplication a pool
    const steps = [rest, ...breaths].map((pools) => pools.map((pool) => ({ a: pool.a, across: falloff(width, pool.x, pool.rx), down: falloff(height, pool.y, pool.ry) })));
    const field = new Float64Array(width);
    for (let y = 0; y < height; y++) {
      const start = y * width;
      // The second plate reads the screen backwards, so its dots fall in the first one's gaps
      const row = Array.from({ length: 8 }, (_, x) => (plate ? 1 - SCREEN[(y & 7) * 8 + x] : SCREEN[(y & 7) * 8 + x]));
      const columns = [0, 1, 2, 3, 4, 5, 6, 7].filter((x) => row[x] <= MOST);
      field.fill(-TOE);
      steps.forEach((pools, step) => {
        const layer = words[step];
        for (const { a, across, down } of pools) {
          const here = a * down[y];
          if (here < 0.001) continue;
          for (const column of columns) for (let x = column; x < width; x += 8) field[x] += here * across[x];
        }
        for (const column of columns) {
          const threshold = row[column];
          for (let x = column; x < width; x += 8) {
            if (field[x] <= threshold || inked[start + x]) continue;
            inked[start + x] = 1;
            layer[start + x] = word;
          }
        }
      });
    }
  });
  return layers;
};

/** A dither pixel in CSS pixels: about 1, and always a whole number of the screen's own, so its edges are exact at any zoom. */
export const ditherPixel = (ratio: number): number => Math.max(1, Math.round(ratio)) / ratio;
