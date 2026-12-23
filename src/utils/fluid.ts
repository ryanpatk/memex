/**
 * The canvas' fluid light (design/hypergarden/README.md → Canvas). Pure: the
 * palette, the field, and the motion that scrolling and other actions put
 * into it. `src/components/ui/fluidCanvas.ts` draws it with WebGL (FRAGMENT
 * below, generated from the same numbers); `fieldAt` and `colorAt` are the
 * same field in TypeScript, for the still frame drawn when WebGL isn't there
 * and for the tests. Change one, change the other.
 *
 * The light is two smooth inks over the paper: on paper, royal blue and
 * clean white (nothing warm); on ink, the app's visited-link purple over
 * deep plum. It is shaded
 * continuously, never screened: the only noise is a triangular ±1/255 in the
 * shader, below what a screen can show, so 8-bit output never bands.
 */

export interface Ink {
  /** The ink where it is faint, and where it is strongest: it deepens as it gathers */
  from: readonly [number, number, number];
  to: readonly [number, number, number];
  /** How strongly the ink lies over the paper at full strength */
  alpha: number;
}

export interface Palette {
  /** The bare paper (tokens.css `--sc-bg`) */
  paper: string;
  blue: Ink;
  second: Ink;
}

/* Light: white and blue only. Royal blue, and currents of clean white that brighten the paper where the blue isn't. Full strength is held so the second ink stays AA on it (fluid.test.ts) */
export const LIGHT_PALETTE: Palette = {
  paper: '#eff1f4',
  blue: { from: [1, 53, 225], to: [1, 53, 225], alpha: 0.21 },
  second: { from: [255, 255, 255], to: [255, 255, 255], alpha: 0.9 },
};

/* Dark: the signal is visited-link purple (tokens.css), so the light is luminous violet over deep plum currents; no blue */
export const DARK_PALETTE: Palette = {
  paper: '#111318',
  blue: { from: [128, 52, 214], to: [158, 86, 240], alpha: 0.28 },
  second: { from: [62, 22, 96], to: [84, 30, 124], alpha: 0.52 },
};

/** Canvas pixels per CSS pixel: half the screen's own (the light is soft; the browser's bilinear scaling makes it velvet), at most one per CSS pixel */
export const canvasScale = (ratio: number): number => Math.min(1, Math.max(0.5, ratio * 0.5));

/* ---------- Motion ---------- */

/** What the field is doing. Every input reaches it through a spring or a smoothing, so nothing jumps. */
export interface Motion {
  /** The fluid's own clock, seconds: runs faster while the field is stirred */
  time: number;
  /** Where the field has flowed to, in screen heights (follows `target` on a spring) */
  flow: number;
  /** Where the content is: scroll taken in, in screen heights */
  target: number;
  /** Signed speed of the flow, screen heights a second */
  velocity: number;
  /** 0 calm to 1 fully stirred */
  energy: number;
  /** Energy put in by a pulse, still to arrive */
  impulse: number;
  /** A wave sent down the page by an action: where its front is (screen heights from the top) and how strong it still is */
  surge: number;
  surgeAmp: number;
  /** The pointer, 0 to 1 across and down, very slowly followed: the light leans toward it */
  px: number;
  py: number;
  /** A closer follower of the pointer, and its velocity (screens a second): the wake it leaves */
  fx: number;
  fy: number;
  wakeX: number;
  wakeY: number;
  /** Where the pointer actually is */
  pointerX: number;
  pointerY: number;
}

export const calm = (): Motion => ({
  time: 0,
  flow: 0,
  target: 0,
  velocity: 0,
  energy: 0,
  impulse: 0,
  surge: 2,
  surgeAmp: 0,
  px: 0.5,
  py: 0.3,
  fx: 0.5,
  fy: 0.3,
  wakeX: 0,
  wakeY: 0,
  pointerX: 0.5,
  pointerY: 0.3,
});

/** How far the field follows the content: about a third, as a far layer would */
export const PARALLAX = 0.35;
/** A single scroll event counts for at most this many screens, so a leap (the rail's jump, Back to top) stirs the field but never flings it */
export const MOST_STEP = 1.5;
/** How much faster the fluid turns when fully stirred: 1 + CHURN, so 2.3 times its resting pace */
const CHURN = 1.3;

/** Takes in a scroll of `dy` CSS pixels on a screen `height` tall. */
export const takeScroll = (m: Motion, dy: number, height: number): void => {
  const step = Math.max(-MOST_STEP, Math.min(MOST_STEP, dy / Math.max(1, height)));
  m.target += step * PARALLAX;
};

