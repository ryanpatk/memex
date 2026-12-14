import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { hostOf, parseComposer, type Profile } from '@memex/core';
import { captureTitle, detectCaptureKind, type CaptureKind } from './captureKind';
import { useSpaceColors } from '../../hooks/useSpaceColors';
import { saveLink } from '../../data/linkSaves';
import { createJot, createNote, createTask, fileIn } from '../../data/writes';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import { cue } from '../../utils/sound';
import { ToggleGroup } from './Controls';
import LabelStrip from './LabelStrip';
import { SiteIcon } from './SiteIcons';
import { siteBrandOf } from './siteBrand';
import PasteButton from './PasteButton';
import Sheet from './Sheet';
import SpacePill from './SpacePill';

const KIND_OPTIONS = [
  { value: 'jot', label: 'Jot' },
  { value: 'note', label: 'Note' },
  { value: 'task', label: 'Task' },
] as const;

export interface CaptureSheetHandle {
  /** Open on what was typed in the page's field. */
  open: (text: string) => void;
}

interface CaptureSheetProps {
  /** It closed: saved, or put away. */
  onClose: () => void;
  /** It closed because something was saved; runs once focus is back on the page. */
  onSaved?: () => void;
  spaces: Profile[];
  /** No “Put it in” row: filing into a space left the interface (Milestone A); `@Space` still works. */
  hideSpaces?: boolean;
  /** The space chosen on the page (the filled pill), pre-selected here. */
  defaultSpaceId: string | null;
  onFeedback: (message: string, action?: ToastAction) => void;
}

/**
 * “Save something” (d18–d20): the text, a Jot · Note · Task switch (a lone
 * URL is a link), “Put it in” space choices, and “Your card” — a live
 * preview of the card about to be written, whose label takes the chosen
 * space's colour. Enter saves (⌘Enter as a note), Esc closes. Same syntax
 * as the Journal composer: `[] ` makes a task, `@Space` files it.
 *
 * Saving never waits for anything (docs/instant-save.md): on Enter the sheet
 * closes and the card is there, in one frame.
 * Nor does opening: the sheet holds its own open state (opened through its
 * ref), so the page of cards behind it doesn't render again.
 */
