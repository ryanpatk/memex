/**
 * The canvas' fluid, dithered light (design/hypergarden/README.md → Canvas).
 * Pure: the palette, the dither screen, the field, and the motion that
 * scrolling and other actions put into it. `src/components/ui/fluidCanvas.ts`
 * draws it with WebGL (FRAGMENT below); `fieldAt` is the same field in
 * TypeScript, for the one still frame drawn when WebGL isn't there and for
 * the tests. Change one, change the other.
 *
 * The light is two inks over the paper: royal blue, and a second one (warm
 * amber on paper, deep indigo on ink). Each is printed at three tones (none,
 * half, full) through an ordered 8×8 Bayer screen, one cell per canvas
 * pixel, and a canvas pixel is about two CSS pixels: big enough to see as a
 * weave on any screen, small enough to read as tone.
 */

export interface Ink {
  rgb: readonly [number, number, number];
  /** How strongly a fully inked cell prints over the paper */
  alpha: number;
}

export interface Palette {
  /** The bare paper (tokens.css `--sc-bg`) */
  paper: string;
  blue: Ink;
  second: Ink;
  /** How much of the field each ink takes: more is more cells inked, never a stronger cell */
  blueGain: number;
  secondGain: number;
}

/* Light: royal blue and warm amber. A cell's strength is held so the second ink stays AA on it (fluid.test.ts) */
export const LIGHT_PALETTE: Palette = {
  paper: '#eff1f4',
  blue: { rgb: [1, 53, 225], alpha: 0.2 },
  second: { rgb: [255, 196, 110], alpha: 0.5 },
  blueGain: 1,
  secondGain: 0.9,
};

/* Dark: luminous cobalt and a deep midnight indigo current under it */
export const DARK_PALETTE: Palette = {
  paper: '#111318',
  blue: { rgb: [68, 104, 245], alpha: 0.32 },
  second: { rgb: [52, 46, 160], alpha: 0.5 },
  blueGain: 1,
  secondGain: 0.52,
};

/** Tones per ink above bare paper */
export const TONES = 2;

/** A canvas pixel (one dither cell) in device pixels: about 2 CSS pixels, always a whole number of the screen's own, so its edges are exact. */
export const cellDevicePixels = (ratio: number): number => Math.max(2, Math.round(2 * ratio));

/* ---------- The screen ---------- */

const bayer2 = (x: number, y: number) => {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  return (((fx * 0.5 + fy * fy * 0.75) % 1) + 1) % 1;
};
/** The ordered 8×8 screen at a cell: a threshold in [0, 1), every one of the 64 once in each 8×8 block. Mirrors `bayer8` in FRAGMENT. */
export const bayer8 = (x: number, y: number): number => {
  const b4 = (u: number, v: number) => bayer2(u * 0.5, v * 0.5) * 0.25 + bayer2(u, v);
  return b4(x * 0.5, y * 0.5) * 0.25 + bayer2(x, y);
};

/** How many tones a cell is inked at, for a field value in [0, 1] */
export const tone = (value: number, threshold: number): number => Math.max(0, Math.min(TONES, Math.floor(value * TONES + threshold)));

/* ---------- Motion ---------- */

/** What the field is doing: drift time, the scroll it has followed, and its energy. */
export interface Motion {
  /** Seconds of drift */
  time: number;
  /** Where the field has flowed to, in screen heights (follows `target`, with inertia) */
  flow: number;
  /** Where the content is: scroll taken in, in screen heights */
  target: number;
  /** Signed speed of the flow, screen heights a second */
  velocity: number;
  /** 0 calm to 1 at full swell */
  energy: number;
  /** Energy put in by a pulse, still to arrive */
  impulse: number;
  /** The pointer, 0 to 1 across and down, heavily smoothed */
  px: number;
  py: number;
  /** Where the pointer actually is */
  pointerX: number;
  pointerY: number;
}

export const calm = (): Motion => ({ time: 0, flow: 0, target: 0, velocity: 0, energy: 0, impulse: 0, px: 0.5, py: 0.3, pointerX: 0.5, pointerY: 0.3 });

