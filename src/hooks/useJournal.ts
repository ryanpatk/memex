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
import { buildEntries, createFiler, inboxOf, toJournalSpaces, type Entry } from '@memex/core';
import { SHOW_FILING_SUGGESTIONS } from '../constants/modules';
import { loadStateOf } from '../utils/loadState';
import { useArriving } from './useArriving';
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

  const loaded = loadStateOf([links, notes, tasks, jots]);
  const arriving = useArriving();
  const loadState = loaded === 'ready' && arriving ? 'loading' : loaded;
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
  return { loadState, arriving: arriving && loadState === 'loading', refetch, spaces, source };
};

const NO_ENTRIES: Entry[] = [];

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
  const { loadState, arriving, refetch, spaces, source } = useJournalData();
  const isLoading = loadState === 'loading';
  // All at once: half the entries would be pushed aside by the other half
  const entries = useMemo(() => (arriving ? NO_ENTRIES : buildEntries(source)), [arriving, source]);
  const learnt = useMemo(() => ({ entries, spaces }), [entries, spaces]);
  const settled = useSettled(learnt, loadState === 'ready');
  const filer = useMemo(() => createFiler(settled.entries, settled.spaces), [settled]);
  return useMemo(
    () => ({ isLoading, loadState, refetch, spaces, entries, filer }),
    [entries, filer, isLoading, loadState, refetch, spaces],
  );
};

/**
 * The Inbox page: filing suggestions and agents' pending proposals. What you
 * file or delete leaves at once; new suggestions come once you pause (they
 * learn from what you've filed, which is the costly part).
 */
export const useInbox = () => {
  const { loadState: loaded, refetch, spaces, source } = useJournalData();
  const { data: proposalRows, fetchStatus, failureCount } = usePendingProposals();
  // Agents' proposals go above the suggestions: not until both are here
  const proposalsArriving = proposalRows === undefined && fetchStatus === 'fetching' && failureCount === 0;
  const loadState = loaded === 'ready' && proposalsArriving ? 'loading' : loaded;
  const isLoading = loadState === 'loading';
  const entries = useMemo(() => buildEntries(source), [source]);
  const settled = useSettled(source, loadState === 'ready');
  const suggested = useMemo(() => {
    if (!SHOW_FILING_SUGGESTIONS) return [];
    const then = buildEntries(settled);
    return inboxOf(then, createFiler(then, settled.spaces));
  }, [settled]);
  return useMemo(() => {
    const unfiled = new Map(entries.filter((entry) => entry.spaces.length === 0).map((entry) => [entry.id, entry]));
    const inbox = suggested.flatMap(({ entry, suggestion }) => {
      const now = unfiled.get(entry.id);
      return now && now.kind !== 'jot' ? [{ entry: now, suggestion }] : [];
    });
    return { isLoading, loadState, refetch, spaces, entries, inbox, proposals: proposalRows ?? [] };
  }, [entries, isLoading, loadState, proposalRows, refetch, spaces, suggested]);
};

/**
 * What waits in the Inbox, for its count on the top bar of every page.
 * Suggestions are worked out once things have been still for a moment, never
 * while you're saving; proposals count at once.
 */
export const useInboxSummary = () => {
  const { loadState, arriving, spaces, source } = useJournalData();
  const { data: proposalRows } = usePendingProposals();
  const settled = useSettled(source, loadState === 'ready');
  const inbox = useMemo(() => {
    // No count until there's one to keep
    if (arriving || !SHOW_FILING_SUGGESTIONS) return [];
    const entries = buildEntries(settled);
    return inboxOf(entries, createFiler(entries, settled.spaces));
  }, [arriving, settled]);
  const proposals = (!arriving && proposalRows) || [];
  return { spaces, inbox, proposals, inboxCount: inbox.length + proposals.length };
};
