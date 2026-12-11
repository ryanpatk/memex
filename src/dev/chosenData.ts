/*
 * Which made-up data the app runs on in dev (`VITE_MEMEX_FIXTURES=1 npm run
 * dev`): the demo, or data meant to break the interface (@memex/core/memory
 * worstData). Chosen with the switch at the foot of the page, or `?data=`.
 * Dev only: production builds carry neither this nor the data.
 */

export const DATA_SETS = [
  { id: 'demo', label: 'Demo data', fixtures: '1' },
  { id: 'worst', label: 'Worst case', fixtures: 'worst' },
  { id: 'empty', label: 'Empty', fixtures: 'empty' },
  { id: 'one', label: 'One', fixtures: 'one' },
  { id: 'many', label: '3,000', fixtures: 'large' },
] as const;

const KEY = 'memex.dev.data';

/** The set chosen for this tab: `?data=` if it's in the address, else the last one picked. */
export const chosenSet = () => {
  const asked = new URLSearchParams(window.location.search).get('data');
  try {
    if (asked) window.sessionStorage.setItem(KEY, asked);
    return DATA_SETS.find((set) => set.id === (asked ?? window.sessionStorage.getItem(KEY)));
  } catch {
    return DATA_SETS.find((set) => set.id === asked);
  }
};

/** The fixtures to run on: the chosen set, else what dev was started with. */
export const chosenData = (fixtures: string): string => chosenSet()?.fixtures ?? fixtures;
