import { useCallback, useMemo, useState } from 'react';
import { useTheme } from '../theme/theme';
import { useToast } from '../ui/Toast';
import { useDismissed, useHiddenEntries, useRepository } from './DataProvider';
import { toJournal } from './journal';
import { refreshFailed } from './refreshFailed';
import { useRows } from './useRows';

/*
 * React Query over the Repository for the Journal. One query per resource
 * (keys.ts), so a shared @memex/react package can take these over later.
 * Every tab reads this; React Query dedupes the fetches. Entries waiting out
 * their Undo window are left out.
 *
 * `unavailable`: some of it never loaded (offline on a cold start, or the
 * server said no). A failed query isn't pending in React Query v5, so
 * `journal` is still built (from what did load; the composer needs it to
 * keep saves offline), and screens show FeedError instead of an empty state.
 * A pull-to-refresh that fails while older data is on screen says so in a toast.
 */

export const useJournal = () => {
  const { palette, cards } = useTheme();
  const repository = useRepository();
  const hidden = useHiddenEntries();
  const dismissed = useDismissed();
  const toast = useToast();
  const jots = useRows('jots', () => repository.jots.getAll());
  const links = useRows('links', () => repository.links.getAll());
  const notes = useRows('notes', () => repository.notes.getAll());
  const tasks = useRows('tasks', () => repository.tasks.getAll());
  const spaces = useRows('spaces', () => repository.spaces.getAll());
  const linkRows = useRows('spaceLinks', () => repository.spaceLinks.listMembership());
  const noteRows = useRows('spaceNotes', () => repository.spaceNotes.listMembership());
  const taskRows = useRows('spaceTasks', () => repository.spaceTasks.listMembership());
  const all = [jots, links, notes, tasks, spaces, linkRows, noteRows, taskRows];
  const [refreshing, setRefreshing] = useState(false);

  const isLoading = all.some((q) => q.isPending);
  const failed = all.find((q) => q.isError && q.data === undefined);
  const unavailable = Boolean(failed);
  const error = failed?.error ?? null;

  const journal = useMemo(() => {
    if (isLoading) return null;
    const shown = <T extends { id: string }>(kind: string, rows: T[] | undefined) =>
      hidden.size ? (rows ?? []).filter((r) => !hidden.has(`${kind}:${r.id}`)) : (rows ?? []);
    return toJournal(
      {
        jots: shown('jot', jots.data),
        links: shown('link', links.data),
        notes: shown('note', notes.data),
        tasks: shown('task', tasks.data),
        spaces: spaces.data ?? [],
        membership: { links: linkRows.data ?? [], notes: noteRows.data ?? [], tasks: taskRows.data ?? [] },
      },
      palette.spaceFallback,
      new Date(),
      dismissed,
      cards.spaceColors,
    );
  }, [isLoading, hidden, dismissed, jots.data, links.data, notes.data, tasks.data, spaces.data, linkRows.data, noteRows.data, taskRows.data, palette.spaceFallback, cards.spaceColors]);

  const refetchers = all.map((q) => q.refetch);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const results = await Promise.all(refetchers.map((refetch) => refetch()));
      const stale = results.find((r) => r.isError && r.data !== undefined);
      if (stale) toast.show(refreshFailed(stale.error), { tone: 'error' });
    } finally {
      setRefreshing(false);
    }
    // refetch functions are stable per query
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);

  return { journal, isLoading, unavailable, error, refreshing, refresh };
};
