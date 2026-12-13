import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import {
  type LinkWithTag,
  type NoteWithTags,
  type SaveState as SaveStateValue,
  type SelfMessage,
  type TaskWithTags,
  cardDescription,
  cardPicture,
  cardText,
  dueLabel,
  getLinkTitle,
  isXPost,
  linkContentMeta,
  postTitle,
  hostOf,
  isOverdue,
  daysUntilDue,
  itemKey,
  markdownExcerpt,
  noteDisplayTitle,
} from '@memex/core';
import { guessImageRatio } from '../../utils/imageRatios';
import { MC_MAX_PICTURE_RATIO, withoutBlankLines } from '../../utils/memoryCardEstimates';
import { useImageRatio } from '../../hooks/useImageRatio';
import { useShownRatio } from '../../hooks/useShownRatio';
import { handleBackgroundLinkClick } from '../../utils/openUrlInBackgroundTab';
import SaveState from './SaveState';
import { isUnsaved } from '../../utils/saveState';
import MemoryCard from './MemoryCard';
import { linkLabelMeta } from './cardMeta';
import type { CardLabel } from './LabelStrip';
import { AuthorLine, QuotedPost } from './PostParts';
import { shortDate } from '../../utils/postDates';

const agentOf = (row: { captured_by?: string | null; captured_client?: string | null }) =>
  row.captured_by === 'agent' ? row.captured_client || 'Agent' : null;

const timeOf = (iso: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** How long a card just made wears its “✓ Saved” stamp. */
const NEW_CARD_MS = 1600;

/** A card drops in when it's made; being confirmed a moment later doesn't cut that short. */
const useJustSaved = (state: SaveStateValue | undefined) => {
  const [justSaved, setJustSaved] = useState(() => state === 'saving');
  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), NEW_CARD_MS);
    return () => window.clearTimeout(timer);
  }, [justSaved]);
  return justSaved && !isUnsaved(state);
};

/* ---------- Link ---------- */


interface LinkMemoryCardProps {
  link: LinkWithTag;
  label: CardLabel;
  onActivate: (link: LinkWithTag) => void;
  /** The picture failed: the page shows the link without a picture instead. */
  onImageError?: (linkId: string) => void;
  /** Give up on a link that couldn't be saved (with Undo). */
  onRemove?: (link: LinkWithTag) => void;
  /** Show the picture (the page passes false once it has failed). */
  withPicture?: boolean;
  selected?: boolean;
  selectionMode?: boolean;
  pinned?: boolean;
  /** In the Timeline a card reads like a message: more of the words, with a “more” control. */
  variant?: 'grid' | 'timeline';
}

/** Roughly how many lines some words take at ~44 characters a line (enough to know a “more” is worth showing). */
const roughLines = (text: string) => text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 44)), 0);
const TIMELINE_LINES = 12;
/** How long after a save a card waits for its words. */
const HOLD_MS = 120_000;

/**
 * A link: with a picture (the picture leads; the card stays white) or without
 * (a favicon block). The picture's box is sized before the picture arrives,
 * from its remembered or guessed ratio, and only changes size below the
 * viewport, so the grid never shifts as pictures load (same as the classic
 * LinkPreviewCard, docs/library-grid-performance.md).
 *
 * Cards lead with what was saved (docs/link-content.md). A post on X is its
 * author line, its words, its own picture and the post it quotes; an
 * author's avatar is never the picture. A page shows the first of its
 * readable text under the title. A card whose words arrive while it is on
 * screen keeps the size it had (its words clamp to the lines it reserved),
 * so nothing moves; it takes its full size the next time it is drawn.
 */