/** A nudge from an action (a view switch, the rail taken), 0 to 1: the field stirs and a soft wave runs down it */
export const pulse = (m: Motion, strength: number): void => {
  m.impulse = Math.min(1, m.impulse + strength);
  m.surge = -0.3;
  m.surgeAmp = Math.min(1, m.surgeAmp * 0.5 + strength * 1.6);
};

/**
 * Moves the field on by `dt` seconds. The flow follows the content on a
 * critically damped spring (it glides in and settles, never overshoots);
 * energy rises with the flow's speed and with pulses and coasts back over
 * about four seconds, and while it is up the fluid turns faster.
 */
export const step = (m: Motion, dt: number): void => {
  const t = Math.min(dt, 0.1);
  // Critically damped spring, ω = 3.5/s: a fling coasts in over about 1.7 seconds
  const omega = 3.5;
  const accel = omega * omega * (m.target - m.flow) - 2 * omega * m.velocity;
  m.velocity += accel * t;
  m.flow += m.velocity * t;
  // Energy: speed (0.6 of a screen a second of flow is fully stirred), plus what pulses put in
  const fromSpeed = Math.min(1, Math.abs(m.velocity) * 1.7);
  const arriving = m.impulse * Math.min(1, t * 5);
  m.impulse -= arriving;
  m.energy = Math.min(1, m.energy + arriving);
  // Rises quickly toward the flow's speed, coasts back slowly when it drops
  m.energy += (fromSpeed - m.energy) * Math.min(1, t * (fromSpeed > m.energy ? 5 : 0.55));
  m.time += t * (1 + CHURN * m.energy);
  // The wave runs down the page in about a second and a half and fades as it goes
  m.surge += t * 0.9;
  m.surgeAmp *= Math.exp(-t * 1.1);
  // The light leans toward the pointer over a few seconds; a closer follower leaves a wake
  const lean = Math.min(1, t * 0.35);
  m.px += (m.pointerX - m.px) * lean;
  m.py += (m.pointerY - m.py) * lean;
  const follow = Math.min(1, t * 4);
  const vx = ((m.pointerX - m.fx) * follow) / Math.max(t, 1e-4);
  const vy = ((m.pointerY - m.fy) * follow) / Math.max(t, 1e-4);
  m.fx += (m.pointerX - m.fx) * follow;
  m.fy += (m.pointerY - m.fy) * follow;
  const smooth = Math.min(1, t * 6);
  m.wakeX += (Math.max(-1.5, Math.min(1.5, vx)) - m.wakeX) * smooth;
  m.wakeY += (Math.max(-1.5, Math.min(1.5, vy)) - m.wakeY) * smooth;
};

/** True when nothing but the fluid's own slow drift is moving */
export const settled = (m: Motion): boolean =>
  m.energy < 0.01 && Math.abs(m.velocity) < 0.0005 && Math.abs(m.target - m.flow) < 0.0005 && m.impulse < 0.001 && m.surgeAmp < 0.01 && Math.abs(m.wakeX) + Math.abs(m.wakeY) < 0.01;

/* ---------- The field ---------- */

/**
 * The domain warp: four layers of smooth sine currents, each bending one
 * axis by the other, so the light swirls, stretches and folds like ink in
 * water. Down the page each layer turns a whole number of times a screen
 * (`k`), so the whole field repeats every screen with no seam and can flow
 * with the content for ever. [amount across, k down, speed, phase; amount down, frequency across, speed, phase]
 */
export const WARPS: readonly (readonly [number, number, number, number, number, number, number, number])[] = [
  [0.16, 1, 0.2, 0.0, 0.1, 2.3, 0.17, 1.7],
  [0.09, 2, -0.27, 2.4, 0.07, 3.7, 0.24, 4.1],
  [0.05, 3, 0.35, 5.1, 0.045, 5.9, -0.32, 0.6],
  [0.03, 4, -0.46, 1.3, 0.025, 8.3, 0.43, 3.3],
];

/**
 * A pool of light: which ink, how strong, where its middle wanders (x as a
 * share of the width, y of the height, each on its own slow sine) and how
 * far it reaches (a share of the height). Down the page each repeats every
 * screen, smoothly.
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

/* Blue off the top right (where the page's keys are), low right, and a body crossing the page; the second ink low left and along the top */
export const POOLS: readonly Pool[] = [
  { ink: 0, a: 1, x: 0.9, y: 0.04, wander: [0.07, 0.06, 0.093, 0.074, 0], r: 0.44 },
  { ink: 0, a: 0.8, x: 0.72, y: 0.84, wander: [0.1, 0.07, 0.074, 0.099, 1.3], r: 0.36 },
  { ink: 0, a: 0.7, x: 0.3, y: 0.42, wander: [0.2, 0.16, 0.062, 0.05, 2.1], r: 0.28 },
  { ink: 1, a: 1, x: 0.08, y: 0.8, wander: [0.08, 0.08, 0.068, 0.062, 0.7], r: 0.44 },
  { ink: 1, a: 0.75, x: 0.52, y: 0.08, wander: [0.16, 0.06, 0.05, 0.081, 3.4], r: 0.3 },
];

