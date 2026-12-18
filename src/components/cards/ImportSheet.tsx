import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { BookmarkFileError, getErrorMessage, IMPORT_MAX_CHARS, parseBookmarks, type ImportPlan } from '@memex/core';
import { DECKS_PANE_PATH, LIBRARY_PATH } from '../../constants/modules';
import { planBookmarkImport, runBookmarkImport, type ImportProgress, type ImportResult } from '../../data/importBookmarks';
import Sheet from './Sheet';
import { Switch } from './Controls';

/*
 * Settings → Import bookmarks (docs/import.md): choose a file your browser
 * (or Pinboard, Raindrop, Pocket…) exported, see what it would do, then
 * import. Links already saved are skipped; each folder can become a deck.
 * Nothing leaves the browser except the links themselves, to your account.
 */

const count = new Intl.NumberFormat();
const plural = (n: number, one: string, many = `${one}s`) => `${count.format(n)} ${n === 1 ? one : many}`;

interface Chosen {
  name: string;
  plan: ImportPlan;
  /** Entries that weren't web addresses. */
  skipped: number;
}

const ImportSheet = ({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) => {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [makeDecks, setMakeDecks] = useState(true);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const busy = progress !== null && result === null;

  // A fresh sheet each time it opens
  useEffect(() => {
    if (!open) return;
    setChosen(null);
    setError(null);
    setProgress(null);
    setResult(null);
    setMakeDecks(true);
  }, [open]);

  // Leaving mid-import would cut it short
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setChosen(null);
    setResult(null);
    try {
      if (file.size > IMPORT_MAX_CHARS) throw new BookmarkFileError('That file is too big to import (over 20 MB).');
      const parsed = parseBookmarks(await file.text(), file.name);
      setChosen({ name: file.name, plan: planBookmarkImport(parsed), skipped: parsed.skipped });
    } catch (problem) {
      setError(problem instanceof BookmarkFileError ? problem.message : 'That file couldn’t be read.');
    }
  };

  const run = async () => {
    if (!chosen || busy) return;
    if (!navigator.onLine) {
      setError('You’re offline. An import needs a connection; nothing was saved.');
      return;
    }
    setError(null);
    setProgress({ saved: 0, total: chosen.plan.links.length });
    try {
      setResult(await runBookmarkImport(chosen.plan, { makeDecks, onProgress: setProgress }));
    } catch (problem) {
      setProgress(null);
      setError(`The import stopped: ${getErrorMessage(problem)} What was saved before that is kept, and importing the same file again skips it.`);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (!busy) void read(event.dataTransfer.files[0]);
  };

  const plan = chosen?.plan;
  const nothingToDo = Boolean(plan) && plan!.links.length === 0 && !(makeDecks && plan!.decks.length > 0);
  const leave = (path: string) => {
    onClose();
    onDone();
    navigate(path);
  };

  return (
    <Sheet
      open={open}
      onClose={busy ? () => undefined : onClose}
      hideClose={busy}
      title="Import bookmarks"
      titleSize="h2"
      width={760}
      footer={
        <div className="mc-sheet-foot-actions">
          {result ? (
            <>
              {result.decksMade + result.decksFilled > 0 && (
                <button type="button" className="mc-btn" onClick={() => leave(DECKS_PANE_PATH)}>
                  See the decks
                </button>
              )}
              <button type="button" className="mc-btn is-primary" onClick={() => leave(LIBRARY_PATH)}>
                See them in Cards
              </button>
            </>
          ) : (
            <>
              <button type="button" className="mc-btn" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="mc-btn is-primary" onClick={() => void run()} aria-busy={busy || undefined} disabled={!plan || busy || nothingToDo}>
                {busy ? `Saving ${count.format(progress!.saved)} of ${count.format(progress!.total)}…` : plan && plan.links.length > 0 ? `Import ${plural(plan.links.length, 'link')}` : 'Import'}
              </button>
            </>
          )}
        </div>
      }
    >
      {result ? (
        <div className="mc-import-done" role="status">
          <p className="mc-h3">
            Imported {plural(result.links, 'link')}
            {result.decksMade > 0 ? ` and made ${plural(result.decksMade, 'deck')}` : ''}.
          </p>
          {result.decksFilled > 0 && <p className="mc-body">{plural(result.decksFilled, 'deck')} you already had gained links.</p>}
          <p className="mc-body mc-import-note">Imported links have their title and date but no picture yet. Open one and choose Refresh preview to fetch it.</p>
        </div>
      ) : (
        <>
          <p className="mc-body mc-sheet-lede">
            Bring your bookmarks in from a browser (Bookmarks → Export, an HTML file), Pinboard (JSON), or any CSV with a “url” column. Links you’ve
            already saved are skipped.
          </p>
          <label
            htmlFor={inputId}
            className={`mc-import-drop${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
          >
            <Upload aria-hidden="true" />
            <span className="mc-import-drop-text">
              <b>{chosen ? chosen.name : 'Choose a file…'}</b>
              <span className="mc-lab">{chosen ? 'Choose another' : 'or drop it here · .html, .json or .csv'}</span>
            </span>
            <input
              ref={inputRef}
              id={inputId}
              className="mc-import-input"
              type="file"
              name="bookmarks"
              accept=".html,.htm,.json,.csv,text/html,application/json,text/csv"
              disabled={busy}
              onChange={(event) => {
                void read(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </label>
          <div aria-live="polite">
            {error && (
              <p className="mc-ferr" role="alert">
                {error}
              </p>
            )}
            {plan && (
              <>
                <dl className="mc-import-facts">
                  <div>
                    <dt>New links</dt>
                    <dd>{count.format(plan.links.length)}</dd>
                  </div>
                  <div>
                    <dt>Already saved</dt>
                    <dd>{count.format(plan.alreadySaved)}</dd>
                  </div>
                  <div>
                    <dt>Folders</dt>
                    <dd>{count.format(plan.decks.length)}</dd>
                  </div>
                </dl>
                {(plan.repeated > 0 || chosen!.skipped > 0 || plan.overLimit > 0) && (
                  <p className="mc-lab mc-import-note">
                    {[
                      plan.repeated > 0 && `${plural(plan.repeated, 'repeat')} in the file counted once`,
                      chosen!.skipped > 0 && `${plural(chosen!.skipped, 'entry', 'entries')} left out (not web addresses)`,
                      plan.overLimit > 0 && `${plural(plan.overLimit, 'link')} over the limit of 5,000 left for a second import`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    .
                  </p>
                )}
                {plan.decks.length > 0 && (
                  <div className="mc-setrow mc-import-decks">
                    <span id={`${inputId}-decks`}>
                      Make a deck from each folder
                      <small className="mc-lab">
                        {plural(plan.decks.length, 'deck')}, such as “{plan.decks[0].name}”. A deck of the same name gains the links it’s missing.
                      </small>
                    </span>
                    <Switch checked={makeDecks} onChange={setMakeDecks} label="Make a deck from each folder" disabled={busy} />
                  </div>
                )}
                {nothingToDo && <p className="mc-body mc-import-note">Everything in this file is saved already.</p>}
              </>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
};

export default ImportSheet;
