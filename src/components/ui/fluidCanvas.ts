/**
 * Draws the canvas' fluid, dithered light (src/utils/fluid.ts) on every
 * <canvas> Breath.tsx attaches: one WebGL draw a frame each, on a canvas one
 * pixel per dither cell (about 2 CSS pixels), scaled up crisply. The main
 * thread only moves a handful of numbers a frame; the GPU does the field.
 *
 * What it listens to, all passive, never in the way of a scroll or a press:
 * scrolling (any container at least half a screen tall, caught on the
 * document), the scroll rail taken, a mouse's place (felt, not followed),
 * and `pulseCanvas()` (MemexShell calls it when the view changes).
 *
 * Calm, it draws 30 times a second; while the field moves, every frame. It
 * stops when the tab is hidden or nothing is on screen. Reduced motion: one
 * still frame, redrawn only on a resize or theme change. No WebGL: one still
 * frame drawn on the CPU.
 */
import { DARK_PALETTE, FRAGMENT, LIGHT_PALETTE, VERTEX, calm, cellAt, cellDevicePixels, pulse, settled, step, takeScroll, type Motion, type Palette } from '../../utils/fluid';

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

const UNIFORMS = ['uRes', 'uAspect', 'uTime', 'uFlow', 'uEnergy', 'uDir', 'uPointer', 'uBlue', 'uSecond', 'uAlpha', 'uGain'];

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

/** Fits the canvas to its box: one pixel per dither cell. False when the box isn't on screen. */
const fit = (s: Surface): boolean => {
  const box = s.canvas.parentElement;
  if (!box || !box.clientWidth || !box.clientHeight) return false;
  const ratio = window.devicePixelRatio || 1;
  const cell = cellDevicePixels(ratio);
  const width = Math.ceil((box.clientWidth * ratio) / cell);
  const height = Math.ceil((box.clientHeight * ratio) / cell);
  if (s.width !== width || s.height !== height) {
    s.width = width;
    s.height = height;
    s.canvas.width = width;
    s.canvas.height = height;
    s.canvas.style.width = `${(width * cell) / ratio}px`;
    s.canvas.style.height = `${(height * cell) / ratio}px`;
    s.key = '';
  }
  return true;
};

const drawGl = (s: Surface, gl: WebGLRenderingContext, m: Motion, p: Palette) => {
  const at = s.at;
  gl.viewport(0, 0, s.width, s.height);
  gl.uniform2f(at.uRes, s.width, s.height);
  gl.uniform1f(at.uAspect, s.width / s.height);
  gl.uniform1f(at.uTime, m.time);
  gl.uniform1f(at.uFlow, m.flow);
  gl.uniform1f(at.uEnergy, m.energy);
  gl.uniform1f(at.uDir, m.velocity >= 0 ? 1 : -1);
  gl.uniform2f(at.uPointer, m.px, m.py);
  gl.uniform3f(at.uBlue, p.blue.rgb[0] / 255, p.blue.rgb[1] / 255, p.blue.rgb[2] / 255);
  gl.uniform3f(at.uSecond, p.second.rgb[0] / 255, p.second.rgb[1] / 255, p.second.rgb[2] / 255);
  gl.uniform2f(at.uAlpha, p.blue.alpha, p.second.alpha);
  gl.uniform2f(at.uGain, p.blueGain, p.secondGain);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};

/** Without WebGL: one still frame on the CPU, once per size and theme */
const drawStill = (s: Surface, p: Palette) => {
  const key = `${s.width}×${s.height} ${p.paper}`;
  if (s.key === key) return;
  const context = s.canvas.getContext('2d');
  if (!context) return;
  s.key = key;
  const still = { ...calm(), time: STILL_TIME };
  const image = context.createImageData(s.width, s.height);
  const data = image.data;
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      const [r, g, b, a] = cellAt(x, y, s.width, s.height, still, p);
      if (!a) continue;
      const i = (y * s.width + x) * 4;
      // ImageData isn't premultiplied
      data[i] = (r * 255) / a;
      data[i + 1] = (g * 255) / a;
      data[i + 2] = (b * 255) / a;
      data[i + 3] = a;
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
