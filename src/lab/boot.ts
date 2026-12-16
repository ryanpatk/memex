/*
 * The design lab's switch (design/explorations/README.md). Dev with made-up
 * data only: main.tsx imports this behind `import.meta.env.DEV &&
 * VITE_MEMEX_FIXTURES`, so no build carries it and it can never sit over a
 * signed-in account's data.
 *
 * A direction is worn by the whole document: `html[data-lab="swiss"]` (plus
 * `data-lab-skin` for every direction but `current`, which is today's look
 * untouched). Which one comes from, in order: the address (`/lab/<direction>`
 * or `?lab=<direction>`), then the window's name. The name is what lets the
 * lab's pages show the real app in frames, one direction each, and keeps the
 * direction while you click around inside one:
 *
 *   window.name = "lab:<direction>|<light or dark>|<cozy, compact or dense>|<optional dial, or background>"
 *
 * `?theme=dark` and `?density=dense` in the address do the same as the name.
 */
import { parseDensity } from '@memex/core';
import { setDeviceDensity } from '../utils/density';
import { LAB_SHARE_DECK, LAB_SHARE_TOKEN } from './data';
import './skins';
import './speed-instrument/index';
import './speed-combined/index';
import './speed-combined-r3/index';

export const LAB_DIRECTIONS = ['current', 'swiss', 'index', 'signal', 'round-2', 'round-3', 'round-4', 'speed-instrument', 'speed-combined', 'speed-combined-r3-grok'] as const;
export type LabDirection = (typeof LAB_DIRECTIONS)[number];
const isDirection = (value: unknown): value is LabDirection => (LAB_DIRECTIONS as readonly unknown[]).includes(value);

const params = new URLSearchParams(window.location.search);
const named = window.name.startsWith('lab:') ? window.name.slice(4).split('|') : [];
const fromPath = /^\/lab\/([a-z0-9-]+)/.exec(window.location.pathname)?.[1];

const direction = [fromPath, params.get('lab'), named[0]].find(isDirection) ?? null;
const theme = params.get('theme') ?? named.find((part) => part === 'dark' || part === 'light') ?? null;
const density = params.get('density') ?? named.find((part) => part === 'cozy' || part === 'compact' || part === 'dense') ?? null;

const dial = (params.get('dial') ?? named[3]) === 'calm' ? 'calm' : 'lively';
// The Combined direction's background: ?bg=a|b|c (B is its default)
const bg = [params.get('bg'), fromPath ? '' : named[3]].find((v) => v === 'a' || v === 'b' || v === 'c') ?? '';
// Round 3, blue only: ?bg=ramp|points|horizon|beam, grain on unless ?grain=0
const R3_BG = ['ramp', 'points', 'horizon', 'beam'] as const;
const r3 = direction === 'speed-combined-r3-grok';
const r3bg = [params.get('bg'), fromPath ? '' : named[3]].find((v) => (R3_BG as readonly string[]).includes(v ?? '')) ?? 'ramp';
const flag = (key: string, index: number) => params.get(key) ?? (fromPath ? null : named[index]);
const grainOff = r3 && flag('grain', 4) === '0';
const marksOn = r3 && flag('marks', 5) === '1';
const plateOn = r3 && flag('plate', 6) === '1';
const root = document.documentElement;

const wear = () => {
  if (!direction) return;
  if (direction === 'round-3') root.dataset.dial = dial;
  if (direction === 'speed-combined' && bg) root.dataset.scBg = bg;
  if (r3) {
    root.dataset.r3Bg = r3bg;
    root.dataset.r3Grain = grainOff ? 'off' : 'on';
    if (marksOn) root.dataset.r3Marks = '';
    else delete root.dataset.r3Marks;
    if (plateOn) root.dataset.r3Plate = '';
    else delete root.dataset.r3Plate;
  }
  if (root.dataset.lab !== direction) root.dataset.lab = direction;
  // The speed explorations dress today's look through its own tokens, not the lab's `--x-*` skin.
  // Round 3 wears Combined, then replaces the canvas.
  if (r3) root.dataset.themeSpeed = 'combined';
  else if (direction === 'speed-instrument' || direction === 'speed-combined') root.dataset.themeSpeed = direction.slice('speed-'.length);
  else if (direction !== 'current' && root.dataset.labSkin === undefined) root.dataset.labSkin = '';
  if (theme === 'dark' && root.getAttribute('data-theme') !== 'dark') root.setAttribute('data-theme', 'dark');
  if (theme === 'light' && root.hasAttribute('data-theme')) root.removeAttribute('data-theme');
};

if (direction) {
  // Remembered for this window (or frame), so the direction survives a click through the app
  if (!fromPath) {
    const extra = direction === 'round-3' ? dial : direction === 'speed-combined' ? bg : r3 ? [r3bg, grainOff ? '0' : '1', marksOn ? '1' : '0', plateOn ? '1' : '0'].join('|') : '';
    window.name = `lab:${[direction, theme, density, extra].join('|')}`;
  }
  wear();
  // The app's own dark-mode switch writes the same attribute; in a lab frame the lab's choice holds
  if (theme) new MutationObserver(wear).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (density) setDeviceDensity(parseDensity(density, 'compact'));
}

/*
 * The public share page (/d/:token) asks memex-api for the deck. In the lab
 * one invented token answers with an invented deck, here in the page: nothing
 * is fetched, and every other address goes to the network as usual.
 */
const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.endsWith(`/share/decks/${LAB_SHARE_TOKEN}`)) {
    return Promise.resolve(new Response(JSON.stringify(LAB_SHARE_DECK), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  }
  return realFetch(input, init);
};

export const labDirection = direction;