/** How far the field follows the content: a quarter, as a far layer would */
const PARALLAX = 0.25;
/** A single scroll event counts for at most this many screens, so a leap (the rail's jump) swells the field but never flings it */
export const MOST_STEP = 1.5;

/** Takes in a scroll of `dy` CSS pixels on a screen `height` tall. */
export const takeScroll = (m: Motion, dy: number, height: number): void => {
  const step = Math.max(-MOST_STEP, Math.min(MOST_STEP, dy / Math.max(1, height)));
  m.target += step * PARALLAX;
};

/** A nudge from an action (a view switch, the rail taken), 0 to 1 */
export const pulse = (m: Motion, strength: number): void => {
  m.impulse = Math.min(1, m.impulse + strength);
};

/**
 * Moves the field on by `dt` seconds. The flow follows the content on a
 * critically damped spring (no overshoot: it glides in and settles); energy
 * rises with the flow's speed and with pulses and eases back over about two
 * seconds. Never twitchy: every input reaches the field through a spring.
 */
export const step = (m: Motion, dt: number): void => {
  const t = Math.min(dt, 0.1);
  m.time += t;
  // Critically damped spring, ω = 5/s: a fling settles in about a second
  const omega = 5;
  const accel = omega * omega * (m.target - m.flow) - 2 * omega * m.velocity;
  m.velocity += accel * t;
  m.flow += m.velocity * t;
  // Energy: speed (a screen a second of flow is full swell), plus what pulses put in
  const fromSpeed = Math.min(1, Math.abs(m.velocity) * 2.5);
  const arriving = m.impulse * Math.min(1, t * 6);
  m.impulse -= arriving;
  m.energy = Math.min(1, m.energy + arriving);
  // Rises fast toward the flow's speed, eases back slowly (about two seconds) when it drops
  m.energy += (fromSpeed - m.energy) * Math.min(1, t * (fromSpeed > m.energy ? 6 : 0.8));
  // The pointer is felt, not followed: about 3s to catch up
  const drift = Math.min(1, t * 0.35);
  m.px += (m.pointerX - m.px) * drift;
  m.py += (m.pointerY - m.py) * drift;
};

/** True when nothing but the slow drift is moving */
export const settled = (m: Motion): boolean => m.energy < 0.01 && Math.abs(m.velocity) < 0.0005 && Math.abs(m.target - m.flow) < 0.0005 && m.impulse < 0.001;

/* ---------- The field ---------- */

/**
 * A pool of light: which ink, how strong, where its middle wanders (x as a
 * share of the width, y of the height, each on its own slow sine) and how
 * far it reaches (a share of the height). Down the page the field repeats
 * every screen, smoothly, so it can flow with the content for ever.
 */
interface Pool {
  ink: 0 | 1;
  a: number;
  x: number;
  y: number;
  /** How far and how fast its middle wanders: [across, down, speed across, speed down, phase] */
  wander: readonly [number, number, number, number, number];
  r: number;
}

/* Blue off the top right (where the page's keys are), low right, and a slow body crossing the page; the second ink low left and along the top */
export const POOLS: readonly Pool[] = [
  { ink: 0, a: 1, x: 0.94, y: 0.0, wander: [0.05, 0.05, 0.07, 0.05, 0], r: 0.5 },
  { ink: 0, a: 0.75, x: 0.78, y: 0.92, wander: [0.08, 0.05, 0.06, 0.08, 1.3], r: 0.42 },
  { ink: 0, a: 0.6, x: 0.32, y: 0.42, wander: [0.2, 0.18, 0.04, 0.033, 2.1], r: 0.34 },
  { ink: 1, a: 0.95, x: 0.06, y: 0.86, wander: [0.06, 0.07, 0.05, 0.045, 0.7], r: 0.5 },
  { ink: 1, a: 0.6, x: 0.48, y: 0.06, wander: [0.16, 0.05, 0.03, 0.06, 3.4], r: 0.3 },
];
/**
 * How the pools become ink: scale, minus a floor (so the paper between pools
 * is bare), capped below full so even the strongest light keeps its weave
 * and never prints a flat fill. With energy the light lifts.
 */
