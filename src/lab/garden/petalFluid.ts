import { SHEAR, VERTEX, WAKE, WARPS, calm, canvasScale, pulse, settled, step, takeScroll, type Motion } from '../../utils/fluid';

/*
 * The canvas' fluid light, in flower (README.md → Floral fluid). The app's own
 * motion (src/utils/fluid.ts: the same currents, spring, wake and swell) moves
 * five watercolour washes instead of two inks. Each wash is a corolla: how far
 * it reaches turns with the angle, so it opens into petals, and its pigment
 * gathers a little toward the edge, as wet paint does.
 *
 * `cap` is the most any mix of washes ever covers the canvas; garden.test.ts
 * holds every ink that sits on bare canvas to WCAG AA at that strength.
 */

export interface PetalPalette {
  paper: string;
  /** Cornflower, iris, rose, marigold, sage. */
  inks: readonly [string, string, string, string, string];
  /** How thickly each is laid: on charcoal a full marigold is only brown. */
  lay: readonly [number, number, number, number, number];
  cap: number;
}
export const LIGHT_PETALS: PetalPalette = { paper: '#ffffff', inks: ['#4d7bff', '#9a5cf0', '#ff5f9e', '#ffb020', '#5fb574'], lay: [1, 0.9, 1, 1.05, 0.8], cap: 0.27 };
export const DARK_PETALS: PetalPalette = { paper: '#111318', inks: ['#3a5fe6', '#8238dc', '#d03a7a', '#d98322', '#2f8a5a'], lay: [1, 1, 0.95, 0.42, 0.7], cap: 0.38 };

interface Wash {
  ink: number;
  a: number;
  /** Its middle: a share of the width and of the height. */
  x: number;
  y: number;
  /** How far its petals reach, in screen heights (under half, so the field can repeat every screen). */
  r: number;
  petals: number;
  /** Radians a second: one turn takes several minutes. */
  spin: number;
  /** How far and how fast its middle wanders, and where it starts. */
  wander: readonly [number, number, number];
}
export const WASHES: readonly Wash[] = [
  { ink: 0, a: 1, x: 0.93, y: 0.16, r: 0.47, petals: 8, spin: 0.013, wander: [0.03, 0.05, 0.2] },
  { ink: 2, a: 1, x: 0.05, y: 0.3, r: 0.43, petals: 5, spin: -0.011, wander: [0.03, 0.06, 1.7] },
  { ink: 3, a: 0.95, x: 0.36, y: 0.93, r: 0.42, petals: 9, spin: 0.012, wander: [0.05, 0.05, 3.1] },
  { ink: 1, a: 0.9, x: 0.68, y: 0.68, r: 0.4, petals: 6, spin: -0.014, wander: [0.05, 0.07, 4.4] },
  { ink: 4, a: 0.85, x: 0.42, y: 0.3, r: 0.34, petals: 6, spin: 0.015, wander: [0.06, 0.06, 5.2] },
  { ink: 2, a: 0.7, x: 0.97, y: 0.82, r: 0.33, petals: 5, spin: 0.012, wander: [0.03, 0.04, 2.4] },
];

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
/** The currents, gentler than under the app's own light: the edges wander like wet paper, the petals stay petals. */
const CURRENT = 0.34;

const FRAGMENT = `precision highp float;
uniform vec2 uRes;
uniform float uAspect, uTime, uFlow, uEnergy, uVel, uCap;
uniform vec2 uSurge;
uniform vec4 uWake;
uniform vec3 uInk[5];
uniform float uLay[5];
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float wash(vec2 at, vec2 middle, float reach, float petals, float turn) {
  vec2 d = at - middle;
  d.y -= floor(d.y + 0.5);
  float r = length(d);
  float lobe = 0.5 + 0.5 * cos(petals * (atan(d.y, d.x) - turn));
  float q = r / (reach * mix(0.5, 1.0, sqrt(lobe * 0.96 + 0.04)));
  float body = 1.0 - smoothstep(0.36, 1.0, q);
  float edge = smoothstep(0.3, 0.68, q) * (1.0 - smoothstep(0.68, 1.0, q));
  float heart = mix(0.45, 1.0, smoothstep(0.02, 0.34, r / reach));
  return (body * 0.8 + edge * 0.34) * heart;
}
void main() {
  float u = gl_FragCoord.x / uRes.x;
  float v = 1.0 - gl_FragCoord.y / uRes.y;
  float t = uTime;
  float x = u * uAspect;
  float y = v;
  float dx = x - uWake.x * uAspect, dy = y - uWake.y;
  float near = exp(-(dx * dx + dy * dy) / 0.04);
  x -= uWake.z * uAspect * ${f(WAKE)} * near;
  y -= uWake.w * ${f(WAKE)} * near;
  float front = y - uSurge.x;
  y -= uSurge.y * 0.05 * exp(-(front * front) / 0.02);
  y += ${f(SHEAR * 0.6)} * uVel * sin(3.14159 * u) + uFlow;
  float amp = ${f(CURRENT)} * (1.0 + uEnergy * 0.7);
${WARPS.map(([ax, k, sx, px, ay, c, sy, py]) => `  x += amp * ${f(ax)} * sin(${f(Math.PI * 2 * k)} * y + ${f(sx)} * t + ${f(px)});
  y += amp * ${f(ay)} * sin(${f(c)} * x + ${f(sy)} * t + ${f(py)});`).join('\n')}
  vec3 pigment = vec3(0.0);
  float laid = 0.0;
  float s;
${WASHES.map(
  (w) => `  s = ${f(w.a)} * uLay[${w.ink}] * wash(vec2(x, y), vec2((${f(w.x)} + ${f(w.wander[0])} * sin(t * 0.05 + ${f(w.wander[2])})) * uAspect, ${f(w.y)} + ${f(w.wander[1])} * cos(t * 0.043 + ${f(w.wander[2])})), ${f(w.r)}, ${f(w.petals)}, t * ${f(w.spin)} + ${f(w.wander[2])});
  pigment += uInk[${w.ink}] * s;
  laid += s;`,
).join('\n')}
  float a = uCap * (1.0 - exp(-1.25 * laid));
  float n = (hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + vec2(19.19, 7.73)) - 1.0) / 255.0;
  float an = a < 0.002 ? a : clamp(a + n, 0.0, 1.0);
  gl_FragColor = vec4(pigment / max(laid, 1e-4) * an, an);
}
`;

