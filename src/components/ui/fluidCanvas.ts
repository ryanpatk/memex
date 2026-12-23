/**
 * Draws the canvas' fluid light (src/utils/fluid.ts) on every <canvas>
 * Breath.tsx attaches: one WebGL draw a frame each, on a canvas at half the
 * screen's resolution that the browser scales up smoothly (the light has no
 * edges to lose). The main thread only moves a handful of numbers a frame;
 * the GPU does the field.
 *
 * What it listens to, all passive, never in the way of a scroll or a press:
 * scrolling (any container at least half a screen tall, caught on the
 * document), the scroll rail taken, a mouse's place and movement (a slow
 * lean and a wake), and `pulseCanvas()` (MemexShell calls it when the view
 * or the layout changes).
 *
 * Calm, it draws 30 times a second; while the field moves, every frame. It
 * stops when the tab is hidden or nothing is on screen. Reduced motion: one
 * still frame, redrawn only on a resize or theme change. No WebGL: one still
 * frame drawn on the CPU at an eighth of the size and scaled up smoothly.
 */
import { DARK_PALETTE, FRAGMENT, LIGHT_PALETTE, VERTEX, calm, canvasScale, colorAt, pulse, settled, step, takeScroll, type Motion, type Palette } from '../../utils/fluid';

interface Surface {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext | null;
  /** Uniform locations, by name */
  at: Record<string, WebGLUniformLocation | null>;
  width: number;
  height: number;
  key: string;
  observer: ResizeObserver;
}

const surfaces = new Set<Surface>();
const motion: Motion = calm();
/** A still frame's drift time: a balanced moment of the loop */
const STILL_TIME = 40;
let frame = 0;
let lastFrame = 0;
let lastDraw = 0;
let listening = false;
const reducedQuery = typeof window === 'undefined' ? null : window.matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => Boolean(reducedQuery?.matches);
const palette = (): Palette => (document.documentElement.getAttribute('data-theme') === 'dark' ? DARK_PALETTE : LIGHT_PALETTE);

const UNIFORMS = ['uRes', 'uAspect', 'uTime', 'uFlow', 'uEnergy', 'uVel', 'uPointer', 'uSurge', 'uWake', 'uBlueA', 'uBlueB', 'uSecondA', 'uSecondB', 'uAlpha'];
/** The still frame without WebGL: canvas pixels per CSS pixel */
const STILL_SCALE = 0.125;

const setUp = (s: Surface) => {
  const gl = s.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  if (!gl) return;
  const shader = (type: number, source: string) => {
    const one = gl.createShader(type);
    if (!one) return null;
    gl.shaderSource(one, source);
    gl.compileShader(one);
    return one;
  };
  const program = gl.createProgram();
  const vs = shader(gl.VERTEX_SHADER, VERTEX);
  const fs = shader(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!program || !vs || !fs) return;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  s.at = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
  s.gl = gl;
};

/** Fits the canvas to its box, at half the screen's resolution (an eighth for the CPU's still frame). False when the box isn't on screen. */
const fit = (s: Surface): boolean => {
  const box = s.canvas.parentElement;
  if (!box || !box.clientWidth || !box.clientHeight) return false;
  const scale = s.gl ? canvasScale(window.devicePixelRatio || 1) : STILL_SCALE;
  const width = Math.max(1, Math.ceil(box.clientWidth * scale));
  const height = Math.max(1, Math.ceil(box.clientHeight * scale));
  if (s.width !== width || s.height !== height) {
    s.width = width;
    s.height = height;
    s.canvas.width = width;
    s.canvas.height = height;
    s.key = '';
  }
  return true;
};

const rgb = (gl: WebGLRenderingContext, at: WebGLUniformLocation | null, c: readonly number[]) => gl.uniform3f(at, c[0] / 255, c[1] / 255, c[2] / 255);

const drawGl = (s: Surface, gl: WebGLRenderingContext, m: Motion, p: Palette) => {
  const at = s.at;
  gl.viewport(0, 0, s.width, s.height);
  gl.uniform2f(at.uRes, s.width, s.height);
  gl.uniform1f(at.uAspect, s.width / s.height);
  gl.uniform1f(at.uTime, m.time);
  // The field repeats every screen, so only where the flow is within one matters (and keeps the numbers small)
  gl.uniform1f(at.uFlow, m.flow - Math.floor(m.flow));
  gl.uniform1f(at.uEnergy, m.energy);
  gl.uniform1f(at.uVel, Math.max(-1.2, Math.min(1.2, m.velocity)));
  gl.uniform2f(at.uPointer, m.px, m.py);
  gl.uniform2f(at.uSurge, m.surge, m.surgeAmp);
  gl.uniform4f(at.uWake, m.fx, m.fy, m.wakeX, m.wakeY);
  rgb(gl, at.uBlueA, p.blue.from);
  rgb(gl, at.uBlueB, p.blue.to);
  rgb(gl, at.uSecondA, p.second.from);
  rgb(gl, at.uSecondB, p.second.to);
  gl.uniform2f(at.uAlpha, p.blue.alpha, p.second.alpha);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};

