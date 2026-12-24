import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronDown,
  Copy,
  ExternalLink,
  GripVertical,
  Layers,
  ListPlus,
  PanelRightClose,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  MC_SPACE_COLORS,
  cardPicture,
  getHostname,
  getLinkTitle,
  itemKey,
  noteDisplayTitle,
  parseItemKey,
  postTitle,
  stagedLinkIds,
  suggestStagedDeckName,
  type LinkWithTag,
  type NoteWithTags,
  type TaskWithTags,
} from '@memex/core';
import { useAppStore } from '../../store';
import { usePhone } from '../../hooks/usePhone';
import { useAllLinks } from '../../hooks/useLinks';
import { useAllNotes } from '../../hooks/useNotes';
import { useAllTasks } from '../../hooks/useTasks';
import { useDeckData } from '../../hooks/useDecks';
import { useDeckColor } from '../../hooks/useDeckColor';
import { useFeedbackToast, type ToastAction } from '../../hooks/useFeedbackToast';
import { addToDeck, createDeck, deleteDeck, removeFromDeck } from '../../data/writes';
import { deckPath } from '../../constants/modules';
import { ITEM_DRAG_TYPE, POINTER_STAGE_DROP_EVENT, POINTER_STAGE_HOVER_EVENT, STAGE_DROP_ATTR, dragStageKeys, parseDragKeys } from '../../utils/itemDrag';
import { openAll } from '../../utils/openAll';
import { cue } from '../../utils/sound';
import { FeedbackToast } from '../ui';
import DeckPicker from '../decks/DeckPicker';
import Menu from '../cards/Menu';
import { addStagedToDeck, saveStagedAsDeck, stagedDeckLinks } from './stagingActions';

/** One row of the staged list (px): the list draws only the rows near its view, so 20,000 staged stays light. */
const ROW_H = 52;
const OVERSCAN = 6;

const numberFormat = new Intl.NumberFormat();
const plural = (n: number, word: string) => `${numberFormat.format(n)} ${word}${n === 1 ? '' : 's'}`;

type Say = (message: string, action?: ToastAction | ToastAction[]) => void;

interface StagedRow {
  key: string;
  kind: 'link' | 'note' | 'task' | 'jot';
  title: string;
  detail: string;
  href?: string;
  picture?: string | null;
  favicon?: string | null;
  /** Not loaded yet (or gone): drawn as a quiet placeholder. */
  missing?: boolean;
}

const rowOf = (key: string, links: Map<string, LinkWithTag>, notes: Map<string, NoteWithTags>, tasks: Map<string, TaskWithTags>): StagedRow => {
  const { type, id } = parseItemKey(key);
  if (type === 'link') {
    const link = links.get(id);
    if (!link) return { key, kind: 'link', title: 'Link', detail: '', missing: true };
    return {
      key,
      kind: 'link',
      title: postTitle(link) ?? getLinkTitle(link),
      detail: getHostname(link.url),
      href: link.url,
      picture: cardPicture(link),
      favicon: link.favicon_url,
    };
  }
  if (type === 'note') {
    const note = notes.get(id);
    return note ? { key, kind: 'note', title: noteDisplayTitle(note), detail: 'Note' } : { key, kind: 'note', title: 'Note', detail: '', missing: true };
  }
  if (type === 'task') {
    const task = tasks.get(id);
    return task ? { key, kind: 'task', title: task.title, detail: 'Task' } : { key, kind: 'task', title: 'Task', detail: '', missing: true };
  }
  return { key, kind: 'jot', title: 'Jot', detail: 'Jot' };
};

/**
 * The Staging Tray (docs/staging-tray.md): the one place to gather cards and
 * act on them. Select a card (its stage key, X, ⌘/Ctrl- or Shift-click, a
 * long press) or drop one here and it's staged; the tray opens on the first.
 * Make the staged links a new deck, add them to one, open them, copy them, or
 * delete what's staged. It floats over the right edge of the page, so the grid
 * never reflows; collapsed it's a count in the corner, and on a phone a pill
 * that opens a bottom sheet. While a card moves, a calm drop zone waits at the
 * right edge (the bottom on a phone).
 */
