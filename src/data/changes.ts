import { applyChanges, createChangeLog, createChangeSender, rolledBackMessage, staysOnScreen, touches, CHANGE_TABLES, type AppliedChange, type Change, type ChangeTable } from '@memex/core';
import { repository } from './repository';
import { queryClient } from './queryClient';
import { changeStorage, onAbandoned } from './changeStorage';
import { onLinkSaved } from './linkSavedHook';
import { notices } from '../utils/notices';

/*
 * The app's change log (@memex/core/changes, docs/instant-save.md): every
 * write in the app is put here, shows at once, and is sent behind it. The
 * lists in the React Query cache hold the server's rows; hooks/useRows.ts
 * lays the changes still on their way over them.
 */

/** Where each table's rows are in the React Query cache. */
export const CACHE_KEYS: Record<ChangeTable, readonly string[]> = {
  jots: ['self-messages', 'list'],
  links: ['links', 'list'],
  notes: ['notes', 'list'],
  tasks: ['tasks', 'list'],
  spaces: ['profiles', 'list'],
  views: ['saved-views', 'list'],
  proposals: ['proposals', 'pending'],
  decks: ['decks', 'list'],
  deckLinks: ['deck-links', 'list'],
  spaceLinks: ['profile-links', 'list', 'membership'],
  spaceNotes: ['profile-notes', 'list', 'membership'],
  spaceTasks: ['profile-tasks', 'list', 'membership'],
};

/** It's on the server: the cached rows have it now. */
const keepInCache = (change: AppliedChange) => {
  for (const table of Object.keys(CHANGE_TABLES) as ChangeTable[]) {
    if (!touches(table, change)) continue;
    queryClient.setQueryData<object[]>(CACHE_KEYS[table], (rows) => (rows ? applyChanges(table, rows, [change]) : rows));
  }
};

export const changes = createChangeLog({
  send: createChangeSender(repository, {
    onBothKept: (note) => notices.publish(`“${note.title?.trim() || 'A note'}” was also edited on another device. Both versions are kept.`),
  }),
  storage: changeStorage,
  newId: () => crypto.randomUUID(),
  onConfirmed: (change: AppliedChange) => {
    keepInCache(change);
    if (change.table === 'links' && change.kind === 'create') onLinkSaved.run(change.key);
  },
  onRefused: (change: Change, error: unknown) => {
    console.error(`The server refused to ${change.kind} something in ${change.table}:`, error);
    // What you wrote stays, and the shell's line (ShellNotices) offers Retry
    if (staysOnScreen(change)) return 'keep';
    const message = rolledBackMessage(change);
    if (message) notices.publish(message);
    return 'drop';
  },
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void changes.retry());
  onAbandoned.run = () => void changes.adopt();
}

/** A table's rows as the screen shows them (server rows with what's on its way), outside React. */
export const rowsNow = <Row extends object>(table: ChangeTable): Row[] | undefined => {
  const rows = queryClient.getQueryData<Row[]>(CACHE_KEYS[table]);
  return rows && applyChanges(table, rows, changes.view(table));
};
