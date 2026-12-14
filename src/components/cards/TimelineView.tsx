import { useEffect, useMemo } from 'react';
import { Plus, Search } from 'lucide-react';
import type { StreamItem } from '@memex/core';
import { useJournal } from '../../hooks/useJournal';
import { useStableList } from '../../hooks/useStableKeyedList';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import JournalFeed from '../journal/JournalFeed';
import LoadErrorState from '../LoadErrorState';
import { EmptySlot } from './Controls';
import '../../styles/journal.css';

/*
 * Everything's Timeline layout (`?view=timeline`; docs/library-views.md →
 * Timeline): what the Journal was. Every card and jot in time order with day
 * breaks, newest at the bottom, the composer docked under it (its syntax
 * unchanged: text is a jot, a lone URL a link, `[] ` a task, ⌘↵ a note).
 * The search bar and chips above filter the feed with the same matcher the
 * other layouts use; a jot is only its text, so it drops out of any search
 * that asks for a site, a type or a deck.
 */

interface TimelineViewProps {
  /** Whether a search or a chip is on. */
  filtered: boolean;
  itemsByKey: Map<string, StreamItem>;
  itemTest: (item: StreamItem) => boolean;
  jotTest: (jot: { body: string; created_at: string; profile_id?: string | null }) => boolean;
  flash: (message: string, action?: ToastAction) => void;
  dismiss: () => void;
  /** How many entries the feed shows, once they're in. */
  onCount: (count: number | undefined) => void;
  onClear: () => void;
}

const TimelineView = ({ filtered, itemsByKey, itemTest, jotTest, flash, dismiss, onCount, onClear }: TimelineViewProps) => {
  const { isLoading, loadState, refetch, spaces, entries, filer } = useJournal();

  const rawShown = useMemo(() => {
    if (!filtered) return entries;
    return entries.filter((entry) => {
      if (entry.kind === 'jot') return jotTest(entry.jot);
      const item = itemsByKey.get(entry.id);
      // Saved a moment ago and not in the list yet: it stays in view
      return item ? itemTest(item) : false;
    });
  }, [entries, filtered, itemTest, itemsByKey, jotTest]);
  const shown = useStableList(rawShown);

  const count = loadState === 'ready' ? shown.length : undefined;
  useEffect(() => {
    onCount(count);
    return () => onCount(undefined);
  }, [count, onCount]);

  return (
    <div className="mc-jr-paper mc-ev-timeline">
      <JournalFeed
        entries={shown}
        spaces={spaces}
        filer={filer}
        isLoading={isLoading}
        label="Timeline"
        noFiling
        flash={flash}
        dismiss={dismiss}
        failure={loadState === 'failed' ? <LoadErrorState what="your timeline" onRetry={refetch} /> : undefined}
        empty={
          filtered ? (
            <EmptySlot
              className="is-search"
              title="Nothing matches"
              body="No card or jot fits this search."
              glyph={<Search />}
              action={
                <button type="button" className="mc-btn is-quiet" onClick={onClear}>
                  Clear search
                </button>
              }
            />
          ) : (
            <EmptySlot title="Your timeline starts here" body="Write what’s on your mind, or paste a link." glyph={<Plus />} color="var(--mc-blue)" />
          )
        }
      />
    </div>
  );
};

export default TimelineView;
