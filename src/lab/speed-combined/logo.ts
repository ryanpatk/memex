/*
 * The pulse's drawing, laid over the header's mark (logo.css animates it). The
 * app's Wordmark stays as it is, so in the lab the SVG is put beside its three
 * cards as they mount. Saving needs no code: CSS reads the +'s own saved state.
 */

/** The centreline of notch-closed.svg's band, from the open end at the top right, anticlockwise. */
export const CENTRELINE = 'M54 10H14V49.85L32 35.945L50 49.85V21';

/*
 * One pulse is a stack of see-through strokes that share a head and differ in
 * length, so the light builds up towards the front: a tail, the light, a white
 * hot front, and a glow of wider strokes. No filter, no blur, no gradient.
 */
const stroke = (kind: string, length: number, width = 8) => `<path class="is-${kind}" d="${CENTRELINE}" pathLength="100" stroke-width="${width}" style="--len:${length}"/>`;
const strokes = [
  ...[26, 23, 20, 17.5, 15, 13, 11].map((width, i) => stroke('glow', 8 + i * 2.5, width)),
  ...[52, 48, 44, 40, 36, 33, 30, 27].map((length) => stroke('tail', length)),
  ...[34, 31, 28, 25, 22, 19, 16].map((length) => stroke('body', length)),
  ...[14, 11.5, 9, 6.5, 4].map((length) => stroke('core', length)),
].join('');
export const PULSE_SVG = `<svg class="sc-pulse" viewBox="0 0 64 64" aria-hidden="true"><g class="is-first">${strokes}</g><g class="is-second">${strokes}</g></svg>`;

/** The versions (`?logo=`), for the switch and the sheet. */
export const LOGO_VERSIONS = [
  ['notch', 'Notch', 'Two parts, two gaps. The default.'],
  ['closed', 'Closed', 'One band, open at the top right only.'],
  ['pulse-loop', 'Pulse, loop', 'One light after another, every 1.5s.'],
  ['pulse-beat', 'Pulse, beat', 'Two quick beats, then 1.8s of rest.'],
  ['pulse-once', 'Pulse, once', 'One pass on load, and one on each save.'],
] as const;

/** Draws the pulse on every header mark, now and as they mount. Only the page's first one sweeps on load. */
export const lightLogo = () => {
  let first = true;
  const draw = () => {
    for (const stack of document.querySelectorAll('.mc-wm-stack:not(:has(> .sc-pulse))')) {
      stack.insertAdjacentHTML('beforeend', PULSE_SVG);
      if (first) stack.lastElementChild?.setAttribute('data-first', '');
      first = false;
    }
  };
  draw();
  new MutationObserver(draw).observe(document.documentElement, { childList: true, subtree: true });
};