/** Without WebGL: one still frame on the CPU, small, once per size and theme; the browser scales it up smoothly */
const drawStill = (s: Surface, p: Palette) => {
  const key = `${s.width}×${s.height} ${p.paper}`;
  if (s.key === key) return;
  const context = s.canvas.getContext('2d');
  if (!context) return;
  s.key = key;
  const still = { ...calm(), time: STILL_TIME };
  const image = context.createImageData(s.width, s.height);
  const data = image.data;
  const aspect = s.width / s.height;
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      const [r, g, b, a] = colorAt((x + 0.5) / s.width, (y + 0.5) / s.height, aspect, still, p);
      if (a <= 0) continue;
      const i = (y * s.width + x) * 4;
      // ImageData isn't premultiplied
      data[i] = (r / a) * 255;
      data[i + 1] = (g / a) * 255;
      data[i + 2] = (b / a) * 255;
      data[i + 3] = a * 255;
    }
  }
  context.putImageData(image, 0, 0);
};

const draw = (m: Motion) => {
  const p = palette();
  for (const s of surfaces) {
    if (!fit(s)) continue;
    if (s.gl && !s.gl.isContextLost()) drawGl(s, s.gl, m, p);
    else if (!s.gl) drawStill(s, p);
  }
};

const drawStillFrame = () => draw({ ...calm(), time: STILL_TIME });

const tick = (now: number) => {
  frame = 0;
  if (document.hidden || surfaces.size === 0) return;
  const dt = lastFrame ? (now - lastFrame) / 1000 : 1 / 60;
  lastFrame = now;
  step(motion, dt);
  // Calm, 30 frames a second is plenty for a slow drift; while it moves, every frame
  if (!settled(motion) || now - lastDraw >= 31) {
    lastDraw = now;
    draw(motion);
  }
  frame = requestAnimationFrame(tick);
};

const start = () => {
  if (reduced()) {
    drawStillFrame();
    return;
  }
  if (!frame && !document.hidden && surfaces.size) {
    lastFrame = 0;
    frame = requestAnimationFrame(tick);
  }
};

/* ---------- What it listens to ---------- */

const lastTop = new WeakMap<EventTarget, number>();
const tall = new WeakMap<EventTarget, boolean>();
const onScroll = (event: Event) => {
  if (reduced()) return;
  const target = event.target === document ? document.scrollingElement : (event.target as Element | null);
  if (!target) return;
  let isTall = tall.get(target);
  if (isTall === undefined) {
    isTall = target.clientHeight >= window.innerHeight * 0.5;
    tall.set(target, isTall);
  }
  if (!isTall) return;
  const top = target.scrollTop;
  const before = lastTop.get(target);
  lastTop.set(target, top);
  if (before === undefined) return;
  takeScroll(motion, top - before, window.innerHeight);
  start();
};
const onPointerMove = (event: PointerEvent) => {
  if (event.pointerType !== 'mouse') return;
  motion.pointerX = event.clientX / window.innerWidth;
  motion.pointerY = event.clientY / window.innerHeight;
};
const onPointerDown = (event: PointerEvent) => {
  if ((event.target as Element | null)?.closest?.('.mc-rail-track')) pulseCanvas(0.3);
};
const onVisibility = () => {
  if (document.hidden) {
    cancelAnimationFrame(frame);
    frame = 0;
  } else start();
};
const onResize = () => {
  if (reduced()) drawStillFrame();
};
const theme = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => (reduced() ? drawStillFrame() : draw(motion)));

const listen = (on: boolean) => {
  if (listening === on) return;
  listening = on;
  const method = on ? 'addEventListener' : 'removeEventListener';
  document[method]('scroll', onScroll, { capture: true, passive: true } as AddEventListenerOptions);
  window[method]('pointermove', onPointerMove as EventListener, { passive: true } as AddEventListenerOptions);
  document[method]('pointerdown', onPointerDown as EventListener, { capture: true, passive: true } as AddEventListenerOptions);
  document[method]('visibilitychange', onVisibility);
  window[method]('resize', onResize);
  reducedQuery?.[method]('change', start);
  if (on) theme?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  else theme?.disconnect();
};

/** A nudge from an action, 0 to 1: the field swells and settles. Nothing under reduced motion. */
export const pulseCanvas = (strength: number): void => {
  if (reduced() || !surfaces.size) return;
  pulse(motion, strength);
  start();
};

/** Starts drawing on `canvas` (its parent is the box it fills). Returns the way to stop. */
export const attachCanvas = (canvas: HTMLCanvasElement): (() => void) => {
  const s: Surface = { canvas, gl: null, at: {}, width: 0, height: 0, key: '', observer: new ResizeObserver(() => (reduced() || !frame ? draw(reduced() ? { ...calm(), time: STILL_TIME } : motion) : undefined)) };
  setUp(s);
  canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    setUp(s);
    start();
  });
  if (canvas.parentElement) s.observer.observe(canvas.parentElement);
  surfaces.add(s);
  listen(true);
  // Every copy starts on the same field at once, so two copies never part
  draw(reduced() ? { ...calm(), time: STILL_TIME } : motion);
  start();
  return () => {
    s.observer.disconnect();
    surfaces.delete(s);
    if (!surfaces.size) {
      listen(false);
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
};