/**
 * How the pools become ink: a smooth ramp from `lo` (bare paper below it) to
 * `hi` (full strength), so the light fades out softly and saturates softly,
 * never with an edge. The second ink gives way where the blue is strong, so
 * the two meet as two colours and never muddy. Stirring lifts the light.
 */
export const SHAPE = { blueLo: 0.22, blueHi: 1.05, secondLo: 0.18, secondHi: 1.05, giveWay: 1, lift: 0.22, liftFrom: 0.22 };

/** How far the scroll's speed drags the middle of the page ahead of its edges (screens, per screen a second) */
export const SHEAR = 0.14;
/** How far the pointer leans the first pool, as a share of the screen; and how far its wake drags the fluid near it, and how near */
const LEAN = 0.06;
export const WAKE = 0.06;
const WAKE_R = 0.2;

const TAU = Math.PI * 2;
const smoothstep = (lo: number, hi: number, v: number) => {
  const x = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return x * x * (3 - 2 * x);
};

/** The two inks' strength, 0 to 1, at (u, v): shares of the screen, v down, for a screen `aspect` wide to 1 tall. Mirrors FRAGMENT. */
export const fieldAt = (u: number, v: number, aspect: number, m: Motion): [number, number] => {
  const t = m.time;
  const e = m.energy;
  let x = u * aspect;
  let y = v;
  // The pointer's wake: the fluid near it is dragged along with it
  const dx = x - m.fx * aspect;
  const dy = y - m.fy;
  const near = Math.exp(-(dx * dx + dy * dy) / (WAKE_R * WAKE_R));
  x -= m.wakeX * aspect * WAKE * near;
  y -= m.wakeY * WAKE * near;
  // An action's wave running down the page
  const front = y - m.surge;
  y -= m.surgeAmp * 0.07 * Math.exp(-(front * front) / 0.02);
  // Scrolling: stretched along the scroll as it speeds up, the middle dragged ahead of the edges, carried by the flow
  const vel = Math.max(-1.2, Math.min(1.2, m.velocity));
  y = (y - 0.5) / (1 + e * 0.6) + 0.5;
  y += SHEAR * vel * Math.sin(Math.PI * Math.max(0, Math.min(1, u)));
  y += m.flow - Math.floor(m.flow);
  // The currents, harder when stirred
  const amp = 1 + e * 0.7;
  for (const [ax, k, sx, px, ay, c, sy, py] of WARPS) {
    x += amp * ax * Math.sin(TAU * k * y + sx * t + px);
    y += amp * ay * Math.sin(c * x + sy * t + py);
  }
  const inks = [0, 0];
  POOLS.forEach((pool, i) => {
    const [wx, wy, fx, fy, ph] = pool.wander;
    const lean = i === 0 ? LEAN : 0;
    const cx = (pool.x + wx * Math.sin(t * fx + ph) + lean * (m.px - 0.5)) * aspect;
    const cy = pool.y + wy * Math.cos(t * fy + ph) + lean * (m.py - 0.3);
    // Gaussian across; its periodic twin (von Mises) down, so the field repeats every screen with no seam
    const kk = 1 / (2 * Math.PI * Math.PI * pool.r * pool.r);
    inks[pool.ink] += pool.a * Math.exp(-((x - cx) ** 2) / (pool.r * pool.r)) * Math.exp(kk * (Math.cos(TAU * (y - cy)) - 1));
  });
  // Stirring lifts the light everywhere, most on the side the content comes in from
  const from = m.velocity >= 0 ? v : 1 - v;
  const lift = e * (SHAPE.lift + SHAPE.liftFrom * from);
  const blue = smoothstep(SHAPE.blueLo, SHAPE.blueHi, inks[0] + lift);
  const second = smoothstep(SHAPE.secondLo, SHAPE.secondHi, inks[1] + lift * 0.6) * (1 - SHAPE.giveWay * blue);
  return [blue, second];
};

/**
 * The colour over the paper for two inks' strengths: premultiplied red,
 * green, blue and opacity, 0 to 1. The second ink lies under the blue.
 * Mirrors the end of FRAGMENT.
 */