const StagingTray = () => {
  const keys = useAppStore((state) => state.selectedItemKeys);
  const trayOpen = useAppStore((state) => state.trayOpen);
  const setTrayOpen = useAppStore((state) => state.setTrayOpen);
  const stageItems = useAppStore((state) => state.stageItems);
  const itemDrag = useAppStore((state) => state.itemDrag);
  const phone = usePhone();
  const { toast, flash, dismiss, handleAnimationEnd } = useFeedbackToast();
  const [over, setOver] = useState(false);
  const [took, setTook] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const pillRef = useRef<HTMLButtonElement>(null);

  const count = keys.length;
  const dragKeys = useMemo(() => dragStageKeys(itemDrag?.keys ?? []), [itemDrag]);
  const dragging = dragKeys.length > 0;
  // A drag only of what's staged already has nothing to add
  const dragAdds = dragging && dragKeys.some((key) => !keys.includes(key));
  const panelShown = count > 0 && (phone ? sheetOpen : trayOpen);

  useEffect(() => {
    if (count === 0) setSheetOpen(false);
  }, [count]);

  // A computer's panel starts under the page's sticky head (Everything's search
  // and chips), or the top bar elsewhere, so it never covers them
  const edgeShown = !phone && (panelShown || dragAdds);
  useLayoutEffect(() => {
    if (!edgeShown) return;
    const root = document.documentElement;
    const measure = () => {
      const head = document.querySelector<HTMLElement>('.mc-ev-head') ?? document.querySelector<HTMLElement>('.mc-top');
      const bottom = head ? head.getBoundingClientRect().bottom : 64;
      root.style.setProperty('--hg-tray-top', `${Math.max(12, Math.round(bottom + 8))}px`);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [edgeShown]);
  useEffect(() => {
    if (!dragging) setOver(false);
  }, [dragging]);

  const take = useCallback(
    (dropped: string[]) => {
      const before = useAppStore.getState().selectedItemKeys;
      const fresh = dragStageKeys(dropped).filter((key) => !before.includes(key));
      setOver(false);
      if (!fresh.length) return;
      stageItems(fresh);
      cue('move');
      navigator.vibrate?.(8);
      setTook((n) => n + 1);
    },
    [stageItems],
  );

  // Touch drags (useItemDragSource) hover and drop by event
  useEffect(() => {
    const onHover = (event: Event) => setOver(Boolean((event as CustomEvent<{ over: boolean }>).detail?.over));
    const onDrop = (event: Event) => take((event as CustomEvent<{ keys: string[] }>).detail?.keys ?? []);
    window.addEventListener(POINTER_STAGE_HOVER_EVENT, onHover);
    window.addEventListener(POINTER_STAGE_DROP_EVENT, onDrop);
    return () => {
      window.removeEventListener(POINTER_STAGE_HOVER_EVENT, onHover);
      window.removeEventListener(POINTER_STAGE_DROP_EVENT, onDrop);
    };
  }, [take]);

  // T shows or hides the tray, from anywhere
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 't' || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (document.querySelector('dialog[open]') || useAppStore.getState().selectedItemKeys.length === 0) return;
      event.preventDefault();
      if (phone) setSheetOpen((open) => !open);
      else setTrayOpen(!useAppStore.getState().trayOpen);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phone, setTrayOpen]);

  const dropProps = {
    [STAGE_DROP_ATTR]: '1',
    onDragEnter: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setOver(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (!over) setOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setOver(false);
    },
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
      event.preventDefault();
      take(parseDragKeys(event.dataTransfer.getData(ITEM_DRAG_TYPE)));
    },
  };

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    requestAnimationFrame(() => pillRef.current?.focus({ preventScroll: true }));
  }, []);

  return (
    <>
      {panelShown ? (
        <>
          {phone && <div className="hg-tray-scrim" aria-hidden="true" onClick={closeSheet} />}
          <StagedPanel
            phone={phone}
            over={over}
            took={took}
            dropProps={dropProps}
            flash={flash}
            dismiss={dismiss}
            onCollapse={phone ? closeSheet : () => setTrayOpen(false)}
          />
        </>
      ) : dragAdds ? (
        // A card on the move: the tray waits at the edge to take it
        <div
          className={`hg-tray-drop hg-eink${phone ? ' is-phone' : ''}${over ? ' is-over' : ''}`}
          role="region"
          aria-label="Drop to stage"
          {...dropProps}
        >
          <Layers aria-hidden="true" />
          <span className="hg-tray-drop-say">{over ? 'Let go to stage' : 'Drop to stage'}</span>
          {count > 0 && <span className="hg-tray-drop-count">{numberFormat.format(count)} staged</span>}
        </div>
      ) : (
        count > 0 && (
          <button
            ref={pillRef}
            type="button"
            className={`hg-tray-pill hg-eink${phone ? ' is-phone' : ''}${dragging ? ' is-drop-ready' : ''}`}
            aria-label={`${plural(count, 'card')} staged. Open the tray`}
            aria-keyshortcuts="T"
            onClick={() => (phone ? setSheetOpen(true) : setTrayOpen(true))}
            {...dropProps}
          >
            <Layers aria-hidden="true" />
            <span className="hg-tray-pill-count">{numberFormat.format(count)}</span>
            <span className="hg-tray-pill-word">staged</span>
            {phone && <span className="hg-tray-pill-open">· Open tray</span>}
          </button>
        )
      )}
      {toast !== null && <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />}
    </>
  );
};

