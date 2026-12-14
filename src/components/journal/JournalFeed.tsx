import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  findSavedLink,
  groupJots,
  toParts,
  type ComposerResult,
  type Entry,
  type Filer,
  type JournalSpace,
  type LinkWithTag,
  type SelfMessage,
  type TaskWithTags,
} from '@memex/core';
import { useAddToSpace } from '../../hooks/useAddToSpace';
import { useDeckLabels } from '../../hooks/useDeckLabels';
import { usePins } from '../../hooks/usePins';
import { useRemoveFromSpace } from '../../hooks/useRemoveFromSpace';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import { useAllLinks } from '../../hooks/useLinks';
import { saveLink } from '../../data/linkSaves';
import { createJot, createNote, createTask, deleteJot, fileIn, updateJot, updateTask } from '../../data/writes';
import JournalComposer, { type JournalComposerHandle } from './JournalComposer';
import { PartView, type JournalHandlers } from './JournalParts';
import { JOT_PARAM, LIBRARY_PATH, LINK_PARAM, NOTE_PARAM } from '../../constants/modules';
import { cue } from '../../utils/sound';

/*
 * The Journal's feed and composer, with every write they make: the home
 * Journal (`/`) and each space page (decision 14B) both render this, so
 * whichever desktop layout decision 17 picks lands in both places. A space
 * page passes its entries already scoped and `scope`: the composer files
 * there unless you @ another space, and entries leave out that space's chip.
 * Newest at the bottom, composer below (decision 1). The page owns the
 * header, the toast and anything beside the feed (Inbox, board).
 *
 * Decision 17B (2026-11-01): the feed is a notebook page (journal.css) and
 * quick jots stack into one thought (core's groupJots). Jots edit in place
 * with Undo; `?jot=<id>` (⌘K) scrolls to a jot and highlights it.
 */

const PAGE = 150;
const UNDO_WINDOW_MS = 6000;
/** How long a jot reached from ⌘K stays highlighted. */
const FOUND_MS = 2400;

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface JournalFeedHandle {
  /** Focus the composer; `prefill` fills an empty composer (e.g. "[] " to start a task). */
  focusComposer: (prefill?: string) => void;
}

interface JournalFeedProps {
  /** The entries to show, oldest first (already scoped on a space page). */
  entries: Entry[];
  spaces: JournalSpace[];
  filer: Filer;
  isLoading: boolean;
  /** A space page's space. */
  scope?: JournalSpace;
  /** Shown when there's nothing yet. */
  empty: ReactNode;
  /** Shown instead of the entries when they couldn't load (the composer stays). */
  failure?: ReactNode;
  label: string;
  flash: (message: string, action?: ToastAction) => void;
  dismiss: () => void;
  /** Everything's Timeline: no filing menus or suggestions. */
  noFiling?: boolean;
  /** Shared link card actions matching Everything's grid cards. */
  onAddToDeck?: (link: LinkWithTag, anchor: HTMLElement | null) => void;
  onBackgroundOpen?: (link: LinkWithTag) => void;
  onCopyLink?: (link: LinkWithTag) => void;
}

/** The feed while it loads: where the last few entries will sit. */
const FeedSkeleton = () => (
  <div className="mc-jr-sk" role="status" aria-label="Loading the Timeline…">
    {[60, 44, 72].map((w) => (
      <span key={w} className="mc-sk" style={{ width: `${w}%` }} aria-hidden="true" />
    ))}
  </div>
);

