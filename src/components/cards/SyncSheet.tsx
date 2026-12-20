import { useState } from 'react';
import { Bookmark, Pin, ThumbsUp, type LucideIcon } from 'lucide-react';
import type { SyncSource } from '@memex/core';
import { cancelExtensionSync, startExtensionSync } from '../../data/extensionSync';
import { useExtensionSync } from '../../hooks/useExtensionSync';
import { usePhone } from '../../hooks/usePhone';
import { countsLine, isRunning, phaseLine, resumeAriaLabel, resumeLabel, rowStatus, stoppedLine, type SyncState } from '../../utils/extensionSync';
import Sheet from './Sheet';
import { Switch } from './Controls';

/*
 * Settings → Sync (docs/extension-sync.md): bring in what you saved on X,
 * Pinterest and YouTube through the HyperGarden browser extension, which
 * reads each list in a background tab in this browser. The sheet finds the
 * extension (hypergarden-sync-v1), starts and cancels a sync, and shows its
 * progress; Everything refreshes as items arrive (data/extensionSync.ts).
 */

interface Platform {
  source: SyncSource;
  title: string;
  action: string;
  icon: LucideIcon;
  /** How faithful the dates are; said plainly, never more than the platform gives. */
  fidelity: string;
}

const PLATFORMS: readonly Platform[] = [
  {
    source: 'x',
    title: 'X bookmarks',
    action: 'Sync X bookmarks',
    icon: Bookmark,
    fidelity: 'X doesn’t say when you bookmarked a post, so bookmarks keep their exact order and are dated when each post was written.',
  },
  { source: 'pinterest', title: 'Pinterest pins', action: 'Sync Pinterest pins', icon: Pin, fidelity: 'Keeps the date you saved each pin, and the board it’s on.' },
  {
    source: 'youtube',
    title: 'YouTube likes',
    action: 'Sync YouTube likes',
    icon: ThumbsUp,
    fidelity: 'YouTube doesn’t say when you liked a video, so likes keep their exact order and are dated when they sync.',
  },
];

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function presenceNote(state: SyncState, phone: boolean): string {
  if (phone) return 'Install and sign into the HyperGarden desktop browser extension to sync. Syncing runs on a computer; what it brings in shows here too.';
  switch (state.presence) {
    case 'detecting':
      return 'Looking for the HyperGarden extension…';
    case 'absent':
      return 'Install and sign into the HyperGarden desktop browser extension to sync.';
    case 'unconfigured':
      return 'The extension is installed but has no access token. Make one in Access tokens, paste it in the extension’s settings (right-click its icon → Options), then come back here.';
    case 'ready':
      return `Extension ${state.version ?? ''} connected. Stay signed in to each site in this browser.`;
  }
}

function statusLine(state: SyncState, source: SyncSource): string {
  const run = state.runs[source];
  if (run && isRunning(run)) return `${phaseLine(run)} ${countsLine(run)}`;
  const stopped = run ? stoppedLine(run) : null;
  if (stopped) return stopped;
  const last = state.last[source];
  if (!last) return 'Not synced yet.';
  const at = Date.parse(last.at);
  return `Last synced ${Number.isFinite(at) ? when.format(at) : ''} · Added ${last.inserted.toLocaleString()} · Already saved ${last.skipped.toLocaleString()}`;
}

const SyncSheet = ({ open, onClose, onShowTokens }: { open: boolean; onClose: () => void; onShowTokens: () => void }) => {
  const phone = usePhone();
  const state = useExtensionSync(open && !phone);
  const [full, setFull] = useState(false);
  const shown: SyncState = phone ? { ...state, presence: 'absent' } : state;

  return (
    <Sheet
      titleSize="h2"
      open={open}
      onClose={onClose}
      title="Sync"
      width={760}
      footer={
        <div className="mc-sheet-foot-actions">
          <button type="button" className="mc-btn is-primary" onClick={onClose}>
            Done
          </button>
        </div>
      }
    >
      <p className="mc-body mc-sheet-lede">
        Bring in what you saved on X, Pinterest and YouTube. The extension reads each list in a background tab, newest first, and stops once it
        reaches what’s already here.
      </p>
      <p className="mc-sync-note" data-presence={shown.presence} role="status" aria-live="polite">
        {presenceNote(shown, phone)}
        {shown.presence === 'unconfigured' && (
          <>
            {' '}
            <button type="button" className="mc-btn is-small" onClick={onShowTokens}>
              Access tokens
            </button>
          </>
        )}
      </p>

      <ul className="mc-sync-list">
        {PLATFORMS.map(({ source, title, action, icon: Icon, fidelity }) => {
          const status = rowStatus(shown, source);
          const syncing = status === 'syncing';
          const resumable = status === 'ready' ? shown.resumable[source] : undefined;
          return (
            <li key={source} className="mc-sync-row" data-status={status}>
              <Icon className="mc-sync-icon" aria-hidden="true" />
              <div className="mc-sync-text">
                <h3 className="mc-sync-title">{title}</h3>
                <p className="mc-sync-fidelity">{fidelity}</p>
                <p className="mc-sync-status" aria-live="polite">
                  {statusLine(shown, source)}
                </p>
              </div>
              <div className="mc-sync-actions">
                {syncing ? (
                  <button type="button" className="mc-btn is-small" onClick={() => cancelExtensionSync(source)}>
                    Cancel
                  </button>
                ) : (
                  <button
                    type="button"
                    className="mc-btn is-small is-primary"
                    disabled={status !== 'ready'}
                    aria-label={full ? `${action}, full backfill` : action}
                    onClick={() => startExtensionSync(source, full ? 'full' : 'incremental')}
                  >
                    Sync
                  </button>
                )}
                {resumable && (
                  <button
                    type="button"
                    className="mc-btn is-small"
                    aria-label={resumeAriaLabel(title, resumable)}
                    onClick={() => startExtensionSync(source, 'resume')}
                  >
                    {resumeLabel(resumable)}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mc-sync-full">
        <div>
          <span id="mc-sync-full-label" className="mc-sync-title">
            Full backfill
          </span>
          <p className="mc-sync-fidelity">
            Walk each whole list instead of stopping at what’s already saved. Slower; nothing is saved twice. If one stops early, Resume carries on where it
            left off.
          </p>
        </div>
        <Switch checked={full} onChange={setFull} label="Full backfill" disabled={shown.presence !== 'ready'} />
      </div>
    </Sheet>
  );
};

export default SyncSheet;
