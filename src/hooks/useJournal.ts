import { useCallback, useMemo } from 'react';
import { useAllLinks } from './useLinks';
import { useAllNotes } from './useNotes';
import { useAllTasks } from './useTasks';
import { useProfiles } from './useProfiles';
import { useAllSelfMessages } from './useSelfMessages';
import { useProfileLinkMembership } from './useProfileLinks';
import { useProfileNoteMembership } from './useProfileNotes';
import { useProfileTaskMembership } from './useProfileTasks';
import { useSpaceColors } from './useSpaceColors';
import { usePendingProposals } from './useProposals';
import { buildEntries, createFiler, inboxOf, toJournalSpaces } from '@memex/core';
import { loadStateOf } from '../utils/loadState';
import { useSettled } from './useSettled';

/** Everything the Journal is made of, as loaded (React Query dedupes the fetches). */
const useJournalData = () => {
  const links = useAllLinks();
  const notes = useAllNotes();
  const tasks = useAllTasks();
  const jots = useAllSelfMessages();
  const { data: profiles } = useProfiles();
  const { data: linkRows } = useProfileLinkMembership();
  const { data: noteRows } = useProfileNoteMembership();
  const { data: taskRows } = useProfileTaskMembership();
  const colors = useSpaceColors();

  const loadState = loadStateOf([links, notes, tasks, jots]);
  const { refetch: refetchLinks } = links;
  const { refetch: refetchNotes } = notes;
  const { refetch: refetchTasks } = tasks;
  const { refetch: refetchJots } = jots;
  const refetch = useCallback(
    () => Promise.all([refetchLinks(), refetchNotes(), refetchTasks(), refetchJots()]),
    [refetchJots, refetchLinks, refetchNotes, refetchTasks],
  );

  const spaces = useMemo(() => toJournalSpaces(profiles ?? [], colors), [colors, profiles]);
  /** What the entries are built from: one object, new only when something in it changed. */
  const source = useMemo(
    () => ({
      jots: jots.data ?? [],
      links: links.data ?? [],
      notes: notes.data ?? [],
      tasks: tasks.data ?? [],
      spaces,
      membership: { links: linkRows ?? [], notes: noteRows ?? [], tasks: taskRows ?? [] },
    }),
    [jots.data, linkRows, links.data, noteRows, notes.data, spaces, taskRows, tasks.data],
  );
  return { loadState, refetch, spaces, source };
};

/**
 * The Journal's data: every entry (jots + links + notes + tasks, oldest
 * first), the spaces and the filing suggester. Reads only; the page owns the
 * writes. `loadState` covers the entries' four reads ('failed' when one
 * errored, or paused offline, with nothing cached); `refetch` retries them.
 *
 * Entries are always current. The suggester learns from what you've filed
 * and is the costly part, so it catches up once you pause (useSettled): a
 * save never waits for it. It can judge entries newer than itself.
 */
export const useJournal = () => {
  const { loadState, refetch, spaces, source } = useJournalData();
  const isLoading = loadState === 'loading';
  const entries = useMemo(() => buildEntries(source), [source]);
  const learnt = useMemo(() => ({ entries, spaces }), [entries, spaces]);
  const settled = useSettled(learnt, loadState === 'ready');
  const filer = useMemo(() => createFiler(settled.entries, settled.spaces), [settled]);
  return useMemo(
    () => ({ isLoading, loadState, refetch, spaces, entries, filer }),
    [entries, filer, isLoading, loadState, refetch, spaces],
  );
};

/** The Inbox page: filing suggestions and agents' pending proposals, always current. */
export const useInbox = () => {
  const { loadState, refetch, spaces, source } = useJournalData();
  const { data: proposalRows } = usePendingProposals();
  const isLoading = loadState === 'loading';
  return useMemo(() => {
    const entries = buildEntries(source);
    const inbox = inboxOf(entries, createFiler(entries, spaces));
    return { isLoading, loadState, refetch, spaces, entries, inbox, proposals: proposalRows ?? [] };
  }, [isLoading, loadState, proposalRows, refetch, source, spaces]);
};

/**
 * What waits in the Inbox, for its count on the top bar of every page.
 * Suggestions are worked out once things have been still for a moment, never
 * while you're saving; proposals count at once.
 */
export const useInboxSummary = () => {
  const { loadState, spaces, source } = useJournalData();
  const { data: proposalRows } = usePendingProposals();
  const settled = useSettled(source, loadState === 'ready');
  const inbox = useMemo(() => {
    const entries = buildEntries(settled);
    return inboxOf(entries, createFiler(entries, settled.spaces));
  }, [settled]);
  const proposals = proposalRows ?? [];
  return { spaces, inbox, proposals, inboxCount: inbox.length + proposals.length };
};