const LinkMemoryCardBase = ({
  link,
  label,
  onActivate,
  onImageError,
  onRemove,
  withPicture = true,
  selected = false,
  selectionMode = false,
  pinned = false,
  variant = 'grid',
}: LinkMemoryCardProps) => {
  const text = cardText(link);
  // Just saved, its words on their way (a row left pending long ago isn't waiting for anything)
  const waiting = link.content_status === 'pending' && Date.now() - Date.parse(link.created_at) < HOLD_MS;
  // Drawn while its words were on their way: it keeps that size (see above)
  const [held] = useState(waiting);
  const post = isXPost(link) && Boolean(text || waiting);
  const title = (post && postTitle(link)) || getLinkTitle(link);
  const isNew = useJustSaved(link.save_state);
  // A held card keeps the shape it was drawn with: a picture that arrives shows small, in the favicon block
  const imageUrl = withPicture && !held ? (cardPicture(link) ?? '') : '';
  const heldPicture = withPicture && held && !post ? cardPicture(link) : null;
  const [heldPictureFailed, setHeldPictureFailed] = useState(false);
  const [more, setMore] = useState(false);
  const meta = useMemo(() => linkLabelMeta(link), [link]);
  const host = useMemo(() => hostOf(link.url), [link.url]);
  const { ratio, imageRef } = useImageRatio(imageUrl);
  const [shownRatio, holdRef] = useShownRatio(imageUrl, ratio ?? guessImageRatio(link.url, link.source));
  const [loaded, setLoaded] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);

  const reveal = useCallback((img: HTMLImageElement) => {
    if (typeof img.decode !== 'function') return setLoaded(true);
    img.decode().then(
      () => setLoaded(true),
      () => setLoaded(true),
    );
  }, []);
  const setImage = useCallback(
    (node: HTMLImageElement | null) => {
      imageRef(node);
      if (node?.complete && node.naturalWidth > 0) setLoaded(true);
    },
    [imageRef],
  );

  const picture = imageUrl ? (
    <img
      ref={setImage}
      className={`mc-card-pic${post ? ' mc-post-pic' : ''}${loaded ? ' is-loaded' : ''}`}
      src={imageUrl}
      alt=""
      decoding="async"
      // Picture cards hold the same 28px card at a 12px inset: the picture
      // box keeps its ratio, clamped so one tall pin can’t fill a column
      style={{ aspectRatio: `1 / ${Math.min(MC_MAX_PICTURE_RATIO, Math.max(0.45, shownRatio))}` } as CSSProperties}
      onLoad={(event) => reveal(event.currentTarget)}
      onError={() => onImageError?.(link.id)}
    />
  ) : null;

  const unsaved = isUnsaved(link.save_state) ? <SaveState table="links" id={link.id} state={link.save_state} onRemove={onRemove && (() => onRemove(link))} /> : undefined;
  const hover = (
    <a
      className="mc-rb is-small"
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleBackgroundLinkClick}
      aria-label={`Open ${title} in a new tab`}
      title="Open link"
    >
      <ExternalLink aria-hidden="true" />
    </a>
  );
  const shared = {
    label,
    meta,
    itemKey: itemKey('link', link.id),
    onActivate: () => onActivate(link),
    selected,
    selectionMode,
    isNew,
    pinned,
    agent: agentOf(link),
    ariaLabel: selectionMode ? `Select ${title}` : `Open card: ${title}`,
    actions: hover,
  };

  if (post) {
    const quoted = held ? undefined : linkContentMeta(link)?.quoted;
    const long = variant === 'timeline' && !held && roughLines(text) > TIMELINE_LINES;
    return (
      <MemoryCard
        {...shared}
        kind="post"
        className={`${held ? 'is-held' : ''}${imageUrl ? ' has-pic' : ''}${more ? ' is-open' : ''}`}
        rootRef={imageUrl ? holdRef : undefined}
        title={title}
        below={unsaved}
        content={
          <>
            <AuthorLine link={link} />
            <span className="mc-post-main">
              {text ? (
                <span className="mc-post-text" dir="auto">
                  {variant === 'timeline' ? text : withoutBlankLines(text)}
                </span>
              ) : (
                <span className="mc-post-text is-waiting" aria-hidden="true" />
              )}
              {picture}
            </span>
            {long && (
              <button type="button" className="mc-post-more" aria-expanded={more} onClick={() => setMore((open) => !open)}>
                {more ? 'less' : 'more'}
              </button>
            )}
            {quoted && <QuotedPost quoted={quoted} />}
          </>
        }
      />
    );
  }

  // A page: the first of its readable text under the title (a post without words falls here too)
  const says = isXPost(link) ? '' : text;
  const rawDescription = variant === 'timeline' ? cardDescription(link) : '';
  const description = rawDescription && rawDescription !== says ? rawDescription : '';
  const top = picture ?? (
    <span className="mc-card-fav" aria-hidden="true">
      {heldPicture && !heldPictureFailed ? (
        <img className="is-picture" src={heldPicture} alt="" decoding="async" onError={() => setHeldPictureFailed(true)} />
      ) : link.favicon_url && !faviconFailed ? (
        <img src={link.favicon_url} alt="" width={28} height={28} decoding="async" onError={() => setFaviconFailed(true)} />
      ) : (
        host.slice(0, 1).toUpperCase()
      )}
    </span>
  );

  return (
    <MemoryCard
      {...shared}
      metaDate={shortDate(link.created_at)}
      kind={imageUrl ? 'picture' : 'link'}
      className={`${says || (held && !isXPost(link)) ? 'has-says' : ''}${held ? ' is-held' : ''}`}
      rootRef={imageUrl ? holdRef : undefined}
      title={title}
      below={
        <>
          {description && (
            <span className="mc-card-says is-description" dir="auto">
              {description}
            </span>
          )}
          {(says || (held && !isXPost(link))) && (
            <span className="mc-card-says" dir="auto">
              {says}
            </span>
          )}
          {unsaved}
        </>
      }
      top={top}
    />
  );
};

