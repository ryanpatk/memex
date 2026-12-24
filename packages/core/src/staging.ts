/**
 * The Staging Tray (docs/staging-tray.md): one ordered set of staged cards,
 * gathered by selecting (X, ⌘/Ctrl-click, Shift-click, a long press, the
 * card's stage key) or by dropping a card on the tray, and kept until it is
 * made into a deck, added to one, or cleared. Staged items are item keys
 * (`${type}:${id}`, as `itemKey` makes them). Pure: the web app keeps the
 * list in its store and this session's storage.
 */

import { parseItemKey } from './stream/items';

/** A key the tray can hold: a saved link, note, task or jot (never an optimistic `temp-` row). */
export const isStageableKey = (key: unknown): key is string =>
  typeof key === 'string' && /^(link|note|task|jot):(?!temp-)\S+$/.test(key);

/** Adds keys after the ones already staged, in the order given; ones already there stay where they are. */
export const stageKeys = (staged: readonly string[], keys: readonly string[]): string[] => {
  const seen = new Set(staged);
  const next = [...staged];
  for (const key of keys) {
    if (!isStageableKey(key) || seen.has(key)) continue;
    seen.add(key);
    next.push(key);
  }
  return next;
};

/** Takes keys out of the tray. */
export const unstageKeys = (staged: readonly string[], keys: readonly string[]): string[] => {
  const gone = new Set(keys);
  return staged.filter((key) => !gone.has(key));
};

/** Stages a key that isn't staged, unstages one that is. */
export const toggleStaged = (staged: readonly string[], key: string): string[] =>
  staged.includes(key) ? unstageKeys(staged, [key]) : stageKeys(staged, [key]);

/** Moves the staged item at `from` to `to` (clamped); anything out of range leaves the order as it is. */
export const moveStaged = (staged: readonly string[], from: number, to: number): string[] => {
  if (from < 0 || from >= staged.length) return [...staged];
  const target = Math.max(0, Math.min(staged.length - 1, to));
  if (target === from) return [...staged];
  const next = [...staged];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
};

/** The link ids among staged keys, in tray order: only links go in a deck. */
export const stagedLinkIds = (staged: readonly string[]): string[] =>
  staged.flatMap((key) => {
    const parsed = parseItemKey(key);
    return parsed.type === 'link' ? [parsed.id] : [];
  });

/** What the tray kept for this session, read forgivingly: anything malformed is an empty tray. */
export interface StagedState {
  keys: string[];
  /** The tray is open (a computer's panel); collapsed to its count when false. */
  open: boolean;
}

export const EMPTY_STAGED: StagedState = { keys: [], open: false };

export const parseStagedState = (raw: string | null | undefined): StagedState => {
  if (!raw) return EMPTY_STAGED;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return EMPTY_STAGED;
    const { keys, open } = value as { keys?: unknown; open?: unknown };
    const list = Array.isArray(keys) ? stageKeys([], keys.filter(isStageableKey)) : [];
    return { keys: list, open: list.length > 0 && open === true };
  } catch {
    return EMPTY_STAGED;
  }
};

export const serializeStagedState = (state: StagedState): string =>
  JSON.stringify({ keys: state.keys, open: state.keys.length > 0 && state.open });

/**
 * A name to start a deck from: the site most of the links are from (when at
 * least half are), else `fallback`.
 */
export const suggestStagedDeckName = (hosts: readonly string[], fallback = 'New deck'): string => {
  const counts = new Map<string, number>();
  hosts.forEach((raw) => {
    const host = raw.replace(/^www\./, '').trim();
    if (host) counts.set(host, (counts.get(host) ?? 0) + 1);
  });
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return top && top[1] * 2 >= hosts.length && hosts.length > 0 ? top[0] : fallback;
};

/** “4 staged”, for the tray's header and its collapsed pill. */
export const stagedCountLabel = (count: number, format: (n: number) => string = String): string => `${format(count)} staged`;