const UNIFORMS = ['uRes', 'uAspect', 'uTime', 'uFlow', 'uEnergy', 'uVel', 'uCap', 'uSurge', 'uWake', 'uInk', 'uLay'] as const;
interface Surface {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

const surfaces = new Set<Surface>();
const motion: Motion = { ...calm(), time: 40 };
let strength = 1;
let frame = 0;
let last = 0;
let drawn = 0;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const setUp = (canvas: HTMLCanvasElement): Surface | null => {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  return { canvas, gl, at: Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])) as Surface['at'] };
};

const draw = () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const palette = dark ? DARK_PETALS : LIGHT_PETALS;
  const inks = new Float32Array(palette.inks.flatMap(rgb));
  const lay = new Float32Array(palette.lay);
  for (const { canvas, gl, at } of surfaces) {
    const box = canvas.parentElement;
    if (!box?.clientWidth || !box.clientHeight || gl.isContextLost()) continue;
    const scale = canvasScale(window.devicePixelRatio || 1);
    const width = Math.ceil(box.clientWidth * scale);
    const height = Math.ceil(box.clientHeight * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.uniform2f(at.uRes, width, height);
    gl.uniform1f(at.uAspect, width / height);
    gl.uniform1f(at.uTime, motion.time);
    gl.uniform1f(at.uFlow, motion.flow - Math.floor(motion.flow));
    gl.uniform1f(at.uEnergy, motion.energy);
    gl.uniform1f(at.uVel, Math.max(-1.2, Math.min(1.2, motion.velocity)));
    gl.uniform1f(at.uCap, palette.cap * strength);
    gl.uniform2f(at.uSurge, motion.surge, motion.surgeAmp);
    gl.uniform4f(at.uWake, motion.fx, motion.fy, motion.wakeX, motion.wakeY);
    gl.uniform3fv(at.uInk, inks);
    gl.uniform1fv(at.uLay, lay);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
};

const tick = (now: number) => {
  frame = 0;
  if (document.hidden || !surfaces.size) return;
  step(motion, last ? (now - last) / 1000 : 1 / 60);
  last = now;
  // Calm, 30 frames a second is plenty for so slow a drift
  if (!settled(motion) || now - drawn >= 31) {
    drawn = now;
    draw();
  }
  frame = requestAnimationFrame(tick);
};
const start = () => {
  if (reduced()) return draw();
  if (frame || document.hidden || !surfaces.size) return;
  last = 0;
  frame = requestAnimationFrame(tick);
};

const tops = new WeakMap<Element, number>();
const onScroll = (event: Event) => {
  const el = event.target;
  if (!(el instanceof Element) || el.clientHeight < window.innerHeight * 0.5) return;
  const before = tops.get(el);
  tops.set(el, el.scrollTop);
  if (before !== undefined && !reduced()) takeScroll(motion, el.scrollTop - before, window.innerHeight);
};
const onPointer = (event: PointerEvent) => {
  if (event.pointerType !== 'mouse') return;
  motion.pointerX = event.clientX / window.innerWidth;
  motion.pointerY = event.clientY / window.innerHeight;
};
let theme: MutationObserver | null = null;
const listen = (on: boolean) => {
  const method = on ? 'addEventListener' : 'removeEventListener';
  document[method]('scroll', onScroll, { capture: true, passive: true } as AddEventListenerOptions);
  window[method]('pointermove', onPointer as EventListener, { passive: true } as AddEventListenerOptions);
  document[method]('visibilitychange', start);
  window[method]('resize', draw);
  theme?.disconnect();
  theme = on ? new MutationObserver(draw) : null;
  theme?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
};

/** How strongly the washes lie on the canvas, 0 to 1 of `cap`. */
export const setPetalStrength = (next: number) => {
  strength = next;
  if (surfaces.size) draw();
};

/** A soft swell down the canvas: a link planted, a walk begun. */
export const swell = (amount: number) => {
  if (reduced() || !surfaces.size) return;
  pulse(motion, amount);
  start();
};

/** Draws on `canvas` until the returned function is called; every surface shows the same moment. False when WebGL isn't there (garden.css then shows a still wash). */
export const attachPetals = (canvas: HTMLCanvasElement): (() => void) | false => {
  const surface = setUp(canvas);
  if (!surface) return false;
  if (!surfaces.size) listen(true);
  surfaces.add(surface);
  draw();
  start();
  return () => {
    surfaces.delete(surface);
    if (surfaces.size) return;
    listen(false);
    cancelAnimationFrame(frame);
    frame = 0;
  };
};
