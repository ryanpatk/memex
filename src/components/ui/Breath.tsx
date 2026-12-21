import { useLayoutEffect, useRef } from 'react';
import { DARK_PLATES, DITHER_LAYERS, LIGHT_PLATES, ditherLayers, ditherPixel } from '../../utils/dither';

/** What was drawn last, so a second copy of the canvas copies it instead of working it out again */
let drawn: { key: string; canvases: HTMLCanvasElement[] } | null = null;

const draw = (box: HTMLElement) => {
  const pixel = ditherPixel(window.devicePixelRatio || 1);
  const width = Math.ceil(box.clientWidth / pixel);
  const height = Math.ceil(box.clientHeight / pixel);
  if (!width || !height) return;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const key = `${width}×${height} ${pixel} ${dark}`;
  if (box.dataset.drawn === key) return;
  box.dataset.drawn = key;
  const canvases = [...box.querySelectorAll('canvas')];
  const from = drawn?.key === key ? drawn.canvases : null;
  const layers = from ? null : ditherLayers(width, height, dark ? DARK_PLATES : LIGHT_PLATES);
  canvases.forEach((canvas, i) => {
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * pixel}px`;
    canvas.style.height = `${height * pixel}px`;
    const context = canvas.getContext('2d');
    if (from) context?.drawImage(from[i], 0, 0);
    else if (layers) context?.putImageData(new ImageData(layers[i], width, height), 0, 0);
  });
  drawn = { key, canvases };
};

/**
 * The canvas' light (design/hypergarden/README.md → Canvas): pools of royal
 * blue behind everything, dithered (`src/utils/dither.ts`). Decoration only
 * (aria-hidden, no pointer events). It is drawn once, and again only when the
 * window's size, the zoom or the theme changes; nothing runs as the page
 * scrolls. It breathes by fading two of its three layers (breath.css), opacity
 * alone, so no pixel of the screen ever moves; reduced motion holds it still.
 *
 * The desktop search head draws its own copy of the canvas (cards pass under
 * it), so it carries a second Breath. Every copy is put on the document's
 * clock (startTime 0) the moment it mounts, so two copies are always at the
 * same point and their edge never shows.
 */
const Breath = ({ className }: { className?: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const redraw = () => draw(box);
    redraw();
    box.getAnimations({ subtree: true }).forEach((animation) => {
      animation.startTime = 0;
    });
    // The box's size covers the window, a phone turned round and a head shown at a wider width; `resize` covers zoom and a move to another screen
    const size = new ResizeObserver(redraw);
    size.observe(box);
    window.addEventListener('resize', redraw);
    const theme = new MutationObserver(redraw);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      size.disconnect();
      window.removeEventListener('resize', redraw);
      theme.disconnect();
      if (drawn && box.contains(drawn.canvases[0])) drawn = null;
    };
  }, []);
  return (
    <div ref={ref} className={className ? `hg-breath ${className}` : 'hg-breath'} aria-hidden="true">
      {Array.from({ length: DITHER_LAYERS }, (_, i) => (
        <canvas key={i} />
      ))}
    </div>
  );
};

export default Breath;