interface StagedPanelProps {
  phone: boolean;
  over: boolean;
  took: number;
  dropProps: Record<string, unknown>;
  flash: Say;
  dismiss: () => void;
  onCollapse: () => void;
}

const StagedPanel = ({ phone, over, took, dropProps, flash, dismiss, onCollapse }: StagedPanelProps) => {
  const navigate = useNavigate();
  const keys = useAppStore((state) => state.selectedItemKeys);
  const clear = useAppStore((state) => state.clearItemSelection);
  const stageItems = useAppStore((state) => state.stageItems);
  const setTrayOpen = useAppStore((state) => state.setTrayOpen);
  const stagedDelete = useAppStore((state) => state.stagedDelete);
  const targetDeckId = useAppStore((state) => state.trayTargetDeckId);
  const setTargetDeckId = useAppStore((state) => state.setTrayTargetDeckId);
  const { data: allLinks } = useAllLinks();
  const { data: allNotes } = useAllNotes();
  const { data: allTasks } = useAllTasks();
  const { decks, index } = useDeckData();
  const colorOf = useDeckColor();
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string | null>(null);

  const linkById = useMemo(() => new Map((allLinks ?? []).map((link) => [link.id, link])), [allLinks]);
  const noteById = useMemo(() => new Map((allNotes ?? []).map((note) => [note.id, note])), [allNotes]);
  const taskById = useMemo(() => new Map((allTasks ?? []).map((task) => [task.id, task])), [allTasks]);
  const links = useMemo(() => stagedDeckLinks(keys, linkById), [keys, linkById]);
  const linkCount = links.length;
  const others = keys.length - stagedLinkIds(keys).length;
  const suggested = useMemo(() => suggestStagedDeckName(links.map((link) => getHostname(link.url))), [links]);
  const targetDeck = targetDeckId ? (decks.find((deck) => deck.id === targetDeckId) ?? null) : null;

  // On a phone the sheet takes focus (and gives it back to the pill when it shuts)
  useEffect(() => {
    if (phone) headingRef.current?.focus({ preventScroll: true });
  }, [phone]);
  useEffect(() => {
    if (keys.length === 0) setConfirmDelete(false);
  }, [keys.length]);

  /** Undo for a deck made or added to: the links come out again and the tray is as it was. */
  const restore = (before: string[]) => {
    stageItems(before);
    setTrayOpen(true);
  };

  const saveAsDeck = (event: FormEvent) => {
    event.preventDefault();
    if (linkCount === 0) {
      flash('Only links go in a deck. Stage some link cards first.');
      return;
    }
    const before = [...keys];
    const made = saveStagedAsDeck({ links, name, suggested, color }, { createDeck, addToDeck });
    if (!made) return;
    const { deck, added } = made;
    cue('confirm');
    clear();
    setName('');
    setColor(null);
    const inDeck = [...links];
    flash(`Deck “${deck.name}” made · ${plural(added.length, 'link')}`, [
      { label: 'Open', onClick: () => navigate(deckPath(deck.id)) },
      { label: 'Open tabs', onClick: () => openAll(inDeck, { name: deck.name, say: (message) => flash(message) }) },
      {
        label: 'Undo',
        onClick: () => {
          deleteDeck(deck.id);
          restore(before);
          dismiss();
        },
      },
    ]);
  };

  const addToTarget = () => {
    if (!targetDeck || linkCount === 0) return;
    const before = [...keys];
    const added = addStagedToDeck(targetDeck.id, links, (id) => index.deckHas(targetDeck.id, itemKey('link', id)), { addToDeck });
    if (!added.length) {
      flash(linkCount === 1 ? `Already in “${targetDeck.name}”.` : `Those are already in “${targetDeck.name}”.`);
      return;
    }
    cue('move');
    clear();
    flash(`Added ${plural(added.length, 'link')} to “${targetDeck.name}”.`, [
      { label: 'Open', onClick: () => navigate(deckPath(targetDeck.id)) },
      {
        label: 'Undo',
        onClick: () => {
          removeFromDeck(targetDeck.id, added);
          restore(before);
          dismiss();
        },
      },
    ]);
  };

  const copy = async (format: 'links' | 'markdown') => {
    const text = links.map((link) => (format === 'markdown' ? `- [${getLinkTitle(link).replace(/[[\]]/g, '')}](${link.url})` : link.url)).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      cue('confirm');
      flash(`Copied ${plural(linkCount, 'link')}.`);
    } catch {
      flash('Couldn’t copy. Check the browser’s clipboard permission.');
    }
  };

  const share = async () => {
    if (!navigator.share) return copy('links');
    try {
      await navigator.share(linkCount === 1 ? { url: links[0].url, title: getLinkTitle(links[0]) } : { text: links.map((link) => link.url).join('\n') });
    } catch {
      // Put away: nothing to say
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (confirmDelete) {
      event.preventDefault();
      setConfirmDelete(false);
      return;
    }
    if ((event.target as HTMLElement).tagName === 'INPUT' && name) return;
    event.preventDefault();
    event.stopPropagation();
    onCollapse();
  };

  const colorEntries = [
    { id: 'colour-none', label: 'No colour', checked: color === null, onSelect: () => setColor(null) },
    ...MC_SPACE_COLORS.map((option) => ({
      id: `colour-${option.key}`,
      label: option.label,
      color: option.value,
      checked: color === option.value,
      onSelect: () => setColor(option.value),
    })),
  ];

  return (
    <aside
      ref={panelRef}
      className={`hg-tray hg-eink ${phone ? 'is-sheet' : 'is-panel'}${over ? ' is-over' : ''}`}
      aria-labelledby="hg-tray-title"
      onKeyDown={onKeyDown}
      {...dropProps}
    >
      <header className="hg-tray-head">
        {phone && <span className="hg-tray-grabber" aria-hidden="true" />}
        <h2 id="hg-tray-title" ref={headingRef} tabIndex={-1} className="hg-tray-title" aria-live="polite">
          <strong>{numberFormat.format(keys.length)}</strong> staged
        </h2>
        <button type="button" className="hg-tray-text" onClick={() => clear()}>
          Clear
        </button>
        <button type="button" className="hg-tray-icon" aria-label={phone ? 'Close the tray' : 'Collapse the tray (T)'} title={phone ? 'Close' : 'Collapse (T)'} onClick={onCollapse}>
          {phone ? <ChevronDown aria-hidden="true" /> : <PanelRightClose aria-hidden="true" />}
        </button>
      </header>

      <StagedList keys={keys} links={linkById} notes={noteById} tasks={taskById} took={took} />

      <footer className="hg-tray-foot">
        {others > 0 && (
          <p className="hg-tray-note">
            {plural(others, others === keys.length ? 'card' : 'other card')} {others === 1 ? 'isn’t a link' : 'aren’t links'}: decks hold links only.
          </p>
        )}
        {targetDeck && (
          <div className="hg-tray-target" style={{ '--c': colorOf(targetDeck) } as CSSProperties}>
            <button type="button" className="mc-btn is-primary hg-tray-wide" onClick={addToTarget} disabled={linkCount === 0}>
              <span className="hg-tray-dot" aria-hidden="true" />
              <span className="hg-tray-clip">Add {numberFormat.format(linkCount)} to “{targetDeck.name}”</span>
            </button>
            <button type="button" className="hg-tray-icon" aria-label={`Stop adding to ${targetDeck.name}`} title="Not this deck" onClick={() => setTargetDeckId(null)}>
              <X aria-hidden="true" />
            </button>
          </div>
        )}
        <form className="hg-tray-new" onSubmit={saveAsDeck}>
          <label className="hg-tray-label" htmlFor="hg-tray-name">
            Save as new deck
          </label>
          <div className="hg-tray-field">
            <Menu
              label="Deck colour"
              align="start"
              entries={colorEntries}
              trigger={(triggerProps) => (
                <button
                  {...triggerProps}
                  type="button"
                  className={`hg-tray-swatch${color ? '' : ' is-none'}`}
                  style={color ? ({ '--c': color } as CSSProperties) : undefined}
                  aria-label={`Deck colour: ${MC_SPACE_COLORS.find((option) => option.value === color)?.label ?? 'none'}`}
                  title="Colour"
                >
                  <span aria-hidden="true" />
                </button>
              )}
            />
            <input
              id="hg-tray-name"
              name="deck-name"
              className="hg-tray-input"
              type="text"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              maxLength={80}
              placeholder={`${suggested}…`}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className={`mc-btn${targetDeck ? '' : ' is-primary'} hg-tray-save`} disabled={linkCount === 0}>
              Save
            </button>
          </div>
        </form>
        <button ref={addRef} type="button" className="mc-btn hg-tray-wide hg-tray-add" onClick={() => setPicking(true)} disabled={linkCount === 0} aria-haspopup="dialog">
          <ListPlus aria-hidden="true" />
          <span>Add to existing deck…</span>
        </button>
        {confirmDelete && stagedDelete ? (
          <div className="hg-tray-confirm" role="group" aria-label="Confirm delete">
            <span className="hg-tray-confirm-say">Delete {plural(keys.length, 'card')}?</span>
            <button type="button" className="hg-tray-text" onClick={() => setConfirmDelete(false)} autoFocus>
              Cancel
            </button>
            <button
              type="button"
              className="mc-btn hg-tray-danger"
              onClick={() => {
                setConfirmDelete(false);
                stagedDelete();
              }}
            >
              <Trash2 aria-hidden="true" /> Delete
            </button>
          </div>
        ) : (
          <div className="hg-tray-more" role="group" aria-label="More actions">
            <button
              type="button"
              className="hg-tray-quiet"
              disabled={linkCount === 0}
              onClick={() => openAll(links, { name: `${plural(linkCount, 'staged link')}`, say: (message) => flash(message) })}
            >
              <ExternalLink aria-hidden="true" /> Open {numberFormat.format(linkCount)}
            </button>
            {phone ? (
              <button type="button" className="hg-tray-quiet" disabled={linkCount === 0} onClick={() => void share()}>
                <Share2 aria-hidden="true" /> Share
              </button>
            ) : (
              <Menu
                label="Copy"
                align="end"
                entries={[
                  { id: 'links', label: 'Copy URLs', onSelect: () => void copy('links') },
                  { id: 'markdown', label: 'Copy as a Markdown list', onSelect: () => void copy('markdown') },
                ]}
                trigger={(triggerProps) => (
                  <button {...triggerProps} type="button" className="hg-tray-quiet" disabled={linkCount === 0}>
                    <Copy aria-hidden="true" /> Copy
                  </button>
                )}
              />
            )}
            {stagedDelete && (
              <button type="button" className="hg-tray-quiet is-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden="true" /> Delete…
              </button>
            )}
          </div>
        )}
      </footer>
      <DeckPicker
        open={picking}
        onClose={() => setPicking(false)}
        anchor={addRef.current}
        linkIds={links.map((link) => link.id)}
        flash={flash}
        dismiss={dismiss}
        onAdded={() => clear()}
      />
    </aside>
  );
};

