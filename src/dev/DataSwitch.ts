import { localCache, QUERY_CACHE_KEY } from '../data/queryClient';
import { chosenSet, DATA_SETS } from './chosenData';

/*
 * The “Demo data / Worst case” switch, at the foot of the page in dev with
 * made-up data. Plain DOM and system styles on purpose: it's a tool, not part
 * of the design under test. Picking one reloads onto it.
 */

const bar = document.createElement('div');
bar.id = 'memex-data-switch';
bar.setAttribute('role', 'group');
bar.setAttribute('aria-label', 'Data (dev only)');
bar.style.cssText =
  `position:fixed;left:50%;${window.innerWidth > 760 ? 'bottom:8px' : 'top:0;opacity:.55;zoom:.7'};transform:translateX(-50%);z-index:2147483647;display:flex;gap:2px;padding:3px;border-radius:9px;background:#d8d8dc;font:500 12px system-ui;box-shadow:0 1px 4px rgb(0 0 0/.25)`;

const on = chosenSet()?.id ?? 'demo';
for (const set of DATA_SETS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = set.label;
  button.setAttribute('aria-pressed', String(set.id === on));
  button.style.cssText = `border:0;border-radius:7px;padding:5px 9px;font:inherit;color:#111;cursor:pointer;background:${set.id === on ? '#fff' : 'transparent'}`;
  button.onclick = () => {
    // Nothing of one set's shows in another's
    localStorage.removeItem(QUERY_CACHE_KEY);
    Object.keys(localStorage)
      .filter((key) => key.startsWith('memex.change:'))
      .forEach((key) => localStorage.removeItem(key));
    const url = new URL(window.location.href);
    url.searchParams.set('data', set.id);
    // This device's copy (IndexedDB) too, before the page goes
    void localCache.clearAll().finally(() => window.location.assign(url));
  };
  bar.append(button);
}
// Not over the installed app
if (!window.matchMedia('(display-mode: standalone)').matches) document.body.append(bar);
