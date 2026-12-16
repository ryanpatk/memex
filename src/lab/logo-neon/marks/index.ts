import notchSvg from './notch.svg?raw';
import deckSvg from './deck.svg?raw';
import irisSvg from './iris.svg?raw';

export type NeonLogoId = 'notch' | 'deck' | 'iris';

export interface NeonLogoConcept {
  id: NeonLogoId;
  index: number;
  name: string;
  tagline: string;
  metaphor: string;
  svg: string;
  svgPath: string;
  parts: number;
  viewBox: string;
  strokeUnits: number;
  markWidthUnits: number;
  strokePercent: string;
  gapUnits: string;
  terminals: 'Flat cut' | 'Rounded';
  rationale: string;
  faviconNote: string;
  gridGuides: {
    bounds: { x: number; y: number; width: number; height: number };
    circles?: Array<{ cx: number; cy: number; r: number }>;
    lines?: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  };
}

export const NEON_LOGO_CONCEPTS: readonly NeonLogoConcept[] = [
  {
    id: 'notch',
    index: 1,
    name: 'Notch',
    tagline: 'Interlocking two-band bookmark ribbon with a crisp page-clip slot.',
    metaphor: 'Bookmark ribbon',
    svg: notchSvg,
    svgPath: 'src/lab/logo-neon/marks/notch.svg',
    parts: 2,
    viewBox: '0 0 64 64',
    strokeUnits: 8,
    markWidthUnits: 44,
    strokePercent: '18.2%',
    gapUnits: '7u top-right / 6u lower-left',
    terminals: 'Flat cut',
    rationale:
      'Reduces the classic bookmark silhouette to two interlocking 8-unit bands: an unbroken top-and-left hook paired with a right-and-chevron tail. Two orthogonal negative-space slots—7 units on the upper right like a clip sliding onto a page, and 6 units on the lower left along the collinear V-cut—give a familiar symbol unmistakable brand tension. Sharp flat-cut terminals and pixel-grid alignment keep it crisp and architectural down to 16px.',
    faviconNote: 'Primary mark holds cleanly at 16px: 2px bands, unmistakable bookmark crown, and clear clip/notch openings.',
    gridGuides: {
      bounds: { x: 10, y: 6, width: 44, height: 52 },
      lines: [
        { x1: 10, y1: 14, x2: 54, y2: 14 },
        { x1: 46, y1: 21, x2: 54, y2: 21 },
        { x1: 18, y1: 6, x2: 18, y2: 58 },
        { x1: 24, y1: 30, x2: 24, y2: 58 },
        { x1: 46, y1: 6, x2: 46, y2: 58 },
        { x1: 10, y1: 58, x2: 32, y2: 41 },
      ],
    },
  },
  {
    id: 'deck',
    index: 2,
    name: 'Deck',
    tagline: 'Two forward-sheared stacked cards with a crisp speed channel between them.',
    metaphor: 'Card deck / window',
    svg: deckSvg,
    svgPath: 'src/lab/logo-neon/marks/deck.svg',
    parts: 2,
    viewBox: '0 0 64 64',
    strokeUnits: 8,
    markWidthUnits: 54.5,
    strokePercent: '14.7%',
    gapUnits: '7u top / 6.5u right channel',
    terminals: 'Flat cut',
    rationale:
      'Distills Memex’s defining noun—a portable deck of cards that opens as tabs—into a wide active card frame backed by a second card ribbon peeking behind its top and right edges. A 7.4° forward shear injects directional momentum so it reads as fast, purpose-built software rather than a generic copy icon. Uniform 8-unit bands, sharp flat cuts, and generous 6.5–7u channels match the speed-combined UI’s tight geometry.',
    faviconNote: 'Primary mark holds cleanly at 16px: 2px bands, 4.5×3.75px card window, and distinct two-card step.',
    gridGuides: {
      bounds: { x: 4.76, y: 9, width: 54.48, height: 46 },
      lines: [
        { x1: 8.79, y1: 24, x2: 4.76, y2: 55 },
        { x1: 42.79, y1: 24, x2: 38.76, y2: 55 },
        { x1: 59.24, y1: 9, x2: 55.21, y2: 40 },
        { x1: 4.76, y1: 24, x2: 59.24, y2: 24 },
      ],
    },
  },
  {
    id: 'iris',
    index: 3,
    name: 'Iris',
    tagline: 'Two rotationally offset sweeping aperture arcs around a solid memory core.',
    metaphor: 'Eye / lens of memory',
    svg: irisSvg,
    svgPath: 'src/lab/logo-neon/marks/iris.svg',
    parts: 3,
    viewBox: '0 0 64 64',
    strokeUnits: 9,
    markWidthUnits: 52.5,
    strokePercent: '17.1%',
    gapUnits: '7.8u core / 8.6u shutter',
    terminals: 'Rounded',
    rationale:
      'Frames Memex as an optical lens for instant recall: two identical 24-unit-radius circular arcs rotated 180° around a centered focal dot. Breaking the eye into open, rotationally offset arcs adds kinetic shutter motion while avoiding static surveillance-eye tropes. Ultra-heavy 9-unit strokes with fully rounded capsule terminals deliver a confident, poster-like silhouette that survives 16px effortlessly.',
    faviconNote: 'Primary mark holds cleanly at 16px: 2.25px sweeping arcs, 3.6px solid core, and ~2px open breathing rings.',
    gridGuides: {
      bounds: { x: 5.75, y: 8, width: 52.5, height: 48 },
      circles: [
        { cx: 32, cy: 32, r: 7.25 },
        { cx: 32, cy: 36.5, r: 24 },
        { cx: 32, cy: 27.5, r: 24 },
      ],
      lines: [
        { x1: 32, y1: 6, x2: 32, y2: 58 },
        { x1: 6, y1: 32, x2: 58, y2: 32 },
      ],
    },
  },
] as const;

export const NEON_LOGO_SVGS: Record<NeonLogoId, string> = {
  notch: notchSvg,
  deck: deckSvg,
  iris: irisSvg,
};
