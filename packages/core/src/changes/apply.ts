import { orderSpaces } from '../spaceOrder';
import type { Profile } from '../types';
import type { AppliedChange, ChangeTable } from './types';

type Row = Record<string, unknown>;

interface TableShape {
  /** The columns that make a row's key, in order. */
  keyOf: readonly string[];
  /** Where a new row goes. */
  add: 'start' | 'end';
  /** Rows elsewhere that go when the row they point at does (the database's ON DELETE CASCADE). */
  goesWith?: Partial<Record<ChangeTable, string>>;
}

const ID = ['id'] as const;

export const CHANGE_TABLES: Record<ChangeTable, TableShape> = {
  jots: { keyOf: ID, add: 'end', goesWith: { spaces: 'profile_id' } },
  links: { keyOf: ID, add: 'start' },
  notes: { keyOf: ID, add: 'start' },
  tasks: { keyOf: ID, add: 'start' },
  spaces: { keyOf: ID, add: 'end' },
  views: { keyOf: ID, add: 'end' },
  proposals: { keyOf: ID, add: 'end' },
  // A deck whose home space goes keeps its place (space_id is cleared on the server)
  decks: { keyOf: ID, add: 'end' },
  deckLinks: { keyOf: ['deck_id', 'link_id'], add: 'end', goesWith: { decks: 'deck_id', links: 'link_id' } },
  spaceLinks: { keyOf: ['profile_id', 'link_id'], add: 'end', goesWith: { spaces: 'profile_id', links: 'link_id' } },
  spaceNotes: { keyOf: ['profile_id', 'note_id'], add: 'end', goesWith: { spaces: 'profile_id', notes: 'note_id' } },
  spaceTasks: { keyOf: ['profile_id', 'task_id'], add: 'end', goesWith: { spaces: 'profile_id', tasks: 'task_id' } },
};

/** The tables about what's filed where. */
export const FILING: readonly ChangeTable[] = ['spaceLinks', 'spaceNotes', 'spaceTasks'];

/** Rows that join two others (`<a> <b>` keys): filings and a deck's links. Adding one that's there already is harmless. */
export const JOINS: readonly ChangeTable[] = [...FILING, 'deckLinks'];

/** `<space> <item>`: the key of one filing. */
export const filingKey = (spaceId: string, itemId: string) => `${spaceId} ${itemId}`;

export const rowKey = (table: ChangeTable, row: object): string =>
  CHANGE_TABLES[table].keyOf.map((column) => String((row as Row)[column])).join(' ');

/** Whether a change to `change.table` can show in `table`'s rows: its own, or a delete that takes rows with it. */
export const touches = (table: ChangeTable, change: Pick<AppliedChange, 'table' | 'kind'>): boolean =>
  change.table === table || (change.kind === 'delete' && CHANGE_TABLES[table].goesWith?.[change.table] !== undefined);

/**
 * The rows with the changes made to them, oldest first. Rows nothing
 * happened to are the same objects, and a list nothing happened to is the
 * same list. A new row says how its save is doing (`save_state`) until it's
 * on the server.
 */
export function applyChanges<R extends object>(table: ChangeTable, rows: R[], changes: readonly AppliedChange[]): R[] {
  let out = rows;
  for (const change of changes) {
    if (!touches(table, change)) continue;
    if (change.table !== table) {
      const column = CHANGE_TABLES[table].goesWith![change.table]!;
      if (out.some((row) => (row as Row)[column] === change.key)) out = out.filter((row) => (row as Row)[column] !== change.key);
      continue;
    }
    const at = out.findIndex((row) => rowKey(table, row) === change.key);
    if (change.kind === 'delete') {
      if (at >= 0) out = out.filter((_, i) => i !== at);
    } else if (at >= 0) {
      const edited = change.quiet || change.kind === 'create' ? {} : { updated_at: change.at };
      const next = { ...out[at], ...change.fields, ...edited };
      out = out.map((row, i) => (i === at ? next : row));
    } else if (change.kind === 'create') {
      const row = { ...change.fields, ...(change.state ? { save_state: change.state } : {}) } as R;
      out = CHANGE_TABLES[table].add === 'start' ? [row, ...out] : [...out, row];
    }
    // An update to a row that isn't here (deleted elsewhere): nothing to show
  }
  if (out !== rows && table === 'spaces') return orderSpaces(out as unknown as Profile[]) as unknown as R[];
  return out;
}
