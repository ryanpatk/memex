import { replaceEqualDeep } from '@tanstack/react-query';

/**
 * Structural sharing for a list of rows, matched by key instead of by
 * position. React Query's own compares old and new by index, so one row
 * added at the top makes every row after it look changed, and every card on
 * screen renders again. Here a row that's the same is the same object,
 * wherever it moved to, and a list that's the same is the same list.
 */
export const shareRows =
  <Row>(keyOf: (row: Row) => string) =>
  (before: unknown, after: unknown): unknown => {
    if (before === after || !Array.isArray(before) || !Array.isArray(after)) return after;
    const known = new Map<string, Row>();
    for (const row of before as Row[]) known.set(keyOf(row), row);
    let same = before.length === after.length;
    const out = (after as Row[]).map((row, i) => {
      const old = known.get(keyOf(row));
      const shared = old === undefined || old === row ? row : (replaceEqualDeep(old, row) as Row);
      if (shared !== before[i]) same = false;
      return shared;
    });
    return same ? before : out;
  };