export const SHAPE = { blueScale: 0.6, blueFloor: 0.12, secondScale: 0.56, secondFloor: 0.14, cap: 0.88, lift: 0.2, liftFrom: 0.2 };

/** How far the pointer leans the first pool, as a share of the screen */
const LEAN = 0.07;

const TAU = Math.PI * 2;
const fract = (v: number) => v - Math.floor(v);
const hash = (x: number, y: number) => {
  // Dave Hoskins' hash12 with no sine, so a GPU and this agree closely
  let a = fract(x * 0.1031);
  let b = fract(y * 0.1031);
  let c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d;
  b += d;
  c += d;
  return fract((a + b) * c);
};
const noise = (x: number, y: number) => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};
const fbm = (x: number, y: number) => 0.5 * noise(x, y) + 0.3 * noise(x * 2.03 + 1.7, y * 2.03 + 9.2) + 0.2 * noise(x * 4.01 + 5.3, y * 4.01 + 2.8);

/** The two inks' strength, 0 to 1, at (u, v): shares of the screen, v down, for a screen `aspect` wide to 1 tall. Mirrors FRAGMENT. */
export const fieldAt = (u: number, v: number, aspect: number, m: Motion): [number, number] => {
  const t = m.time;
  const e = m.energy;
  // The page, carried by the flow and stretched along it as it speeds up
  const x = u * aspect;
  const y = (v - 0.5) / (1 + e * 0.8) + 0.5 + m.flow;
  // Read through two slowly turning noise fields: the liquid edge. Harder with energy
  const warp = 0.3 + e * 0.4;
  const wx = x + warp * (2 * fbm(x * 1.3 + t * 0.045, y * 1.3 - t * 0.03) - 1);
  const wy = y + warp * (2 * fbm(x * 1.3 + 5.2 - t * 0.035, y * 1.3 + 1.3 + t * 0.04) - 1);
  const inks = [0, 0];
  POOLS.forEach((pool, i) => {
    const [ax, ay, fx, fy, ph] = pool.wander;
    const lean = i === 0 ? LEAN : 0;
    const cx = (pool.x + ax * Math.sin(t * fx + ph) + lean * (m.px - 0.5)) * aspect;
    const cy = pool.y + ay * Math.cos(t * fy + ph) + lean * (m.py - 0.3);
    // Gaussian across; its periodic twin (von Mises) down, so the field repeats every screen with no seam
    const k = 1 / (2 * Math.PI * Math.PI * pool.r * pool.r);
    inks[pool.ink] += pool.a * Math.exp(-((wx - cx) ** 2) / (pool.r * pool.r)) * Math.exp(k * (Math.cos(TAU * (wy - cy)) - 1));
  });
  // The swell: with energy the light rises everywhere, most on the side the content comes in from
  const from = m.velocity >= 0 ? v : 1 - v;
  const lift = e * (SHAPE.lift + SHAPE.liftFrom * from);
  const shape = (raw: number) => Math.min(SHAPE.cap, Math.max(0, raw));
  return [shape(inks[0] * SHAPE.blueScale + lift - SHAPE.blueFloor), shape(inks[1] * SHAPE.secondScale + lift * 0.6 - SHAPE.secondFloor)];
};

