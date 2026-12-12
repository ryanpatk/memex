/*
 * Changes: everything you create, edit, file, reorder or delete, kept on the
 * device first and sent to the server behind it (docs/instant-save.md;
 * CONTEXT.md → Change). What's on screen is the server's rows with the
 * changes still on their way laid over them (`applyChanges`), so a change
 * shows in the same frame, and one that can't be made rolls back by simply
 * being taken out of the log.
 */

/**
 * What a change is to. Most are rows by id; filings say what's filed where,
 * keyed `<space> <item>`, and deck links what's in which deck, keyed
 * `<deck> <link>`.
 */
export type ChangeTable =
  | 'jots'
  | 'links'
  | 'notes'
  | 'tasks'
  | 'spaces'
  | 'views'
  | 'proposals'
  | 'decks'
  | 'deckLinks'
  | 'spaceLinks'
  | 'spaceNotes'
  | 'spaceTasks';

export type ChangeKind = 'create' | 'update' | 'delete';

export type ChangeFields = Record<string, unknown>;

export interface Change {
  id: string;
  table: ChangeTable;
  /** The row's id, or `<space id> <item id>` for filing. */
  key: string;
  kind: ChangeKind;
  /** A create's whole row, an update's changed fields, what a delete needs to say. */
  fields: ChangeFields;
  /** What long text said before these edits, as a fingerprint: tells a late edit that another device got there first. */
  base?: Record<string, string>;
  /** …and what earlier tries sent: one may have got there with only its answer lost. */
  tried?: string[];
  /** Doesn't count as editing: the row's `updated_at` stays (a pin, a page's title arriving). */
  quiet?: boolean;
  /** Not to be sent yet (`release`). Shown all the same. */
  hold?: boolean;
  /** Whose it is. Only shown and sent while they're signed in. */
  owner: string | null;
  /** ISO time it was made. */
  at: string;
  attempts: number;
  /** `failed`: the server refused it; it waits for Retry or Discard. */
  status: 'waiting' | 'failed';
  nextAttemptAt: number;
  lastError: string | null;
}

/** How a change not on the server yet is doing. */
export type ChangeState = 'saving' | 'retrying' | 'failed';

/** A change as the screen needs it: what it does to the rows, and how it's doing. */
export interface AppliedChange {
  table: ChangeTable;
  key: string;
  kind: ChangeKind;
  fields: ChangeFields;
  at: string;
  quiet?: boolean;
  /** Left out once it's on the server. */
  state?: ChangeState;
}

/** Where changes are kept between visits, one entry each. */
export interface ChangeStorage {
  load(): Promise<Change[]> | Change[];
  put(change: Change): void;
  remove(id: string): void;
}
