import { useEffect, useRef } from 'react';

/*
 * Pressing the tab you're on takes its list back to where it starts, as on
 * any iPhone app. The tab bar says which (press); each tab's screen listens
 * (useTabAgain) with its own idea of the start: the top, or the Journal's
 * newest entry.
 */

const listeners = new Map<string, Set<() => void>>();

export const tabAgain = {
  press: (tab: string) => listeners.get(tab)?.forEach((run) => run()),
  listen: (tab: string, run: () => void) => {
    const set = listeners.get(tab) ?? new Set();
    listeners.set(tab, set.add(run));
    return () => void set.delete(run);
  },
};

export const useTabAgain = (tab: string, run: () => void) => {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => tabAgain.listen(tab, () => latest.current()), [tab]);
};
