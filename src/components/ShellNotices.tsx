import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { useChangeStatus } from '../hooks/useRows';
import { useOnline } from '../hooks/useOnline';
import { useNewerDeploy } from '../hooks/useNewerDeploy';
import { changes } from '../data/changes';
import { notices } from '../utils/notices';
import { FeedbackToast } from './ui';

/**
 * Changes that haven't reached the server: waiting (Hypergarden tries again by
 * itself; nothing is lost) or refused, which need you. Says nothing while
 * saving goes as usual, or while the offline line already says it.
 */
const SyncLine = ({ online }: { online: boolean }) => {
  const { pending, stalled, failed } = useChangeStatus();
  const [sure, setSure] = useState(false);
  const waiting = pending - failed;
  const some = (n: number) => `${n} change${n === 1 ? '' : 's'}`;

  useEffect(() => {
    if (!failed) setSure(false);
  }, [failed]);

  let line = null;
  if (failed) {
    line = sure ? (
      <>
        <span>Throw {failed === 1 ? 'it' : 'them'} away?</span>
        <button type="button" className="mc-btn is-small" onClick={() => setSure(false)}>
          Keep
        </button>
        <button type="button" className="mc-btn is-small is-danger" onClick={() => changes.discardFailed()}>
          Throw away
        </button>
      </>
    ) : (
      <>
        <span>{some(failed)} didn’t save.</span>
        <button type="button" className="mc-btn is-small is-quiet" onClick={() => setSure(true)}>
          Discard…
        </button>
        <button type="button" className="mc-btn is-small is-primary" onClick={() => void changes.retry({ failed: true })}>
          Retry
        </button>
      </>
    );
  } else if (online && stalled && waiting > 0) {
    line = (
      <>
        <span>{some(waiting)} not synced yet.</span>
        <button type="button" className="mc-btn is-small is-primary" onClick={() => void changes.retry()}>
          Retry
        </button>
      </>
    );
  }
  return (
    <div role="status" aria-live="polite">
      {line && <div className="mc-update mc-sync">{line}</div>}
    </div>
  );
};

/**
 * What the signed-in shell says on every page: “Hypergarden has been updated ·
 * Reload” when a newer build is live than the one this tab runs
 * (hooks/useNewerDeploy), a toast for a change the server refused
 * (data/changes.ts → `notices`), a small, non-blocking line while the browser
 * is offline, and how many changes haven't reached the server (SyncLine).
 * Lives in MemexShell, so it outlasts page changes.
 */
const ShellNotices = () => {
  const online = useOnline();
  const newerDeploy = useNewerDeploy();
  const { toast, flash, handleAnimationEnd } = useFeedbackToast();

  useEffect(() => notices.subscribe((message) => flash(message)), [flash]);

  return (
    <>
      {/* The live region stays mounted so the line is announced when it appears */}
      <div className="memex-offline-region" role="status" aria-live="polite">
        {!online && (
          <p className="memex-offline-notice">
            <WifiOff aria-hidden="true" />
            Offline. What you do is kept here, and syncs when you’re back.
          </p>
        )}
      </div>
      <div className="mc-shell-notes">
        <SyncLine online={online} />
        {newerDeploy && (
          <div className="mc-update" role="status">
            <span>Hypergarden has been updated.</span>
            <button type="button" className="mc-btn is-small is-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )}
      </div>
      {toast !== null && (
        <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />
      )}
    </>
  );
};

export default ShellNotices;