interface StagedListProps {
  keys: string[];
  links: Map<string, LinkWithTag>;
  notes: Map<string, NoteWithTags>;
  tasks: Map<string, TaskWithTags>;
  took: number;
}

/**
 * The staged cards, in order: a picture or the site's icon, the title and
 * where it's from, a grip to reorder (drag it, or Up and Down on it) and × to
 * unstage. Only the rows near the view are drawn.
 */
const StagedList = ({ keys, links, notes, tasks, took }: StagedListProps) => {
  const unstage = useAppStore((state) => state.unstageItems);
  const move = useAppStore((state) => state.moveStagedItem);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 480 });
  const [dragKey, setDragKey] = useState<string | null>(null);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const tookRef = useRef(took);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const prevKeys = useRef(keys);

  // What a drop just added settles in, and the list shows it
  useEffect(() => {
    const before = new Set(prevKeys.current);
    prevKeys.current = keys;
    if (took === tookRef.current) return;
    tookRef.current = took;
    const added = keys.filter((key) => !before.has(key));
    if (!added.length) return;
    setFresh(new Set(added));
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    const timer = window.setTimeout(() => setFresh(new Set()), 700);
    return () => window.clearTimeout(timer);
  }, [keys, took]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      setView((prev) => (prev.top === el.scrollTop && prev.height === el.clientHeight ? prev : { top: el.scrollTop, height: el.clientHeight }));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    el.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', schedule);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const first = Math.max(0, Math.floor(view.top / ROW_H) - OVERSCAN);
  const last = Math.min(keys.length, Math.ceil((view.top + view.height) / ROW_H) + OVERSCAN);

  /** Drag the grip: the row follows the pointer a slot at a time. */
  const startReorder = (key: string) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const el = scrollRef.current;
    if (!el) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragKey(key);
    const onMove = (moveEvent: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const at = Math.floor((moveEvent.clientY - box.top + el.scrollTop) / ROW_H);
      const from = keysRef.current.indexOf(key);
      const to = Math.max(0, Math.min(keysRef.current.length - 1, at));
      if (from !== -1 && to !== from) move(from, to);
    };
    const onUp = () => {
      setDragKey(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const keyReorder = (key: string) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const from = keys.indexOf(key);
    const to = event.key === 'ArrowUp' ? from - 1 : event.key === 'ArrowDown' ? from + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? keys.length - 1 : null;
    if (to === null || from === -1) return;
    event.preventDefault();
    move(from, to);
    // Keep the moved row in view
    const el = scrollRef.current;
    const clamped = Math.max(0, Math.min(keys.length - 1, to));
    if (el && (clamped * ROW_H < el.scrollTop || (clamped + 1) * ROW_H > el.scrollTop + el.clientHeight)) el.scrollTop = clamped * ROW_H - el.clientHeight / 2;
  };

  return (
    <div ref={scrollRef} className="hg-tray-list" role="region" aria-label="Staged cards" tabIndex={-1}>
      <ol className="hg-tray-rows" style={{ height: keys.length * ROW_H }}>
        {keys.slice(first, last).map((key, i) => {
          const index = first + i;
          return (
            <StagedItem
              key={key}
              row={rowOf(key, links, notes, tasks)}
              top={index * ROW_H}
              position={index + 1}
              total={keys.length}
              dragging={dragKey === key}
              fresh={fresh.has(key)}
              onRemove={unstage}
              onGripDown={startReorder(key)}
              onGripKey={keyReorder(key)}
            />
          );
        })}
      </ol>
    </div>
  );
};

interface StagedItemProps {
  row: StagedRow;
  top: number;
  position: number;
  total: number;
  dragging: boolean;
  fresh: boolean;
  onRemove: (keys: string[]) => void;
  onGripDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onGripKey: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
}

const StagedItem = memo(({ row, top, position, total, dragging, fresh, onRemove, onGripDown, onGripKey }: StagedItemProps) => {
  const [broken, setBroken] = useState(false);
  const thumb = row.picture && !broken ? (
    <img src={row.picture} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : row.favicon && !broken ? (
    <img className="is-fav" src={row.favicon} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : (
    <span>{(row.detail || row.title).charAt(0).toUpperCase()}</span>
  );
  const text = (
    <>
      <span className="hg-tray-thumb" aria-hidden="true">
        {thumb}
      </span>
      <span className="hg-tray-row-text">
        <span className="hg-tray-row-title">{row.missing ? 'Loading…' : row.title}</span>
        {row.detail && <span className="hg-tray-row-host" translate="no">{row.detail}</span>}
      </span>
    </>
  );
  return (
    <li className={`hg-tray-row${dragging ? ' is-moving' : ''}${fresh ? ' is-fresh' : ''}${row.missing ? ' is-missing' : ''}`} style={{ transform: `translateY(${top}px)` }}>
      <button
        type="button"
        className="hg-tray-grip"
        aria-label={`Move ${row.title}, ${position} of ${total}`}
        title="Drag to reorder"
        aria-keyshortcuts="ArrowUp ArrowDown"
        onPointerDown={onGripDown}
        onKeyDown={onGripKey}
      >
        <GripVertical aria-hidden="true" />
      </button>
      {row.href ? (
        <a className="hg-tray-row-main" href={row.href} target="_blank" rel="noopener noreferrer" draggable={false} title={row.title}>
          {text}
          <ArrowUpRight className="hg-tray-row-go" aria-hidden="true" />
        </a>
      ) : (
        <span className="hg-tray-row-main" title={row.title}>
          {text}
        </span>
      )}
      <button type="button" className="hg-tray-icon hg-tray-remove" aria-label={`Unstage ${row.title}`} title="Unstage" onClick={() => onRemove([row.key])}>
        <X aria-hidden="true" />
      </button>
    </li>
  );
});
StagedItem.displayName = 'StagedItem';

export default StagingTray;