const JournalFeed = forwardRef<JournalFeedHandle, JournalFeedProps>(
  ({ entries, spaces, filer, isLoading, scope, empty, failure, label, flash, dismiss, noFiling = false, onAddToDeck, onBackgroundOpen, onCopyLink }, ref) => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const jotParam = searchParams.get(JOT_PARAM);
    const { data: allLinks } = useAllLinks();
    const { labelFor } = useDeckLabels();
    const pinsApi = usePins(scope?.id ?? null);
    const addToSpace = useAddToSpace(flash);
    const removeFromSpace = useRemoveFromSpace(flash);

    const [limit, setLimit] = useState(PAGE);
    const [hidden, setHidden] = useState<Set<string>>(() => new Set());
    const [foundKey, setFoundKey] = useState<string | null>(null);
    const shownFound = useRef<string | null>(null);
    const pendingDeletes = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; commit: () => void }>());
    const scrollRef = useRef<HTMLDivElement>(null);
    const composerRef = useRef<JournalComposerHandle>(null);
    const stickToBottom = useRef(true);
    const heightBeforeEarlier = useRef<number | null>(null);

    useImperativeHandle(ref, () => ({ focusComposer: (prefill) => composerRef.current?.focus(prefill) }), []);

    const visible = useMemo(() => entries.filter((e) => !hidden.has(e.id)), [entries, hidden]);
    const parts = useMemo(() => toParts(visible.slice(-limit)), [limit, visible]);
    const rows = useMemo(() => groupJots(parts), [parts]);
    const hasEarlier = visible.length > limit;

    /* ---------- Scrolling: start at the bottom, stay there while new things arrive ---------- */

    const scrollToBottom = useCallback((smooth = false) => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTo({ top: el.scrollHeight, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
    }, []);

    useLayoutEffect(() => {
      const el = scrollRef.current;
      if (!el) return;
      if (heightBeforeEarlier.current !== null) {
        // Loading earlier entries: keep what was on screen where it was
        el.scrollTop += el.scrollHeight - heightBeforeEarlier.current;
        heightBeforeEarlier.current = null;
        return;
      }
      if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    }, [parts]);

    // The newest entry stays in view when the room changes (a phone's keyboard)
    useEffect(() => {
      const el = scrollRef.current;
      if (!el) return;
      const observer = new ResizeObserver(() => {
        if (stickToBottom.current) el.scrollTop = el.scrollHeight;
      });
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    // A new scope (another space) starts at its bottom with the first page
    useLayoutEffect(() => {
      stickToBottom.current = true;
      setLimit(PAGE);
    }, [scope?.id]);

    /* ---------- ?jot=<id> (⌘K): load far enough back, scroll to it, highlight it once ---------- */

    useEffect(() => {
      if (!jotParam || isLoading) return;
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete(JOT_PARAM);
          return next;
        },
        { replace: true },
      );
      const key = `jot:${jotParam}`;
      const index = visible.findIndex((e) => e.id === key);
      if (index < 0) return; // deleted, or not in this feed: the feed opens as usual
      stickToBottom.current = false;
      shownFound.current = null;
      const need = visible.length - index;
      setLimit((n) => Math.max(n, Math.ceil(need / PAGE) * PAGE));
      setFoundKey(key);
    }, [isLoading, jotParam, setSearchParams, visible]);

    useLayoutEffect(() => {
      if (!foundKey || shownFound.current === foundKey) return;
      const scroller = scrollRef.current;
      const el = scroller?.querySelector<HTMLElement>(`[data-item-key="${CSS.escape(foundKey)}"]`);
      if (!scroller || !el) return;
      shownFound.current = foundKey;
      // Centre it in the feed's own scroller (scrollIntoView would also move the page)
      const box = el.getBoundingClientRect();
      const frame = scroller.getBoundingClientRect();
      scroller.scrollTop += box.top - frame.top - Math.max(0, (scroller.clientHeight - box.height) / 2);
      el.focus({ preventScroll: true });
    }, [foundKey, rows]);

    useEffect(() => {
      if (!foundKey) return;
      const timer = setTimeout(() => setFoundKey(null), FOUND_MS);
      return () => clearTimeout(timer);
    }, [foundKey]);

    const onScroll = () => {
      const el = scrollRef.current;
      if (!el) return;
      stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    };

    const showEarlier = () => {
      heightBeforeEarlier.current = scrollRef.current?.scrollHeight ?? null;
      setLimit((n) => n + PAGE);
    };

    useEffect(() => {
      const deletes = pendingDeletes.current;
      return () => {
        // Leaving commits anything still waiting for Undo
        deletes.forEach(({ timer, commit }) => {
          clearTimeout(timer);
          commit();
        });
        deletes.clear();
      };
    }, []);

    /* ---------- Writes ---------- */

    // A note or a link opens on Everything; from its Timeline, right where you are (layout and search kept)
    const onEverything = useLocation().pathname === LIBRARY_PATH;
    const openOn = useCallback(
      (param: string, id: string) => {
        if (!onEverything) return navigate(`${LIBRARY_PATH}?${param}=${id}`);
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.set(param, id);
          return next;
        });
      },
      [navigate, onEverything, setSearchParams],
    );
    const openNote = useCallback((noteId: string) => openOn(NOTE_PARAM, noteId), [openOn]);
    const openLink = useCallback((linkId: string) => openOn(LINK_PARAM, linkId), [openOn]);

    /** On a space page, a save filed only elsewhere leaves this feed: say where it went. */
    const filedElsewhere = useCallback(
      (spaceIds: string[]) => {
        if (!scope || spaceIds.includes(scope.id)) return null;
        const names = spaces.filter((s) => spaceIds.includes(s.id)).map((s) => s.name);
        return names.length ? names.join(', ') : 'the Timeline';
      },
      [scope, spaces],
    );

    // On screen when Enter is let go of; sent behind it (docs/instant-save.md)
    const handleSubmit = useCallback(
      (result: Exclude<ComposerResult, { kind: 'empty' }>) => {
        stickToBottom.current = true;
        const spaceIds = result.spaces.map((s) => s.id);
        const elsewhere = filedElsewhere(spaceIds);
        if (result.kind === 'link') {
          const existing = findSavedLink(allLinks ?? [], result.url);
          if (existing) {
            spaceIds.forEach((spaceId) => fileIn(spaceId, 'link', [existing.id]));
            flash(spaceIds.length ? 'Already saved. Filed it.' : 'Already saved.');
            return;
          }
        }
        cue('confirm');
        requestAnimationFrame(() => scrollToBottom(true));
        if (result.kind === 'jot') {
          createJot({ profile_id: spaceIds[0] ?? null, body: result.body });
          if (elsewhere) flash(`Jotted in ${elsewhere}.`);
        } else if (result.kind === 'link') {
          saveLink(result.url, result.spaces);
          if (elsewhere) flash(`Saved to ${elsewhere}.`);
        } else if (result.kind === 'task') {
          const { id } = createTask({ title: result.title });
          spaceIds.forEach((spaceId) => fileIn(spaceId, 'task', [id]));
          if (elsewhere) flash(`Added to ${elsewhere}.`);
        } else {
          const { id } = createNote({ title: result.title, body: result.body });
          spaceIds.forEach((spaceId) => fileIn(spaceId, 'note', [id]));
          flash(elsewhere ? `Note saved to ${elsewhere}.` : 'Note saved.', { label: 'Open', onClick: () => openNote(id) });
        }
      },
      [allLinks, filedElsewhere, flash, openNote, scrollToBottom],
    );

    const handleFile = useCallback(
      (keys: string[], spaceId: string) => {
        addToSpace(spaceId, keys);
      },
      [addToSpace],
    );

    const handleUnfile = useCallback(
      (keys: string[], spaceId: string, what?: string) => {
        removeFromSpace(spaceId, keys, what);
      },
      [removeFromSpace],
    );

    const handleToggleTask = useCallback(
      (task: TaskWithTags) => {
        cue('toggle');
        const next = !task.is_done;
        updateTask(task.id, { is_done: next });
        if (!next) {
          flash(`Reopened “${task.title}”.`);
          return;
        }
        flash(`Done: “${task.title}”.`, {
          label: 'Undo',
          onClick: () => {
            updateTask(task.id, { is_done: false });
            cue('confirm');
            dismiss();
          },
        });
      },
      [dismiss, flash],
    );

    const convertJot = useCallback(
      (jot: SelfMessage, kind: 'note' | 'task') => {
        const text = jot.body.trim();
        const firstLine = text.split('\n')[0].trim();
        let id: string;
        if (kind === 'note') {
          const title = firstLine.length > 80 ? `${firstLine.slice(0, 80)}…` : firstLine;
          const body = text === firstLine && firstLine.length <= 80 ? '' : text;
          id = createNote({ title, body }).id;
        } else {
          id = createTask({ title: text.replace(/\s+/g, ' ').slice(0, 200) }).id;
        }
        if (jot.profile_id) fileIn(jot.profile_id, kind, [id]);
        // The text lives in the new item now
        deleteJot(jot.id);
        cue('confirm');
        flash(
          kind === 'note' ? 'Turned into a note.' : 'Added to tasks.',
          kind === 'note' ? { label: 'Open', onClick: () => openNote(id) } : undefined,
        );
      },
      [flash, openNote],
    );

    const handleDeleteJot = useCallback(
      (jot: SelfMessage) => {
        const key = `jot:${jot.id}`;
        cue('dismiss');
        setHidden((prev) => new Set(prev).add(key));
        const unhide = () =>
          setHidden((prev) => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        const commit = () => {
          deleteJot(jot.id);
          unhide();
        };
        const timer = setTimeout(() => {
          pendingDeletes.current.delete(key);
          commit();
        }, UNDO_WINDOW_MS);
        pendingDeletes.current.set(key, { timer, commit });
        const what = jot.body.length > 40 ? `${jot.body.slice(0, 40)}…` : jot.body;
        flash(`Deleted “${what}”.`, {
          label: 'Undo',
          onClick: () => {
            const pending = pendingDeletes.current.get(key);
            if (!pending) return;
            clearTimeout(pending.timer);
            pendingDeletes.current.delete(key);
            unhide();
            cue('confirm');
            dismiss();
          },
        });
      },
      [dismiss, flash],
    );

    const handleEditJot = useCallback(
      (jot: SelfMessage, body: string) => {
        const before = jot.body;
        cue('confirm');
        updateJot(jot.id, { body });
        flash('Jot edited.', {
          label: 'Undo',
          onClick: () => {
            updateJot(jot.id, { body: before });
            cue('dismiss');
            dismiss();
          },
        });
      },
      [dismiss, flash],
    );

    const isLinkPinned = pinsApi.isPinned;
    const handlers = useMemo<JournalHandlers>(
      () => ({
        onFile: handleFile,
        noFiling,
        onUnfile: handleUnfile,
        onToggleTask: handleToggleTask,
        onOpenNote: openNote,
        onJotToNote: (jot) => convertJot(jot, 'note'),
        onJotToTask: (jot) => convertJot(jot, 'task'),
        onDeleteJot: handleDeleteJot,
        onEditJot: handleEditJot,
        onOpenLink: (link) => openLink(link.id),
        labelFor,
        isPinned: isLinkPinned,
        onAddToDeck,
        onBackgroundOpen,
        onCopyLink,
      }),
      [convertJot, handleDeleteJot, handleEditJot, handleFile, handleToggleTask, handleUnfile, isLinkPinned, labelFor, noFiling, onAddToDeck, onBackgroundOpen, onCopyLink, openLink, openNote],
    );

    return (
      <main className="jr-main" aria-label={label}>
        <div className="jr-scroll" ref={scrollRef} onScroll={onScroll}>
          <div className="jr-feed">
            {hasEarlier && !failure && (
              <button type="button" className="jr-earlier" onClick={showEarlier}>
                Show earlier
              </button>
            )}
            {failure ?? (parts.length === 0 && (isLoading ? <FeedSkeleton /> : empty))}
            {!failure && rows.map(({ part, cont, held }) => (
              <PartView
                key={part.id}
                part={part}
                filer={filer}
                spaces={spaces}
                handlers={handlers}
                scopeSpaceId={scope?.id}
                cont={cont}
                held={held}
                found={part.id === foundKey}
              />
            ))}
          </div>
        </div>
        <JournalComposer ref={composerRef} spaces={spaces} defaultSpace={scope} onSubmit={handleSubmit} />
      </main>
    );
  },
);

JournalFeed.displayName = 'JournalFeed';

export default JournalFeed;
