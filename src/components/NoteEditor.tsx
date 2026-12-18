import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MarkdownText } from './ui';
import type { MarkdownEditorHandle } from './ui/MarkdownEditor';
import { type NoteWithTags, type UpdateNoteData, itemKey, relativeTime } from '@memex/core';
import { ArrowLeft, Copy, MoreHorizontal, Trash2, X } from 'lucide-react';
import { changes } from '../data/changes';
import { useChangeState } from '../hooks/useRows';
import { useDeckLabels } from '../hooks/useDeckLabels';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { FeedbackToast } from './ui';
import Menu from './cards/Menu';

const AUTOSAVE_DELAY_MS = 800;

// CodeMirror loads with the first opened note, not with the stream
const MarkdownEditor = lazy(() => import('./ui/MarkdownEditor'));

interface NoteEditorProps {
  note: NoteWithTags;
  /** Where Back returns to ("Home", a space name). */
  backLabel?: string;
  onBack: () => void;
  /** Keeps the edit (on this device at once, the server behind it). */
  onSave: (id: string, updates: UpdateNoteData) => void;
  onDelete: (id: string) => void;
}

const countWords = (text: string) => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};

const NoteEditor = ({ note, backLabel = 'notes', onBack, onSave, onDelete }: NoteEditorProps) => {
  const { labelFor } = useDeckLabels();
  const cardsToast = useFeedbackToast();
  const [title, setTitle] = useState(note.title ?? '');
  const [body, setBody] = useState(note.body);
  /** Typed, and about to be kept. */
  const [typing, setTyping] = useState(false);
  const change = useChangeState('notes', note.id);

  const lastSavedRef = useRef({ title: note.title ?? '', body: note.body });
  const draftRef = useRef({ title: note.title ?? '', body: note.body });
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteIdRef = useRef(note.id);
  const bodyRef = useRef<MarkdownEditorHandle>(null);

  // Re-seed when switching to a different note (saving the old one's pending edits first)
  useEffect(() => {
    if (noteIdRef.current === note.id) return;
    flushRef.current();
    noteIdRef.current = note.id;
    setTitle(note.title ?? '');
    setBody(note.body);
    lastSavedRef.current = { title: note.title ?? '', body: note.body };
    draftRef.current = { title: note.title ?? '', body: note.body };
  }, [note]);

  const persist = useCallback(() => {
    const noteId = noteIdRef.current;
    const draft = draftRef.current;
    const lastSaved = lastSavedRef.current;

    const updates: UpdateNoteData = {};
    if (draft.title !== lastSaved.title) {
      updates.title = draft.title.trim() === '' ? null : draft.title;
    }
    if (draft.body !== lastSaved.body) {
      updates.body = draft.body;
    }
    setTyping(false);
    if (Object.keys(updates).length === 0) return;
    lastSavedRef.current = { ...draft };
    onSave(noteId, updates);
  }, [onSave]);

  const scheduleSave = useCallback(() => {
    setTyping(true);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      persist();
    }, AUTOSAVE_DELAY_MS);
  }, [persist]);

  const flush = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    persist();
  }, [persist]);

  // Flush pending edits on unmount only — via a ref, so callback identity
  // changes across renders never trigger the cleanup mid-session
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  useEffect(() => {
    // Closing or leaving the tab keeps what's typed, too
    const keep = () => flushRef.current();
    const onHide = () => {
      if (document.visibilityState === 'hidden') keep();
    };
    window.addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', keep);
      document.removeEventListener('visibilitychange', onHide);
      keep();
    };
  }, []);

  // A note opens at its top, not as far down as the cards were scrolled
  // (they come back to where they were: MasonryLayout's scroll memory)
  useLayoutEffect(() => {
    document.querySelector('.mc-shell-main')?.scrollTo(0, 0);
  }, [note.id]);

  // Safari before 26 and Firefox don't size a field to its words (field-sizing)
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = titleRef.current;
    if (!field || CSS.supports('field-sizing', 'content')) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [title]);

  const handleTitleChange = (next: string) => {
    setTitle(next);
    draftRef.current = { ...draftRef.current, title: next };
    scheduleSave();
  };

  const handleBodyChange = (next: string) => {
    setBody(next);
    draftRef.current = { ...draftRef.current, body: next };
    scheduleSave();
  };

  const handleBack = () => {
    flush();
    onBack();
  };

  // Deletion is undoable from the toast, so no confirm dialog here
  const handleDelete = () => {
    // Neutralize any pending auto-save so it can't fire against the deleted note
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    lastSavedRef.current = { ...draftRef.current };
    setTyping(false);
    onDelete(noteIdRef.current);
  };

  const words = countWords(body);
  const readingMinutes = Math.max(1, Math.round(words / 220));

  const copyMarkdown = async () => {
    const markdown = title.trim() ? `# ${title.trim()}\n\n${body}` : body;
    try {
      await navigator.clipboard.writeText(markdown);
      cardsToast.flash('Copied note as Markdown.');
    } catch {
      cardsToast.flash('Couldn’t copy. Your browser didn’t allow it.');
    }
  };

  const statusText =
    change === 'failed' ? (
      <>
        Couldn’t save
        <span aria-hidden="true">·</span>
        <button type="button" className="mc-note-retry" onClick={() => void changes.retry({ table: 'notes', key: note.id })}>
          Retry
        </button>
      </>
    ) : typing ? (
      'Saving…'
    ) : change === 'retrying' ? (
      'Kept on this device'
    ) : (
      'Saved'
    );

  const titleInput = (className: string) => (
    <textarea
      ref={titleRef}
      rows={1}
      className={className}
      value={title}
      // One line of words, however many lines it wraps to: a pasted line break is a space
      onChange={(event) => handleTitleChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event) => {
        // Enter / ↓ move from the title into the body (↓ walks a wrapped title first)
        if (event.nativeEvent.isComposing) return;
        const field = event.currentTarget;
        const oneLine = field.scrollHeight < parseFloat(getComputedStyle(field).lineHeight) * 1.5;
        const atEnd = field.selectionEnd === field.value.length;
        if (event.key === 'Enter' || (event.key === 'ArrowDown' && (oneLine || atEnd))) {
          event.preventDefault();
          bodyRef.current?.focus('start');
        }
      }}
      placeholder="Untitled note"
      aria-label="Note title"
      autoComplete="off"
      spellCheck={false}
    />
  );

  const editorBody = (
    <div className="memex-note-editor-body">
      <Suspense fallback={<MarkdownText>{body}</MarkdownText>}>
        <MarkdownEditor
          key={note.id}
          ref={bodyRef}
          value={body}
          onChange={handleBodyChange}
          placeholder="Write in markdown…"
          ariaLabel="Note body (markdown)"
          autoFocus={!note.body.trim()}
        />
      </Suspense>
    </div>
  );

  // Hypergarden e-ink note canvas: hairline utility header + low-glare reading column
  const label = labelFor(itemKey('note', note.id));
  return (
    <article className="mc-note hg-eink-enter" aria-label={title.trim() || 'Untitled note'}>
      <header
        className={`mc-note-band${label.name ? '' : ' is-unfiled'}`}
        style={label.color ? ({ '--c': label.color } as React.CSSProperties) : undefined}
      >
        <button type="button" className="hg-note-back" onClick={handleBack} aria-label={`Back to ${backLabel}`}>
          <ArrowLeft aria-hidden="true" />
          <span>{backLabel}</span>
        </button>
        <span className="hg-note-divider" aria-hidden="true" />
        <span className="hg-note-kicker" translate={label.name ? 'no' : undefined}>
          <span className="hg-note-dot" aria-hidden="true" />
          <span className="mc-note-space">
            {label.name ?? 'Note'}
            {label.extra > 0 && ` +${label.extra}`}
          </span>
        </span>
        <span
          className={`mc-note-status${change === 'failed' ? ' is-error' : typing ? ' is-syncing' : ''}`}
          role="status"
          aria-live="polite"
        >
          {statusText}
        </span>
        <Menu
          label="Note actions"
          entries={[
            { id: 'copy-md', label: 'Copy as Markdown', icon: <Copy />, onSelect: () => void copyMarkdown() },
            { kind: 'separator', id: 'sep' },
            { id: 'delete', label: 'Delete note', icon: <Trash2 />, danger: true, onSelect: handleDelete },
          ]}
          trigger={(props) => (
            <button {...props} type="button" className="mc-rb is-small" aria-label="Note actions">
              <MoreHorizontal aria-hidden="true" />
            </button>
          )}
        />
        <button type="button" className="mc-rb is-small" onClick={handleBack} aria-label={`Close note, back to ${backLabel}`}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div
        className="memex-note-doc mc-note-doc"
        // The paper below the last line writes there too
        onClick={(event) => event.target === event.currentTarget && bodyRef.current?.focus('end')}
      >
        {titleInput('memex-note-title-input')}
        <p className="memex-note-meta">
          <span>
            {words} word{words === 1 ? '' : 's'}
          </span>
          <span aria-hidden="true">·</span>
          <span>~{readingMinutes} min read</span>
          <span aria-hidden="true">·</span>
          <span>Edited {relativeTime(note.updated_at)}</span>
        </p>
        {editorBody}
      </div>
      {cardsToast.toast && (
        <FeedbackToast
          message={cardsToast.toast.message}
          phase={cardsToast.toast.phase}
          action={cardsToast.toast.action}
          onAnimationEnd={cardsToast.handleAnimationEnd}
        />
      )}
    </article>
  );
};

export default NoteEditor;
