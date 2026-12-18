import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { getHostname, linksAsMarkdown, linksAsText } from '@memex/core';
import Sheet from '../cards/Sheet';
import { dismissTip, launchNext, launchStore, launchTitle, openAll, tipDismissed, useLaunchState, type Say } from '../../utils/openAll';

/*
 * The launch sheet (docs/open-tabs.md): what Open all shows when the
 * browser blocked some tabs, and where it asks before opening more than 20.
 * The rest wait in order, the next one focused: Enter (or a tap) opens it,
 * each press a fresh click the browser allows. Copy links / Copy as Markdown
 * hand over the whole list. A tip about allowing pop-ups shows once.
 * A native <dialog> (Sheet): labelled, focus trapped and given back, Esc closes.
 */

const TIPS: { browser: string; steps: string }[] = [
  { browser: 'Chrome', steps: 'Click the blocked pop-ups icon at the right of the address bar, choose “Always allow pop-ups and redirects” from this site, then Done.' },
  { browser: 'Safari', steps: 'Safari → Settings for This Website… → Pop-up Windows → Allow. (On an iPhone: Settings → Apps → Safari → turn off Block Pop-ups.)' },
  { browser: 'Firefox', steps: 'Click Options in the yellow bar under the address bar, then “Allow pop-ups for” this site.' },
];

const CopyButtons = ({ links, say }: { links: { url: string; title?: string | null }[]; say: Say }) => {
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      say(`Copied ${what}.`);
    } catch {
      say('Couldn’t copy. Your browser didn’t allow it.');
    }
  };
  return (
    <div className="mc-oa-copy">
      <button type="button" className="mc-btn is-small" onClick={() => void copy(linksAsText(links), `${links.length} link${links.length === 1 ? '' : 's'}`)}>
        Copy links
      </button>
      <button type="button" className="mc-btn is-small is-quiet" onClick={() => void copy(linksAsMarkdown(links), 'as Markdown')}>
        Copy as Markdown
      </button>
    </div>
  );
};

const LaunchSheet = ({ say }: { say: Say }) => {
  const state = useLaunchState();
  const firstRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // The tip shows the first time the sheet does, then never again
  const [showTip, setShowTip] = useState(false);
  const launching = state.phase === 'launch';
  useEffect(() => {
    if (!launching) return;
    if (!tipDismissed()) {
      setShowTip(true);
      dismissTip();
    }
  }, [launching]);
  useEffect(() => {
    if (!launching) setShowTip(false);
  }, [launching]);

  const remaining = state.phase === 'launch' ? state.remaining : [];
  const nextUp = remaining[0];
  // The next one is always the focused one
  useEffect(() => {
    if (launching) firstRef.current?.focus();
  }, [launching, nextUp]);

  const close = () => launchStore.close();

  if (state.phase === 'confirm') {
    const n = state.links.length;
    return (
      <Sheet
        open
        onClose={close}
        title={`Open ${n} tabs?`}
        titleSize="h2"
        width={560}
        initialFocus={confirmRef}
        footer={
          <div className="mc-sheet-foot-actions">
            <button type="button" className="mc-btn is-quiet" onClick={close}>
              Cancel
            </button>
            <button
              ref={confirmRef}
              type="button"
              className="mc-btn is-primary"
              onClick={() => openAll(state.links, { name: state.name, say, onOpened: state.onOpened, confirmed: true })}
            >
              Open {n} tabs
            </button>
          </div>
        }
      >
        <p className="mc-body mc-sheet-lede">
          “{state.name}” has {n} links. That’s a lot of tabs at once.
        </p>
        <CopyButtons links={state.links} say={say} />
      </Sheet>
    );
  }

  if (state.phase !== 'launch') return <Sheet open={false} onClose={close} label="Open all">{null}</Sheet>;

  const total = state.links.length;
  const allDone = remaining.length === 0;
  return (
    <Sheet
      open
      onClose={close}
      title={state.behind && state.opened === 0 ? `Open ${total} tabs` : allDone ? `Opened ${state.opened} of ${total}` : `Opened ${state.opened} of ${total}.`}
      titleSize="h2"
      width={640}
      className="mc-oa-sheet"
      initialFocus={firstRef}
      footer={
        <div className="mc-sheet-foot-actions">
          {!allDone && nextUp && (
            <button type="button" className="mc-btn is-quiet" onClick={() => launchNext(nextUp, { skip: true })}>
              Skip
            </button>
          )}
          <button type="button" className={`mc-btn${allDone ? ' is-primary' : ''}`} onClick={close}>
            Done
          </button>
        </div>
      }
    >
      <p className="mc-body mc-sheet-lede" aria-live="polite">
        {allDone
          ? state.opened === total
            ? 'All the tabs are open.'
            : 'That’s all of them; the ones you skipped aren’t open.'
          : state.behind
            ? state.opened === 0 && state.done.length === 0
              ? 'Your browser blocked the tabs. Press Enter to open each one: they open behind this tab, in order.'
              : 'Press Enter to open the next one behind this tab.'
            : 'Your browser blocked the rest. Tap to open the next one.'}
      </p>
      {!allDone && (
        <ol className="mc-oa-list" aria-label={`Links still to open, ${remaining.length} left`}>
          {remaining.map((link, i) => (
            <li key={`${link.url}-${i}`}>
              <button
                ref={i === 0 ? firstRef : undefined}
                type="button"
                className={`mc-oa-row${i === 0 ? ' is-next' : ''}`}
                onClick={() => {
                  if (!launchNext(link)) say('Your browser blocked that one too. Copy the links instead.');
                }}
              >
                <span className="mc-oa-n" aria-hidden="true">
                  {state.opened + i + 1}
                </span>
                <span className="mc-oa-text">
                  <span className="mc-oa-title">{launchTitle(link)}</span>
                  <span className="mc-oa-host" translate="no">
                    {getHostname(link.url)}
                  </span>
                </span>
                {i === 0 && <span className="mc-kb mc-oa-key" aria-hidden="true">↵</span>}
                <ExternalLink className="mc-oa-icon" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <p className="mc-lab mc-oa-progress" role="status">
        {state.opened} of {total} open
      </p>
      <CopyButtons links={state.links} say={say} />
      {showTip && (
        <section className="mc-oa-tip" aria-label="Tip: allow pop-ups">
          <p className="mc-body">
            <b>Allow pop-ups for Hypergarden once</b> and Open all will open everything in one click.
          </p>
          <ul>
            {TIPS.map((tip) => (
              <li key={tip.browser}>
                <b>{tip.browser}:</b> {tip.steps}
              </li>
            ))}
          </ul>
          <button type="button" className="mc-btn is-small is-quiet" onClick={() => setShowTip(false)}>
            Got it
          </button>
        </section>
      )}
    </Sheet>
  );
};

export default LaunchSheet;