const CaptureSheet = forwardRef<CaptureSheetHandle, CaptureSheetProps>(({ onClose, onSaved, spaces, hideSpaces = false, defaultSpaceId, onFeedback }, ref) => {
  /** What it opened with; null while closed. */
  const [initialText, setInitialText] = useState<string | null>(null);
  const open = initialText !== null;
  useImperativeHandle(ref, () => ({ open: setInitialText }), []);
  const [text, setText] = useState('');
  const [kindOverride, setKindOverride] = useState<CaptureKind | null>(null);
  const [spaceId, setSpaceId] = useState<string | null>(defaultSpaceId);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const colors = useSpaceColors();


  // Each opening starts from the page's text and space. Set while rendering,
  // so the sheet's first frame already shows them; the spaces list changing
  // behind an open sheet doesn't start it over
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (initialText !== null) {
      setText(initialText);
      setKindOverride(null);
      // An @mention in the text picks the space; otherwise the page's choice
      setSpaceId(parseComposer(initialText, spaces).spaces[0]?.id ?? defaultSpaceId);
    }
  }
  const saved = useRef(false);
  useLayoutEffect(() => {
    saved.current = false;
    const el = inputRef.current;
    if (open && el) el.setSelectionRange(el.value.length, el.value.length);
  }, [open]);

  const close = () => {
    setInitialText(null);
    onClose();
  };
  // After the sheet has closed and the browser has put focus back
  const justSaved = useRef(false);
  useEffect(() => {
    if (open || !justSaved.current) return;
    justSaved.current = false;
    onSaved?.();
  }, [onSaved, open]);

  const detected = useMemo(() => detectCaptureKind(text, spaces), [spaces, text]);
  const kind: CaptureKind = detected === 'link' ? 'link' : (kindOverride ?? detected);
  const parsed = useMemo(() => parseComposer(text, spaces, kind === 'note'), [kind, spaces, text]);
  const title = captureTitle(parsed, kind);
  const space = spaces.find((s) => s.id === spaceId) ?? null;
  const label = { name: space?.name ?? null, color: space ? (colors.get(space.id) ?? null) : null, extra: 0 };
  const canSave = parsed.kind !== 'empty';

  const save = (asNote = false) => {
    const finalKind: CaptureKind = asNote && kind !== 'link' ? 'note' : kind;
    const result = parseComposer(text, spaces, finalKind === 'note');
    // A second Enter in the same breath isn't a second save
    if (result.kind === 'empty' || saved.current) return;
    saved.current = true;
    const where = space?.id ?? null;
    if (finalKind === 'link' && result.kind === 'link') saveLink(result.url, space ? [space] : []);
    else if (finalKind === 'note') {
      const note = createNote({
        title: result.kind === 'note' ? result.title : captureTitle(result, 'note'),
        body: result.kind === 'note' ? result.body : '',
      });
      if (where) fileIn(where, 'note', [note.id]);
    } else if (finalKind === 'task') {
      const task = createTask({ title: result.kind === 'task' ? result.title : captureTitle(result, 'task') });
      if (where) fileIn(where, 'task', [task.id]);
    } else {
      createJot({ body: result.kind === 'jot' ? result.body : captureTitle(result, 'jot'), profile_id: where });
    }
    justSaved.current = true;
    close();
    onFeedback(space ? `Saved to ${space.name}.` : 'Saved.');
    cue('confirm');
  };

  const pictureLike = kind === 'link';

  return (
    <Sheet
      open={open}
      onClose={close}
      className="mc-sheet-quick"
      title="Save something"
      width={1040}
      initialFocus={inputRef}
      footer={
        <>
          <span className="mc-keyhint">
            <kbd className="mc-kb">↵</kbd> save · <kbd className="mc-kb">⌘↵</kbd> note · <kbd className="mc-kb">Esc</kbd> close
          </span>
          <button
            type="button"
            className="mc-btn is-primary"
            onClick={() => save()}
            disabled={!canSave}
          >
            Save
          </button>
        </>
      }
    >
      <div className="mc-capture">
        <div className="mc-capture-main">
          <label className="mc-sr-only" htmlFor="mc-capture-text">
            What to save
          </label>
          <div className="mc-capture-field">
          <textarea
            id="mc-capture-text"
            enterKeyHint="done"
            ref={inputRef}
            className="mc-inp mc-capture-text"
            value={text}
            rows={kind === 'note' ? 5 : 2}
            placeholder="Write a thought, paste a link, [] for a task…"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                if (event.repeat) return; // still holding the Enter that opened the sheet
                save(event.metaKey || event.ctrlKey);
              }
            }}
          />
          {!text && (
            <PasteButton
              onPaste={(pasted) => {
                setText(pasted);
                inputRef.current?.focus();
              }}
              onEmpty={() => inputRef.current?.focus()}
            />
          )}
          </div>
          {kind === 'link' ? (
            <p className="mc-lab mc-capture-kind">A link — saved with its picture and title.</p>
          ) : (
            <div className="mc-capture-kind">
              <ToggleGroup
                label="Save as"
                value={kind as 'jot' | 'note' | 'task'}
                options={KIND_OPTIONS}
                onChange={(value) => setKindOverride(value)}
              />
            </div>
          )}
          {!hideSpaces && (
            <>
          <p className="mc-flab" id="mc-capture-where">
            Put it in
          </p>
          <div className="mc-capture-spaces" role="radiogroup" aria-labelledby="mc-capture-where">
            {spaces.map((s) => (
              <SpacePill
                key={s.id}
                name={s.name}
                color={colors.get(s.id)}
                size="small"
                selected={s.id === spaceId}
                ariaPressed={s.id === spaceId}
                onClick={() => setSpaceId((current) => (current === s.id ? null : s.id))}
              />
            ))}
            {spaces.length === 0 && <p className="mc-lab">No spaces yet: it will be saved unfiled.</p>}
          </div>
            </>
          )}
        </div>
        <div className="mc-capture-preview" aria-live="polite">
          <p className="mc-flab">Your card</p>
          <div
            className={`mc-card is-${pictureLike ? 'picture' : kind}${!label.name && (kind === 'note' || kind === 'jot') ? ' is-unfiled-card' : ''}`}
            style={label.color ? ({ '--c': label.color } as CSSProperties) : undefined}
            aria-label={`Preview: ${title || 'empty card'}`}
          >
            {pictureLike && <span className="mc-card-pic mc-capture-pic is-loaded" aria-hidden="true" />}
            {kind === 'task' ? (
              <div className="mc-card-task">
                <span className="mc-chk is-large" aria-hidden="true" />
                <div>
                  <p className="mc-card-title">{title || 'Your task'}</p>
                </div>
              </div>
            ) : (
              <div className="mc-card-body">
                <p className="mc-card-title">{title || 'Your card'}</p>
              </div>
            )}
            <LabelStrip
              label={label}
              metaIcon={(() => {
                if (kind !== 'link' || parsed.kind !== 'link') return undefined;
                const brand = siteBrandOf({ url: parsed.url });
                return brand ? <SiteIcon brand={brand} /> : undefined;
              })()}
              meta={
                kind === 'link' && parsed.kind === 'link'
                  ? siteBrandOf({ url: parsed.url })
                    ? undefined
                    : hostOf(parsed.url)
                  : kind === 'jot'
                    ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date())
                    : kind
              }
            />
          </div>
        </div>
      </div>
    </Sheet>
  );
});

CaptureSheet.displayName = 'CaptureSheet';

export default CaptureSheet;
