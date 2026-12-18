import { useEffect, useState } from 'react';
import { MEMEX_API_URL } from '../../data/memexApi';
import { useApiTokens } from '../../hooks/useApiTokens';
import Sheet from './Sheet';
import { CopyRow } from './TokenParts';

/*
 * Settings → iOS Shortcut: the iPhone's share sheet for memex
 * (docs/ios-shortcut.md). A web app can't add itself to the share sheet, so
 * a Shortcut does it: it sends what you shared to memex-api's /api/share
 * with an access token. Here you make that token (shown once), get the
 * signed Shortcut (public/shortcuts/, built by scripts/ios-shortcut.mjs; it
 * asks for the token as you add it), and, failing that, build it by hand.
 * The token is an ordinary access token: Access tokens lists and revokes it.
 */

/** The signed Shortcut (scripts/ios-shortcut.mjs); the file's name becomes the Shortcut's. */
export const SHORTCUT_FILE = '/shortcuts/Save%20to%20memex.shortcut';
const SHORTCUT_NAME = 'Save to memex.shortcut';

/**
 * In the installed web app a link to the file would replace the app with a
 * file viewer that has no way back (the browser sheet it opens other sites
 * in can't download, and the share sheet only offers Files), so there the
 * file opens in Safari itself (`x-safari-https:`, iOS 17+), as it would from
 * Safari. In Safari and on a computer the link downloads it.
 */
const installed = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const SHORTCUT_TOKEN_NAME = 'iOS Shortcut';

const IosShortcutSheet = ({ open, onClose, onShowTokens }: { open: boolean; onClose: () => void; onShowTokens: () => void }) => {
  const { createToken, isCreating } = useApiTokens(open);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The token is shown once: closing the sheet forgets it
  useEffect(() => {
    if (open) return;
    setToken(null);
    setError(null);
  }, [open]);

  const make = async () => {
    setError(null);
    try {
      setToken(await createToken(SHORTCUT_TOKEN_NAME));
    } catch {
      setError('Couldn’t make the token. Check your connection and try again.');
    }
  };

  return (
    <Sheet
      titleSize="h2"
      open={open}
      onClose={onClose}
      title="iOS Shortcut"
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
        Save links and text from any app’s Share button on your iPhone with the “Save to Hypergarden” Shortcut. Links you’ve already
        saved say so.
      </p>
      <ol className="mc-steps">
        <li>
          <h3 className="mc-step-title">Make its token</h3>
          {token ? (
            <>
              <p className="mc-body">Copy it now. It won’t be shown again; the Shortcut asks for it in step 2.</p>
              <CopyRow value={token} label="Token for the iOS Shortcut" />
            </>
          ) : (
            <>
              <button type="button" className="mc-btn" onClick={() => void make()} aria-busy={isCreating || undefined} disabled={isCreating}>
                Make the token
              </button>
              {error && (
                <p className="mc-ferr" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </li>
        <li>
          <h3 className="mc-step-title">Add the Shortcut</h3>
          <p className="mc-body">
            On your iPhone, tap the button: Safari asks to download it. Tap <b>Download</b>, then the <b>↓</b> in the address bar and{' '}
            <b>Save to Hypergarden</b>. Tap <b>Set Up Shortcut</b>, paste the token and tap <b>Add Shortcut</b>.
          </p>
          <a
            className="mc-btn is-primary"
            href={SHORTCUT_FILE}
            download={SHORTCUT_NAME}
            onClick={(event) => {
              if (!installed() || window.location.protocol !== 'https:') return;
              event.preventDefault();
              window.location.href = `x-safari-${new URL(SHORTCUT_FILE, window.location.href).href}`;
            }}
          >
            Get “Save to Hypergarden”
          </a>
        </li>
        <li>
          <h3 className="mc-step-title">Share to Hypergarden</h3>
          <p className="mc-body">
            In Safari or any app, tap Share, then <b>Save to Hypergarden</b> (under <b>View More</b> or <b>More</b> the first time; <b>Edit Actions…</b>{' '}
            moves it up). The first time for links and for text, iOS asks to let it reach Hypergarden: tap <b>Always Allow</b>, and{' '}
            <b>Allow</b> its notifications. A link is saved as a card, text as a jot in the Timeline.
          </p>
        </li>
      </ol>
      <details className="mc-shortcut-diy">
        <summary>Or build it yourself in Shortcuts</summary>
        <ol>
          <li>
            Shortcuts → <b>+</b>. Name it <b>Save to Hypergarden</b>. Tap <b>ⓘ</b> and turn on <b>Show in Share Sheet</b>; in the first
            block choose <b>URLs</b>, <b>Safari web pages</b> and <b>Text</b>, and “If there’s no input” <b>Get Clipboard</b>.
          </li>
          <li>
            Add <b>Text</b> and paste your token into it.
          </li>
          <li>
            Add <b>Get Contents of URL</b> with the URL <code translate="no">{`${MEMEX_API_URL}/api/share`}</code>. Tap <b>Show More</b>:
            Method <b>POST</b>; under Headers, <b>Add new header</b>: key <code translate="no">Authorization</code>, value{' '}
            <code translate="no">Bearer </code> (with the space) followed by the <b>Text</b> variable; Request Body <b>JSON</b>,{' '}
            <b>Add new field</b> → <b>Text</b>: key <code translate="no">text</code>, value <b>Shortcut Input</b>.
          </li>
          <li>
            Add <b>Get Dictionary Value</b>: Get <b>Value</b> for <code translate="no">message</code> in <b>Contents of URL</b>.
          </li>
          <li>
            Add <b>Show Notification</b> with <b>Dictionary Value</b>.
          </li>
        </ol>
      </details>
      <p className="mc-lab mc-token-foot">
        Revoke its token in{' '}
        <button type="button" className="mc-linkbtn" onClick={onShowTokens}>
          Access tokens
        </button>
      </p>
    </Sheet>
  );
};

export default IosShortcutSheet;
