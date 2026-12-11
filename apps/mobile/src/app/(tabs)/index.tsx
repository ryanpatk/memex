import { useEffect, useRef } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { parseComposer, type Part } from '@memex/core';
import { FIXTURE_MODE } from '../../data/config';
import { useJournal } from '../../data/useJournal';
import { Composer } from '../../journal/Composer';
import { JournalFeed } from '../../journal/JournalFeed';
import { PendingSaves, usePendingSaves } from '../../journal/PendingSaves';
import { useComposerToasts } from '../../journal/useComposerToasts';
import { useEntryActions } from '../../journal/useEntryActions';
import { AccountButton } from '../../ui/AccountButton';
import { Canvas } from '../../ui/Canvas';
import { FeedEmpty, FeedError, FeedSkeleton } from '../../ui/FeedStates';
import { ScreenHeader } from '../../ui/ScreenHeader';


/** Entries of a newest-first feed above today's separator (and below the one before it: a phone whose clock was wrong saved "tomorrow"). */
const countToday = (feed: Part[]) => {
  const sep = feed.findIndex((p) => p.kind === 'day' && p.label === 'Today');
  if (sep < 0) return 0;
  const above = feed.slice(0, sep);
  return above.slice(above.findLastIndex((p) => p.kind === 'day') + 1).reduce((n, p) => n + (p.kind === 'run' ? p.entries.length : 1), 0);
};

/**
 * Journal (home): every jot, link, note and task, newest at the bottom, with
 * the composer above the tab bar (decision 16A). `memex:///?draft=…` opens
 * it with text in the composer (nothing is saved until you send).
 */
export default function JournalScreen() {
  const { journal, isLoading, unavailable, error, refreshing, refresh } = useJournal();
  const actions = useEntryActions();
  const placeToasts = useComposerToasts();
  const pending = usePendingSaves();
  const params = useLocalSearchParams<{ draft?: string; send?: string }>();
  const today = journal ? countToday(journal.feed) : undefined;

  // DEV-ONLY, demo data only: `?draft=…&send=1` sends the draft, so the
  // simulator (which can't be tapped from scripts) can prove the save path.
  const sentDraft = useRef<string | null>(null);
  useEffect(() => {
    if (!__DEV__ || FIXTURE_MODE === 'off' || params.send !== '1' || !params.draft || !journal) return;
    if (sentDraft.current === params.draft) return;
    sentDraft.current = params.draft;
    const result = parseComposer(params.draft, journal.spaces);
    if (result.kind !== 'empty') void actions.compose(result).catch(() => {});
  }, [actions, journal, params.draft, params.send]);

  const draft = params.send === '1' ? undefined : params.draft;

  return (
    <Canvas>
      {/* m01: the hero reads “Today” with today's count; Tasks lives on the Spaces tab */}
      <ScreenHeader title="Journal" hero="Today" count={today} trailing={<AccountButton />} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
        {isLoading ? (
          <FeedSkeleton />
        ) : unavailable ? (
          <FeedError error={error} onRetry={refresh} retrying={refreshing} />
        ) : !journal?.entries.length && !pending.length ? (
          <FeedEmpty />
        ) : journal?.entries.length ? (
          <JournalFeed parts={journal.feed} spaces={journal.spaces} filer={journal.filer} refreshing={refreshing} onRefresh={refresh} pending={pending} />
        ) : (
          <View style={styles.fill} />
        )}
        {!isLoading && (unavailable || !journal?.entries.length) && pending.length > 0 && (
          <View style={styles.pendingOnly}>
            <PendingSaves items={pending} />
          </View>
        )}
        {/* Shown even when the Journal didn't load: offline, its saves wait on the phone. */}
        {!isLoading && (
          <Composer spaces={journal?.spaces ?? []} filer={journal?.filer} onSubmit={actions.compose} draft={draft} onTop={placeToasts} />
        )}
      </KeyboardAvoidingView>
    </Canvas>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pendingOnly: { paddingHorizontal: 17, paddingBottom: 10 },
});
