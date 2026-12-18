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
 *   window.name = "lab:<direction>|<light or dark>|<cozy, compact or dense>|<optional dial, or the Combined direction's options>"
 *
 * `?theme=dark` and `?density=dense` in the address do the same as the name.
 */
import { parseDensity } from '@memex/core';
import { setDeviceDensity } from '../utils/density';
import { LAB_SHARE_DECK, LAB_SHARE_TOKEN } from './data';
import './skins';
import './speed-instrument/index';
import './speed-combined/index';
import { LOGO_VERSIONS, lightLogo } from './speed-combined/logo';

export const LAB_DIRECTIONS = ['current', 'swiss', 'index', 'signal', 'round-2', 'round-3', 'round-4', 'speed-instrument', 'speed-combined'] as const;
export type LabDirection = (typeof LAB_DIRECTIONS)[number];
const isDirection = (value: unknown): value is LabDirection => (LAB_DIRECTIONS as readonly unknown[]).includes(value);

const params = new URLSearchParams(window.location.search);
const named = window.name.startsWith('lab:') ? window.name.slice(4).split('|') : [];
const fromPath = /^\/lab\/([a-z0-9-]+)/.exec(window.location.pathname)?.[1];

const direction = [fromPath, params.get('lab'), named[0]].find(isDirection) ?? null;
const theme = params.get('theme') ?? named.find((part) => part === 'dark' || part === 'light') ?? null;
const density = params.get('density') ?? named.find((part) => part === 'cozy' || part === 'compact' || part === 'dense') ?? null;

const dial = (params.get('dial') ?? named[3]) === 'calm' ? 'calm' : 'lively';
/*
 * The Combined direction's options (design/explorations/speed-combined/README.md):
 * ?bg=a|b|c|a1…a6, ?grain=off|low|med, ?plus=inline|separate,
 * ?plusStyle=filled|divider|expand, ?char=ticks,mono,focus,scan or all,
 * ?deckSel=tick|tint|label, ?logo=notch|closed|pulse-loop|pulse-beat|pulse-once. A
 * frame gets the same words in its name. On a /lab page, or
 * with ?lab= in the address, only the address counts.
 */
const options = new URLSearchParams(fromPath || params.has('lab') ? '' : named[3]);
for (const key of ['bg', 'grain', 'plus', 'plusStyle', 'char', 'deckSel', 'logo']) if (params.has(key)) options.set(key, params.get(key) ?? '');
const pick = (key: string, allowed: readonly string[]) => allowed.find((one) => one === options.get(key)) ?? '';
const CHARACTER = ['ticks', 'mono', 'focus', 'scan'];
const character = (options.get('char') ?? '').split(',');
const combined: Record<string, string> = {
  scBg: pick('bg', ['a', 'b', 'c', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6']),
  scGrain: pick('grain', ['off', 'low', 'med']),
  scPlus: pick('plus', ['inline']) && (pick('plusStyle', ['divider', 'expand']) || 'filled'),
  scChar: CHARACTER.filter((one) => character.includes('all') || character.includes(one)).join(' '),
  scDeckSel: pick('deckSel', ['tick', 'tint', 'label']),
  scLogo: pick('logo', LOGO_VERSIONS.slice(1).map(([logo]) => logo)),
};
const root = document.documentElement;

const wear = () => {
  if (!direction) return;
  if (direction === 'round-3') root.dataset.dial = dial;
  if (direction === 'speed-combined') for (const [key, value] of Object.entries(combined)) if (value && root.dataset[key] !== value) root.dataset[key] = value;
  if (root.dataset.lab !== direction) root.dataset.lab = direction;
  // The speed explorations dress today's look through its own tokens, not the lab's `--x-*` skin
  // Hypergarden (what Combined became) is every page's look; the other directions are shown without it
  if (direction !== 'speed-combined' && root.dataset.hg !== undefined) delete root.dataset.hg;
  if (direction === 'speed-instrument') root.dataset.themeSpeed = 'instrument';
  else if (direction === 'speed-combined') {
    if (root.dataset.hg === undefined) root.dataset.hg = '';
  } else if (direction !== 'current' && root.dataset.labSkin === undefined) root.dataset.labSkin = '';
  if (theme === 'dark' && root.getAttribute('data-theme') !== 'dark') root.setAttribute('data-theme', 'dark');
  if (theme === 'light' && root.hasAttribute('data-theme')) root.removeAttribute('data-theme');
};

if (direction) {
  // Remembered for this window (or frame), so the direction survives a click through the app
  if (!fromPath) window.name = `lab:${[direction, theme, density, direction === 'round-3' ? dial : direction === 'speed-combined' ? options : ''].join('|')}`;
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

if (direction === 'speed-combined' && combined.scLogo.startsWith('pulse')) lightLogo();

export const labDirection = direction;