/* ---------- The shader ---------- */

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** WebGL 1 fragment shader: the field above, dithered. Uniforms: resolution (cells), aspect, time, flow, energy, velocity sign, pointer, the palette. */
export const FRAGMENT = `precision highp float;
uniform vec2 uRes;
uniform float uAspect, uTime, uFlow, uEnergy, uDir;
uniform vec2 uPointer;
uniform vec3 uBlue, uSecond;
uniform vec2 uAlpha, uGain;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
float fbm(vec2 p) {
  return 0.5 * noise(p) + 0.3 * noise(p * 2.03 + vec2(1.7, 9.2)) + 0.2 * noise(p * 4.01 + vec2(5.3, 2.8));
}
float bayer2(vec2 a) { a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  float u = (cell.x + 0.5) / uRes.x;
  float v = 1.0 - (cell.y + 0.5) / uRes.y;
  float t = uTime, e = uEnergy;
  float x = u * uAspect;
  float y = (v - 0.5) / (1.0 + e * 0.8) + 0.5 + uFlow;
  float warp = 0.3 + e * 0.4;
  float wx = x + warp * (2.0 * fbm(vec2(x * 1.3 + t * 0.045, y * 1.3 - t * 0.03)) - 1.0);
  float wy = y + warp * (2.0 * fbm(vec2(x * 1.3 + 5.2 - t * 0.035, y * 1.3 + 1.3 + t * 0.04)) - 1.0);
  vec2 inks = vec2(0.0);
${POOLS.map((pool, i) => {
  const [ax, ay, fx, fy, ph] = pool.wander;
  const lean = i === 0 ? LEAN : 0;
  const k = 1 / (2 * Math.PI * Math.PI * pool.r * pool.r);
  return `  {
    float cx = (${f(pool.x)} + ${f(ax)} * sin(t * ${f(fx)} + ${f(ph)}) + ${f(lean)} * (uPointer.x - 0.5)) * uAspect;
    float cy = ${f(pool.y)} + ${f(ay)} * cos(t * ${f(fy)} + ${f(ph)}) + ${f(lean)} * (uPointer.y - 0.3);
    inks[${pool.ink}] += ${f(pool.a)} * exp(-(wx - cx) * (wx - cx) / ${f(pool.r * pool.r)}) * exp(${f(k)} * (cos(${f(TAU)} * (wy - cy)) - 1.0));
  }`;
}).join('\n')}
  float from = uDir >= 0.0 ? v : 1.0 - v;
  float lift = e * (${f(SHAPE.lift)} + ${f(SHAPE.liftFrom)} * from);
  float blue = clamp(inks[0] * ${f(SHAPE.blueScale)} + lift - ${f(SHAPE.blueFloor)}, 0.0, ${f(SHAPE.cap)}) * uGain.x;
  float second = clamp(inks[1] * ${f(SHAPE.secondScale)} + lift * 0.6 - ${f(SHAPE.secondFloor)}, 0.0, ${f(SHAPE.cap)}) * uGain.y;
  float th = bayer8(cell);
  float b = clamp(floor(blue * ${f(TONES)} + th), 0.0, ${f(TONES)});
  float s = clamp(floor(second * ${f(TONES)} + 1.0 - th), 0.0, ${f(TONES)});
  float a = b > 0.0 ? b / ${f(TONES)} * uAlpha.x : s / ${f(TONES)} * uAlpha.y;
  vec3 ink = b > 0.0 ? uBlue : uSecond;
  gl_FragColor = vec4(ink * a, a);
}
`;

export const VERTEX = `attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

/**
 * One cell's colour and opacity (premultiplied, 0–255), as FRAGMENT gives
 * it: for the still frame drawn without WebGL. `x`, `y` count cells from the
 * top left; the screen is `width` × `height` cells.
 */
export const cellAt = (x: number, y: number, width: number, height: number, m: Motion, palette: Palette): [number, number, number, number] => {
  const [rawBlue, rawSecond] = fieldAt((x + 0.5) / width, (y + 0.5) / height, width / height, m);
  // WebGL counts rows from the bottom; the screen is anchored to it there too
  const th = bayer8(x, height - 1 - y);
  const b = tone(rawBlue * palette.blueGain, th);
  const s = tone(rawSecond * palette.secondGain, 1 - th);
  const ink = b > 0 ? palette.blue : palette.second;
  const a = b > 0 ? (b / TONES) * ink.alpha : (s / TONES) * ink.alpha;
  return [ink.rgb[0] * a, ink.rgb[1] * a, ink.rgb[2] * a, a * 255];
};
