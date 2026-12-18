import { useEffect, useRef, useState } from 'react';
import { DECK_SHARE_EXPIRIES, DECK_SHARE_LIMITS, DEFAULT_DECK_SHARE_EXPIRY, deckSharePath, deckShareState, relativeTime, type Deck, type DeckShare } from '@memex/core';
import { useDeckShares } from '../../hooks/useDecks';
import Sheet from '../cards/Sheet';
import { ToggleGroup } from '../cards/Controls';
import { ConfirmSheet, CopyRow, TokenRow } from '../cards/TokenParts';

/*
 * Share link… (docs/decks.md → Share links): a private, read-only link to
 * this deck for a browser you're not signed in to. memex-api makes it and
 * shows it once; the list below (label, made, expires, last viewed) revokes
 * through the database, so it works even when memex-api is down. Nothing is
 * deleted: a revoked link stays listed, dimmed.
 */

type Expiry = '7' | '30' | '90' | 'never';
const EXPIRY_LABEL: Record<Expiry, string> = { '7': '7 days', '30': '30 days', '90': '90 days', never: 'Never' };
const toExpiry = (days: number | null): Expiry => (days === null ? 'never' : (String(days) as Expiry));

const shareMeta = (share: DeckShare) => {
  const state = deckShareState(share);
  const made = `made ${relativeTime(share.created_at)}`;
  const ends = state === 'revoked' ? 'revoked' : state === 'expired' ? 'expired' : share.expires_at ? `expires ${relativeTime(share.expires_at)}` : 'never expires';
  const seen = share.last_viewed_at ? `last viewed ${relativeTime(share.last_viewed_at)}` : 'not viewed yet';
  return `${made} · ${ends} · ${seen}`;
};

const ShareDeckSheet = ({ deck, open, onClose }: { deck: Deck; open: boolean; onClose: () => void }) => {
  const { shares, live, isLoading, loadError, create, revoke } = useDeckShares(deck.id, open);
  const [label, setLabel] = useState('');
  const [expiry, setExpiry] = useState<Expiry>(toExpiry(DEFAULT_DECK_SHARE_EXPIRY));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<DeckShare | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const labelRef = useRef<HTMLInputElement>(null);

  // The link is shown once: closing the sheet forgets it
  useEffect(() => {
    if (open) return;
    setFresh(null);
    setError(null);
    setNotice(null);
    setLabel('');
  }, [open]);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const token = await create({ label: label.replace(/\s+/g, ' ').trim().slice(0, DECK_SHARE_LIMITS.labelMax) || null, expiresInDays: expiry === 'never' ? null : Number(expiry) });
      setFresh(`${window.location.origin}${deckSharePath(token)}`);
      setLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'HyperGarden couldn’t make the share link.');
    } finally {
      setBusy(false);
    }
  };

  const doRevoke = async () => {
    if (!confirm) return;
    try {
      await revoke(confirm.id);
      setNotice(`Revoked ${confirm.label ? `“${confirm.label}”` : 'that link'}. It shows nothing now.`);
    } catch {
      setNotice('Couldn’t revoke. Try again.');
    } finally {
      setConfirm(null);
    }
  };

  const full = live.length >= DECK_SHARE_LIMITS.perDeck;

  return (
    <>
      <Sheet open={open && !confirm} onClose={onClose} title="Share link" titleSize="h2" width={720} initialFocus={labelRef}>
        <p className="mc-body mc-sheet-lede">
          A private, read-only link to “{deck.name}” for a browser you’re not signed in to. Anyone with the link can see this deck’s titles, links and icons, and nothing else. The link is shown once, when you make it.
        </p>
        {fresh ? (
          <div className="mc-share-fresh">
            <p className="mc-body">
              <b>Copy it now.</b> It can’t be shown again; if you lose it, make another and revoke this one.
            </p>
            <CopyRow value={fresh} label="Share link" />
          </div>
        ) : (
          <form
            className="mc-share-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && !full) void make();
            }}
          >
            <label className="mc-flab" htmlFor="mc-share-label">
              Label <span className="mc-lab">(optional)</span>
            </label>
            <input
              ref={labelRef}
              id="mc-share-label"
              name="share-label"
              className="mc-inp"
              autoComplete="off"
              spellCheck={false}
              maxLength={DECK_SHARE_LIMITS.labelMax}
              placeholder="Work laptop…"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
            <p className="mc-flab">Expires</p>
            <ToggleGroup<Expiry>
              label="Expires"
              value={expiry}
              options={DECK_SHARE_EXPIRIES.map((days) => ({ value: toExpiry(days), label: EXPIRY_LABEL[toExpiry(days)] }))}
              onChange={setExpiry}
            />
            {error && (
              <p className="mc-ferr" role="alert">
                {error}
              </p>
            )}
            {full && <p className="mc-lab">This deck has {DECK_SHARE_LIMITS.perDeck} live links already. Revoke one to make another.</p>}
            <button type="submit" className="mc-btn is-primary mc-share-make" aria-busy={busy || undefined} disabled={busy || full}>
              Make share link
            </button>
          </form>
        )}
        <div aria-live="polite" className="mc-token-live">
          {notice && <p className="mc-lab">{notice}</p>}
        </div>
        {loadError ? (
          <p className="mc-ferr">{loadError}</p>
        ) : isLoading && shares.length === 0 ? (
          <ul className="mc-token-list" aria-busy="true">
            <li className="mc-token-row is-loading">
              <span className="mc-sk" style={{ width: 220, height: 24 }} />
            </li>
          </ul>
        ) : shares.length === 0 ? (
          <p className="mc-body mc-token-empty">No share links for this deck.</p>
        ) : (
          <ul className="mc-token-list" aria-label="This deck’s share links">
            {shares.map((share) => (
              <TokenRow
                key={share.id}
                name={share.label || 'Share link'}
                meta={shareMeta(share)}
                inactive={deckShareState(share) !== 'live'}
                onRevoke={deckShareState(share) === 'live' ? () => setConfirm(share) : undefined}
              />
            ))}
          </ul>
        )}
      </Sheet>
      <ConfirmSheet
        open={open && confirm !== null}
        title="Revoke this link?"
        body={`Anyone who opens ${confirm?.label ? `“${confirm.label}”` : 'it'} will see “This link isn’t available.” from now on. It can’t be turned back on.`}
        confirmLabel="Revoke"
        onConfirm={() => void doRevoke()}
        onClose={() => setConfirm(null)}
      />
    </>
  );
};

export default ShareDeckSheet;
