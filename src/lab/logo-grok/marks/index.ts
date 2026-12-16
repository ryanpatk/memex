import stride from './stride.svg?raw';
import hum from './hum.svg?raw';
import mix from './mix.svg?raw';

/** One placeholder mark. SVGs use currentColor so a comparison page can recolor them. */
export interface LogoMark {
  id: 'stride' | 'hum' | 'mix';
  name: string;
  /** Stroke weight as a share of the ink's width, not the viewBox. */
  weight: string;
  terminals: 'flat cut' | 'rounded';
  parts: number;
  svg: string;
  rationale: string;
}

export const LOGO_MARKS: readonly LogoMark[] = [
  {
    id: 'stride',
    name: 'Stride',
    weight: '18%',
    terminals: 'flat cut',
    parts: 1,
    svg: stride,
    rationale:
      'Stride is a capital M sheared to the right: one thick band, the stroke 18% of the ink width. Peaks are flat bevels and the ends are flat butts, the same straight-cut construction as a speed stripe. Needle points fell apart at 16px, so the cuts stay blunt and the two peaks still separate in a favicon. The lean is the performance idea, a letter already moving.',
  },
  {
    id: 'hum',
    name: 'Hum',
    weight: '17%',
    terminals: 'rounded',
    parts: 2,
    svg: hum,
    rationale:
      'Hum is a lowercase m: three stems and two semicircular arches at one stroke weight, the soft counterpart to Stride’s cuts. The band is 17% of the width and every terminal is a round cap, so the counters stay open and the mark stays chunky rather than outlined. The repeated arches are a short, even signal, and the three feet still read when the icon is reduced to a favicon.',
  },
  {
    id: 'mix',
    name: 'Mix',
    weight: '14%',
    terminals: 'flat cut',
    parts: 4,
    svg: mix,
    rationale:
      'Mix is the monogram: a block m of two square hooks beside an x of two diagonals, four bands of one weight. The stroke is 14% of the whole mark, the lightest of the three, so the gap between m and x survives at small sizes; every end is a flat butt cut and the corners are square. It is built as an icon rather than as text, and it stays one colour on the blue tile and beside the wordmark.',
  },
];

export const logoMark = (id: string): LogoMark | undefined => LOGO_MARKS.find((mark) => mark.id === id);