export const mixInks = (blue: number, second: number, p: Palette): [number, number, number, number] => {
  const ink = (one: Ink, s: number) => one.from.map((c, i) => (c + (one.to[i] - c) * s) / 255);
  const ab = blue * p.blue.alpha;
  const as = second * p.second.alpha * (1 - ab);
  const kb = ink(p.blue, blue);
  const ks = ink(p.second, second);
  return [kb[0] * ab + ks[0] * as, kb[1] * ab + ks[1] * as, kb[2] * ab + ks[2] * as, ab + as];
};

/** The colour at (u, v), as FRAGMENT gives it (without its sub-LSB noise): for the still frame drawn without WebGL. */
export const colorAt = (u: number, v: number, aspect: number, m: Motion, p: Palette): [number, number, number, number] => {
  const [blue, second] = fieldAt(u, v, aspect, m);
  return mixInks(blue, second, p);
};

/* ---------- The shader ---------- */

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** WebGL 1 fragment shader: the field above, smooth. Uniforms: resolution, aspect, the motion, the palette. */
export const FRAGMENT = `precision highp float;
uniform vec2 uRes;
uniform float uAspect, uTime, uFlow, uEnergy, uVel;
uniform vec2 uPointer, uSurge;
uniform vec4 uWake;
uniform vec3 uBlueA, uBlueB, uSecondA, uSecondB;
uniform vec2 uAlpha;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float u = gl_FragCoord.x / uRes.x;
  float v = 1.0 - gl_FragCoord.y / uRes.y;
  float t = uTime, e = uEnergy;
  float x = u * uAspect;
  float y = v;
  float dx = x - uWake.x * uAspect, dy = y - uWake.y;
  float near = exp(-(dx * dx + dy * dy) / ${f(WAKE_R * WAKE_R)});
  x -= uWake.z * uAspect * ${f(WAKE)} * near;
  y -= uWake.w * ${f(WAKE)} * near;
  float front = y - uSurge.x;
  y -= uSurge.y * 0.07 * exp(-(front * front) / 0.02);
  y = (y - 0.5) / (1.0 + e * 0.6) + 0.5;
  y += ${f(SHEAR)} * uVel * sin(${f(Math.PI)} * clamp(u, 0.0, 1.0));
  y += uFlow;
  float amp = 1.0 + e * 0.7;
${WARPS.map(([ax, k, sx, px, ay, c, sy, py]) => `  x += amp * ${f(ax)} * sin(${f(TAU * k)} * y + ${f(sx)} * t + ${f(px)});
  y += amp * ${f(ay)} * sin(${f(c)} * x + ${f(sy)} * t + ${f(py)});`).join('\n')}
  vec2 inks = vec2(0.0);
${POOLS.map((pool, i) => {
  const [wx, wy, fx, fy, ph] = pool.wander;
  const lean = i === 0 ? LEAN : 0;
  const kk = 1 / (2 * Math.PI * Math.PI * pool.r * pool.r);
  return `  {
    float cx = (${f(pool.x)} + ${f(wx)} * sin(t * ${f(fx)} + ${f(ph)}) + ${f(lean)} * (uPointer.x - 0.5)) * uAspect;
    float cy = ${f(pool.y)} + ${f(wy)} * cos(t * ${f(fy)} + ${f(ph)}) + ${f(lean)} * (uPointer.y - 0.3);
    inks[${pool.ink}] += ${f(pool.a)} * exp(-(x - cx) * (x - cx) / ${f(pool.r * pool.r)}) * exp(${f(kk)} * (cos(${f(TAU)} * (y - cy)) - 1.0));
  }`;
}).join('\n')}
  float from = uVel >= 0.0 ? v : 1.0 - v;
  float lift = e * (${f(SHAPE.lift)} + ${f(SHAPE.liftFrom)} * from);
  float blue = smoothstep(${f(SHAPE.blueLo)}, ${f(SHAPE.blueHi)}, inks[0] + lift);
  float second = smoothstep(${f(SHAPE.secondLo)}, ${f(SHAPE.secondHi)}, inks[1] + lift * 0.6) * (1.0 - ${f(SHAPE.giveWay)} * blue);
  float ab = blue * uAlpha.x;
  float as = second * uAlpha.y * (1.0 - ab);
  vec3 color = mix(uBlueA, uBlueB, blue) * ab + mix(uSecondA, uSecondB, second) * as;
  float a = ab + as;
  // Triangular noise of ±1/255, below what a screen shows, so the 8-bit output never bands
  float n = (hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + vec2(19.19, 7.73)) - 1.0) / 255.0;
  float an = a < 0.002 ? a : clamp(a + n, 0.0, 1.0);
  gl_FragColor = vec4(color * (an / max(a, 1e-5)), an);
}
`;

export const VERTEX = `attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;
