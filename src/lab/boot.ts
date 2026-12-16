/*
 * The design lab's switch (design/explorations/README.md). Dev with made-up
 * data only: main.tsx imports this behind `import.meta.env.DEV &&
 * VITE_MEMEX_FIXTURES`, so no build carries it and it can never sit over a
 * signed-in account's data.
 *
 * A direction is worn by the whole document: `html[data-lab="swiss"]` (plus
 * `data-lab-skin` for the directions using the original shared reset).
 * Which one comes from, in order: the address (`/lab/<direction>`
 * or `?lab=<direction>`), then the window's name. The name is what lets the
 * lab's pages show the real app in frames, one direction each, and keeps the
 * direction while you click around inside one:
 *
 *   window.name = "lab:<direction>|<light or dark>|<cozy, compact or dense>|<optional dial>"
 *
 * `?theme=dark` and `?density=dense` in the address do the same as the name.
 */
import { parseDensity } from '@memex/core';
import { setDeviceDensity } from '../utils/density';
import { LAB_SHARE_DECK, LAB_SHARE_TOKEN } from './data';
import './skins';

export const LAB_DIRECTIONS = ['current', 'swiss', 'index', 'signal', 'round-2', 'round-3', 'round-4', 'speed-glass'] as const;
export type LabDirection = (typeof LAB_DIRECTIONS)[number];
const isDirection = (value: unknown): value is LabDirection => (LAB_DIRECTIONS as readonly unknown[]).includes(value);

const params = new URLSearchParams(window.location.search);
const named = window.name.startsWith('lab:') ? window.name.slice(4).split('|') : [];
const fromPath = /^\/lab\/([a-z0-9-]+)/.exec(window.location.pathname)?.[1];

const direction = [fromPath, params.get('lab'), named[0]].find(isDirection) ?? null;
const namedTheme = named.find((part) => part === 'dark' || part === 'light');
const theme = params.get('theme') ?? (direction === 'speed-glass' ? 'light' : namedTheme) ?? null;
const density = params.get('density') ?? named.find((part) => part === 'cozy' || part === 'compact' || part === 'dense') ?? null;

const dial = (params.get('dial') ?? named[3]) === 'calm' ? 'calm' : 'lively';
const root = document.documentElement;

const wear = () => {
  if (!direction) return;
  if (direction === 'round-3') root.dataset.dial = dial;
  if (root.dataset.lab !== direction) root.dataset.lab = direction;
  if (direction !== 'current' && direction !== 'speed-glass' && root.dataset.labSkin === undefined) root.dataset.labSkin = '';
  if (theme === 'dark' && root.getAttribute('data-theme') !== 'dark') root.setAttribute('data-theme', 'dark');
  if (theme === 'light' && root.hasAttribute('data-theme')) root.removeAttribute('data-theme');
};

// Glass uses Pocket Cards directly, without the earlier directions' shared
// reset. Only explicit lab addresses opt in, never the next page in this tab.
if (direction === 'speed-glass') {
  // Even the invented posts' remote avatar URLs must use the local initials.
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "img-src 'self' data: blob:; connect-src 'self'";
  document.head.append(policy);
}

if (direction) {
  // Remembered for this window (or frame), so the direction survives a click through the app
  if (!fromPath && direction !== 'speed-glass') window.name = `lab:${[direction, theme, density, direction === 'round-3' ? dial : ''].join('|')}`;
  wear();
  // The app's own dark-mode switch writes the same attribute; in a lab frame the lab's choice holds
  if (theme) new MutationObserver(wear).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (density) setDeviceDensity(parseDensity(density, 'compact'), direction !== 'speed-glass');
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
