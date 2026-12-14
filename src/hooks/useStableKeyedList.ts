import { useRef } from 'react';

/**
 * Pure comparator: returns `prev` when `next` has the exact same elements in
 * the exact same order, otherwise returns `next`.
 */
export function stabilizeList<A extends readonly unknown[]>(
  prev: A,
  next: A,
  sameItem: (a: A[number], b: A[number]) => boolean = Object.is,
): A {
  if (prev === next) return prev;
  if (prev.length === next.length && prev.every((item, index) => sameItem(item, next[index]))) {
    return prev;
  }
  return next;
}

/**
 * Returns the previous array reference when the new array has the exact same
 * items in the exact same order (by `Object.is` or a custom comparator).
 *
 * Keeps downstream `useMemo` / `React.memo` consumers completely quiet during
 * live search when consecutive keystrokes match the same ordered result set.
 */
export function useStableList<A extends readonly unknown[]>(
  next: A,
  sameItem: (a: A[number], b: A[number]) => boolean = Object.is,
): A {
  const ref = useRef<A>(next);
  const stable = stabilizeList(ref.current, next, sameItem);
  ref.current = stable;
  return stable;
}