export const LinkMemoryCard = memo(LinkMemoryCardBase);

/* ---------- Note ---------- */

interface NoteMemoryCardProps {
  note: NoteWithTags;
  label: CardLabel;
  onActivate: (note: NoteWithTags) => void;
  selected?: boolean;
  selectionMode?: boolean;
}

/** A note: tinted from its space's colour, the title big, a short excerpt. */
const NoteMemoryCardBase = ({ note, label, onActivate, selected = false, selectionMode = false }: NoteMemoryCardProps) => {
  const title = noteDisplayTitle(note);
  const excerpt = useMemo(() => {
    const text = markdownExcerpt(note.body, 220);
    // The title is the note's first line: don't say it twice
    return text.startsWith(title) ? text.slice(title.length).trim() : text;
  }, [note.body, title]);
  return (
    <MemoryCard
      kind="note"
      title={title}
      excerpt={excerpt || undefined}
      label={label}
      meta="note"
      itemKey={itemKey('note', note.id)}
      onActivate={() => onActivate(note)}
      selected={selected}
      selectionMode={selectionMode}
      isNew={useJustSaved(note.save_state)}
      below={isUnsaved(note.save_state) ? <SaveState table="notes" id={note.id} state={note.save_state} /> : undefined}
      agent={agentOf(note)}
      ariaLabel={selectionMode ? `Select ${title}` : `Open note: ${title}`}
    />
  );
};

export const NoteMemoryCard = memo(NoteMemoryCardBase);

/* ---------- Task ---------- */

export const DueChip = ({ due, done = false }: { due: string | null | undefined; done?: boolean }) => {
  const text = dueLabel(due);
  if (!text) return null;
  const days = daysUntilDue(due);
  const late = !done && isOverdue({ is_done: done, due_date: due ?? null });
  return <span className={`mc-due${late ? ' is-late' : days === 0 && !done ? ' is-today' : ''}`}>{text}</span>;
};

interface TaskMemoryCardProps {
  task: TaskWithTags;
  label: CardLabel;
  onToggleDone: (task: TaskWithTags) => void;
  onActivate?: (task: TaskWithTags) => void;
  selected?: boolean;
  selectionMode?: boolean;
}

/** A task as a card: a big check, the title, its due chip. */
const TaskMemoryCardBase = ({
  task,
  label,
  onToggleDone,
  onActivate,
  selected = false,
  selectionMode = false,
}: TaskMemoryCardProps) => (
  <MemoryCard
    kind="task"
    title={task.title}
    label={label}
    meta="task"
    itemKey={itemKey('task', task.id)}
    onActivate={onActivate ? () => onActivate(task) : undefined}
    selected={selected}
    selectionMode={selectionMode}
    isNew={useJustSaved(task.save_state)}
    agent={agentOf(task)}
    done={task.is_done}
    ariaLabel={selectionMode ? `Select ${task.title}` : undefined}
    leading={
      <button
        type="button"
        role="checkbox"
        aria-checked={task.is_done}
        className="mc-chk is-large"
        onClick={() => onToggleDone(task)}
        aria-label={task.is_done ? `Mark “${task.title}” not done` : `Mark “${task.title}” done`}
      >
        <Check aria-hidden="true" />
      </button>
    }
    below={
      <>
        <DueChip due={task.due_date} done={task.is_done} />
        {isUnsaved(task.save_state) && <SaveState table="tasks" id={task.id} state={task.save_state} />}
      </>
    }
  />
);

export const TaskMemoryCard = memo(TaskMemoryCardBase);

/* ---------- Jot ---------- */

interface JotMemoryCardProps {
  jot: SelfMessage;
  label: CardLabel;
  onActivate?: (jot: SelfMessage) => void;
  selected?: boolean;
  selectionMode?: boolean;
}

/** A jot: full colour, the words big, the time on the label. */
const JotMemoryCardBase = ({ jot, label, onActivate, selected = false, selectionMode = false }: JotMemoryCardProps) => (
  <MemoryCard
    kind="jot"
    title={jot.body}
    label={label}
    meta={timeOf(jot.created_at)}
    itemKey={`jot:${jot.id}`}
    onActivate={onActivate ? () => onActivate(jot) : undefined}
    selected={selected}
    selectionMode={selectionMode}
    isNew={useJustSaved(jot.save_state)}
    below={isUnsaved(jot.save_state) ? <SaveState table="jots" id={jot.id} state={jot.save_state} /> : undefined}
    agent={agentOf(jot)}
  />
);

export const JotMemoryCard = memo(JotMemoryCardBase);
