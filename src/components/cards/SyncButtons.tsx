import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { SYNC_SOURCES, type SyncSource } from '@memex/core';
import { requestExtensionSync } from '../../data/extensionSync';
import { useExtensionSync } from '../../hooks/useExtensionSync';
import { isRunning, rowStatus, runningSource, SYNC_NAMES, syncedWell, type SyncState } from '../../utils/extensionSync';
import { SiteMark } from './SiteIcons';

/** How long a key shows its tick once a sync is done. */
const DONE_MS = 2000;

type KeyStatus = 'idle' | 'syncing' | 'waiting' | 'done';

function keyStatus(state: SyncState, source: SyncSource, asking: SyncSource | null, done: SyncSource | null): KeyStatus {
  const row = rowStatus(state, source);
  if (row === 'syncing' || asking === source) return 'syncing';
  if (row === 'waiting' || asking) return 'waiting';
  return done === source ? 'done' : 'idle';
}

function keyLabel(source: SyncSource, status: KeyStatus, running: SyncSource | null): string {
  const name = SYNC_NAMES[source];
  if (status === 'syncing') return `Syncing ${name}…`;
  if (status === 'done') return `${name} synced`;
  return status === 'waiting' && running ? `Sync ${name} (after ${SYNC_NAMES[running]})` : `Sync ${name}`;
}

/**
 * One platform's key. While it can't start a run it is `aria-disabled`, not
 * `disabled`: it keeps focus, and a press says what is running.
 */
export const SyncKey = ({ source, status, label, onPress }: { source: SyncSource; status: KeyStatus; label: string; onPress: (source: SyncSource) => void }) => (
  <button
    type="button"
    className="mc-rb hg-sync-btn"
    data-source={source}
    data-status={status}
    aria-label={label}
    title={label}
    aria-busy={status === 'syncing' || undefined}
    aria-disabled={status === 'syncing' || status === 'waiting' || undefined}
    onClick={() => onPress(source)}
  >
    {status === 'done' ? <Check className="hg-eink" aria-hidden="true" /> : <SiteMark brand={source} size={16} />}
  </button>
);

/** The three keys, from the shared sync state (what SyncSheet's rows are drawn from too). */
export const SyncKeys = ({
  state,
  asking = null,
  done = null,
  onPress,
}: {
  state: SyncState;
  asking?: SyncSource | null;
  done?: SyncSource | null;
  onPress: (source: SyncSource) => void;
}) => (
  <div className="hg-sync" role="group" aria-label="Sync">
    {SYNC_SOURCES.map((source) => {
      const status = keyStatus(state, source, asking, done);
      return <SyncKey key={source} source={source} status={status} label={keyLabel(source, status, runningSource(state) ?? asking)} onPress={onPress} />;
    })}
  </div>
);

/**
 * The top bar's sync keys, on a computer only (CardsTopBar): Settings → Sync's
 * Sync button, one press away. Same store, same run (data/extensionSync.ts).
 * With no extension, or no access token in it, a press opens the Sync sheet,
 * which says what to do.
 */
const SyncButtons = ({ onSetUp }: { onSetUp: () => void }) => {
  const state = useExtensionSync(true);
  const [asking, setAsking] = useState<SyncSource | null>(null);
  const [done, setDone] = useState<SyncSource | null>(null);

  // A run that ends well, wherever it was started, ticks its key for a moment
  const runs = useRef(state.runs);
  useEffect(() => {
    const before = runs.current;
    runs.current = state.runs;
    const finished = SYNC_SOURCES.find((source) => isRunning(before[source]) && syncedWell(state.runs[source]));
    if (finished) setDone(finished);
  }, [state.runs]);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), DONE_MS);
    return () => clearTimeout(timer);
  }, [done]);

  const press = async (source: SyncSource) => {
    if (asking) return;
    setAsking(source);
    const answer = await requestExtensionSync(source);
    setAsking(null);
    if (answer === 'setup') onSetUp();
  };

  return <SyncKeys state={state} asking={asking} done={done} onPress={(source) => void press(source)} />;
};

export default SyncButtons;
