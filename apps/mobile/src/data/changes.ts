import type { QueryClient, QueryKey } from '@tanstack/react-query';
import {
  applyChanges,
  CHANGE_TABLES,
  createChangeLog,
  createChangeSender,
  rolledBackMessage,
  staysOnScreen,
  touches,
  type AppliedChange,
  type Change,
  type ChangeStorage,
  type ChangeTable,
  type OutboxStorage,
  type Repository,
} from '@memex/core';
import { keys } from './keys';

/*
 * The phone's change log (core's, the same one as the web's:
 * docs/instant-save.md). Every edit, tick, filing, pin, reorder and delete
 * goes in it: it shows at once, is kept on the phone, and is sent behind it,
 * so being offline no longer undoes what you did. New things from the
 * composer and the share sheet still go through saves.ts and its outbox.
 *
 * The lists in the React Query cache hold the server's rows; useRows.ts lays
 * the changes still on their way over them.
 */

/** Where each table's rows are in the React Query cache (saved views aren't on the phone). */
export const TABLE_KEYS: Partial<Record<ChangeTable, QueryKey>> = {
  jots: keys.jots,
  links: keys.links,
  notes: keys.notes,
  tasks: keys.tasks,
  spaces: keys.spaces,
  proposals: keys.proposals,
  spaceLinks: keys.linkMembership,
  spaceNotes: keys.noteMembership,
  spaceTasks: keys.taskMembership,
};

export interface PhoneChangesDeps {
  queryClient: QueryClient;
  repository: Repository;
  /** A fresh UUID. */
  newId: () => string;
  storage?: ChangeStorage;
  /** The server said no: what to say, and whether it's still there to retry. */
  onRefused?: (message: string, kept: boolean) => void;
  onBothKept?: (title: string) => void;
  now?: () => number;
}

export const createPhoneChanges = ({ queryClient, repository, newId, storage, onRefused, onBothKept, now }: PhoneChangesDeps) =>
  createChangeLog({
    newId,
    storage,
    now,
    send: createChangeSender(repository, { now, onBothKept: (note) => onBothKept?.(note.title?.trim() || 'A note') }),
    onConfirmed: (change: AppliedChange) => {
      for (const table of Object.keys(CHANGE_TABLES) as ChangeTable[]) {
        const key = TABLE_KEYS[table];
        if (key && touches(table, change)) queryClient.setQueryData<object[]>(key, (rows) => (rows ? applyChanges(table, rows, [change]) : rows));
      }
    },
    onRefused: (change: Change, error: unknown) => {
      console.warn(`The server refused to ${change.kind} something in ${change.table}:`, error);
      const kept = staysOnScreen(change);
      const message = rolledBackMessage(change);
      // Once: it's tried again each time the app opens
      if (message && change.attempts === 0) onRefused?.(kept ? 'That edit didn’t save. It’s kept on this phone.' : message, kept);
      return kept ? 'keep' : 'drop';
    },
  });

/** Changes as one encrypted value (outboxStorage's kind), written one at a time. */
export const changesIn = (storage: OutboxStorage, onError?: (error: unknown) => void): ChangeStorage => {
  const kept = new Map<string, Change>();
  let writing: Promise<unknown> = Promise.resolve();
  let queued = false;
  const write = () => {
    if (queued) return; // one write for a burst of changes
    queued = true;
    writing = writing
      .then(() => {
        queued = false;
        return storage.write(JSON.stringify([...kept.values()]));
      })
      .catch((error) => onError?.(error));
  };
  return {
    async load() {
      try {
        const stored: unknown = JSON.parse((await storage.read()) ?? '[]');
        const changes = Array.isArray(stored) ? (stored as Change[]).filter((change) => change?.id && change.table in CHANGE_TABLES) : [];
        changes.forEach((change) => {
          if (!kept.has(change.id)) kept.set(change.id, change);
        });
        return changes;
      } catch (error) {
        onError?.(error);
        return [];
      }
    },
    put(change) {
      kept.set(change.id, change);
      write();
    },
    remove(id) {
      kept.delete(id);
      write();
    },
  };
};
