import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import PasteButton from '../cards/PasteButton';
import Popover from '../cards/Popover';
import { mentionQuery, parseComposer, withDefaultSpace, type ComposerResult, type JournalSpace } from '@memex/core';

/*
 * The Journal composer: one field at the bottom of the feed. What you type
 * decides what Enter makes (utils/composer.ts): a jot, a link for a lone
 * URL, a task after "[] ", a note with ⌘/Ctrl+Enter; "@Space" files it.
 * The hint under the field always says what Enter will do. On a space page
 * (`defaultSpace`) everything files there unless you @ another space.
 */

export interface JournalComposerHandle {
  /** Focus the field; `prefill` replaces an empty field's text (e.g. "[] " to start a task). */
  focus: (prefill?: string) => void;
}

interface JournalComposerProps {
  spaces: JournalSpace[];
  onSubmit: (result: Exclude<ComposerResult, { kind: 'empty' }>) => void;
  /** A space page's space: what you write files there unless it names another space. */
  defaultSpace?: JournalSpace;
}

const ENTER_LABEL: Record<Exclude<ComposerResult['kind'], 'empty'>, string> = {
  jot: 'jot',
  link: 'save link',
  task: 'add task',
  note: 'note',
};

const SEND_LABEL: Record<Exclude<ComposerResult['kind'], 'empty'>, string> = {
  jot: 'Send jot',
  link: 'Save link',
  task: 'Add task',
  note: 'Save note',
};

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const JournalComposer = forwardRef<JournalComposerHandle, JournalComposerProps>(({ spaces, onSubmit, defaultSpace }, ref) => {
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [pickIndex, setPickIndex] = useState(0);
  const [pickerDismissed, setPickerDismissed] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  // The field's box: the @ space picker opens against it
  const [fieldEl, setFieldEl] = useState<HTMLDivElement | null>(null);
  const hintId = useId();
  const listId = useId();

  const parsed = useMemo(() => withDefaultSpace(parseComposer(text, spaces), defaultSpace), [defaultSpace, spaces, text]);

  useImperativeHandle(
    ref,
    () => ({
      focus: (prefill) => {
        const el = fieldRef.current;
        if (!el) return;
        if (prefill && !el.value.trim()) {
          setText(prefill);
          requestAnimationFrame(() => {
            el.setSelectionRange(prefill.length, prefill.length);
            setCaret(prefill.length);
          });
        }
        el.focus();
      },
    }),
    [],
  );

  const query = mentionQuery(text.slice(0, caret));
  const matches = useMemo(() => {
    if (query === null) return [];
    const q = query.toLowerCase();
    return spaces.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 6);
  }, [query, spaces]);
  // A finished mention ("@Finances") closes the picker so Enter sends
  const mentionComplete = query !== null && spaces.some((s) => s.name.toLowerCase() === query.trim().toLowerCase());
  const pickerOpen = !pickerDismissed && !mentionComplete && query !== null && matches.length > 0;
  const activeIndex = Math.min(pickIndex, Math.max(matches.length - 1, 0));

  // Grow with the text up to the CSS max-height
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const syncCaret = () => setCaret(fieldRef.current?.selectionStart ?? 0);

  const pick = (space: JournalSpace) => {
    if (query === null) return;
    const before = text.slice(0, caret - query.length - 1);
    const after = text.slice(caret);
    const insert = `@${space.name} `;
    const next = `${before}${insert}${after.replace(/^\s+/, '')}`;
    setText(next);
    const pos = before.length + insert.length;
    requestAnimationFrame(() => {
      fieldRef.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const submit = (asNote: boolean) => {
    const result = asNote ? withDefaultSpace(parseComposer(text, spaces, true), defaultSpace) : parsed;
    if (result.kind === 'empty') return;
    setText('');
    setCaret(0);
    onSubmit(result);
  };

  // A link saves at once: one press and the phone's “Paste”. Anything else is yours to finish
  const paste = (pasted: string) => {
    const result = withDefaultSpace(parseComposer(pasted, spaces), defaultSpace);
    if (result.kind === 'link') return onSubmit(result);
    setText(pasted);
    setCaret(pasted.length);
    fieldRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (pickerOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        setPickIndex((activeIndex + delta + matches.length) % matches.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        pick(matches[activeIndex]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setPickerDismissed(true);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit(event.metaKey || event.ctrlKey);
    }
  };

  const enterKind = parsed.kind === 'empty' ? 'jot' : parsed.kind;

  return (
    <div className={`jr-composer mc-jr-composer${text ? ' has-text' : ''}`}>
      <Popover
        anchor={fieldEl}
        open={pickerOpen}
        placement="top-start"
        gap={8}
        className="memex-menu jr-picker"
        role="listbox"
        id={listId}
        aria-label="Spaces"
      >
          {matches.map((space, i) => (
            <button
              key={space.id}
              type="button"
              role="option"
              id={`${listId}-${i}`}
              aria-selected={i === activeIndex}
              className={i === activeIndex ? 'is-active' : undefined}
              style={{ '--hue': space.color } as CSSProperties}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(space)}
            >
              <i className="jr-dot" aria-hidden="true" />
              {space.name}
            </button>
          ))}
      </Popover>
      <div ref={setFieldEl} className="jr-composer-field mc-field">
        <textarea
          ref={fieldRef}
          className="jr-composer-input"
          enterKeyHint="send"
          rows={1}
          value={text}
          placeholder={defaultSpace ? `Jot in ${defaultSpace.name}, paste a link…` : 'Write a jot, paste a link…'}
          aria-label={defaultSpace ? `Write in ${defaultSpace.name}` : 'Write in your Journal'}
          aria-describedby={hintId}
          aria-autocomplete="list"
          aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? listId : undefined}
          aria-activedescendant={pickerOpen ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck
          onChange={(event) => {
            setText(event.target.value);
            setCaret(event.target.selectionStart ?? 0);
            setPickIndex(0);
            setPickerDismissed(false);
          }}
          onKeyDown={handleKeyDown}
          onSelect={syncCaret}
          onClick={syncCaret}
        />
        {!text && <PasteButton onPaste={paste} onEmpty={() => fieldRef.current?.focus()} label="Paste a link or a thought" />}
        <button
          type="button"
          className="mc-plus jr-send"
          aria-label={parsed.kind === 'empty' ? 'Send' : SEND_LABEL[enterKind]}
          onClick={() => (parsed.kind === 'empty' ? fieldRef.current?.focus() : submit(false))}
        >
          <Plus aria-hidden="true" />
        </button>
      </div>
      <p className="jr-hint" id={hintId}>
        <span>
          <kbd className="memex-kbd">↵</kbd> {ENTER_LABEL[enterKind]}
        </span>
        <span>
          <kbd className="memex-kbd">{isMac ? '⌘' : 'Ctrl'}&nbsp;↵</kbd> note
        </span>
        <span>
          <kbd className="memex-kbd">⇧&nbsp;↵</kbd> new line
        </span>
        {parsed.spaces.length > 0 && (
          <span className="jr-hint-spaces">
            → {parsed.spaces.map((s) => s.name).join(', ')}
          </span>
        )}
      </p>
    </div>
  );
});

JournalComposer.displayName = 'JournalComposer';

export default JournalComposer;
