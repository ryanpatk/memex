import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { BookOpen, BookmarkCheck, Check, Copy, ExternalLink, Layers, MoreHorizontal, Plus } from 'lucide-react';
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
  isToRead,
  isXPost,
  linkContentMeta,
  openableUrl,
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
import { handleBackgroundLinkClick, openUrlInBackgroundTab } from '../../utils/openUrlInBackgroundTab';
import SaveState from './SaveState';
import { isUnsaved } from '../../utils/saveState';
import MemoryCard from './MemoryCard';
import Menu from './Menu';
import { linkLabelMeta } from './cardMeta';
import type { CardLabel } from './LabelStrip';
import { SiteIcon } from './SiteIcons';
import { siteBrandOf } from './siteBrand';
import { AuthorLine, QuotedPost } from './PostParts';
import { shortDate } from '../../utils/postDates';

const agentOf = (row: { captured_by?: string | null; captured_client?: string | null }) =>
  row.captured_by === 'agent' ? row.captured_client || 'Agent' : null;

const timeOf = (iso: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** URLs whose image has already decoded once this session: never replay the fade-in. */
const loadedImageUrls = new Set<string>();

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
  /** Building-deck mode: whether this link is already in the active deck, and one-click toggle. */
  inBuilderDeck?: boolean;
  onToggleBuilderDeck?: (link: LinkWithTag) => void;
  /** Quick “Add to deck…” from the card menu. */
  onAddToDeck?: (link: LinkWithTag, anchor: HTMLElement | null) => void;
  /** Quick “Add to To-Read” / “Remove from To-Read” toggle from the card menu. */
  onToggleToRead?: (link: LinkWithTag) => void;
  /** Called after “Open in background” from the card menu (shows the one-time tip). */
  onBackgroundOpen?: (link: LinkWithTag) => void;
  /** Called after “Copy link” from the card menu. */
  onCopyLink?: (link: LinkWithTag) => void;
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
  inBuilderDeck = false,
  onToggleBuilderDeck,
  onAddToDeck,
  onToggleToRead,
  onBackgroundOpen,
  onCopyLink,
}: LinkMemoryCardProps) => {
  const queuedToRead = isToRead(link);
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
  const siteBrand = useMemo(() => siteBrandOf(link), [link]);
  const host = useMemo(() => hostOf(link.url), [link.url]);
  const { ratio, imageRef } = useImageRatio(imageUrl);
  const [shownRatio, holdRef] = useShownRatio(imageUrl, ratio ?? guessImageRatio(link.url, link.source));
  const [loadedUrl, setLoadedUrl] = useState<string | null>(() =>
    imageUrl && loadedImageUrls.has(imageUrl) ? imageUrl : null,
  );
  const loaded = Boolean(imageUrl && (loadedUrl === imageUrl || loadedImageUrls.has(imageUrl)));
  const [faviconFailed, setFaviconFailed] = useState(false);

  const reveal = useCallback(
    (img: HTMLImageElement) => {
      const done = () => {
        if (imageUrl) {
          loadedImageUrls.add(imageUrl);
          setLoadedUrl(imageUrl);
        }
      };
      if (typeof img.decode !== 'function') return done();
      img.decode().then(done, done);
    },
    [imageUrl],
  );
  const setImage = useCallback(
    (node: HTMLImageElement | null) => {
      imageRef(node);
      if (node?.complete && node.naturalWidth > 0 && imageUrl) {
        loadedImageUrls.add(imageUrl);
        setLoadedUrl(imageUrl);
      }
    },
    [imageRef, imageUrl],
  );

  const safeHref = openableUrl(link.url) ? link.url : undefined;
  const pictureAspect = `1 / ${Math.min(MC_MAX_PICTURE_RATIO, Math.max(0.4, shownRatio))}`;
  // Wrap the <img> with a transparent pointer shield so hover-zoom browser
  // extensions listening for mouseover on <img> never steal the cursor during drags.
  const picture = imageUrl ? (
    <span className={`mc-card-pic-wrap${post ? ' mc-post-pic' : ''}`} style={{ aspectRatio: pictureAspect } as CSSProperties}>
      <img
        ref={setImage}
        className={`mc-card-pic${post ? ' mc-post-pic' : ''}${loaded ? ' is-loaded' : ''}`}
        src={imageUrl}
        alt={title}
        draggable={false}
        decoding="async"
        onLoad={(event) => reveal(event.currentTarget)}
        onError={() => onImageError?.(link.id)}
      />
      <span className="mc-card-pic-shield" aria-hidden="true" />
    </span>
  ) : null;

  const handlePostTextLinkClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onActivate(link);
  };

  const unsaved = isUnsaved(link.save_state) ? <SaveState table="links" id={link.id} state={link.save_state} onRemove={onRemove && (() => onRemove(link))} /> : undefined;
  const hover = (
    <>
      {onToggleBuilderDeck && (
        <button
          type="button"
          className={`mc-rb is-small mc-card-build-btn${inBuilderDeck ? ' is-in' : ''}`}
          aria-pressed={inBuilderDeck}
          aria-label={inBuilderDeck ? `Remove ${title} from active deck` : `Add ${title} to active deck`}
          title={inBuilderDeck ? 'In active deck (click to remove)' : 'Add to active deck'}
          onClick={(event) => {
            event.stopPropagation();
            onToggleBuilderDeck(link);
          }}
        >
          {inBuilderDeck ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
        </button>
      )}
      {safeHref && (
        <a
          className="mc-rb is-small"
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleBackgroundLinkClick}
          aria-label={`Open ${title} in a new tab`}
          title="Open link"
        >
          <ExternalLink aria-hidden="true" />
        </a>
      )}
      {safeHref && (
        <Menu
          label="Card actions"
          align="end"
          entries={[
            {
              id: 'open-bg',
              label: 'Open in background',
              icon: <ExternalLink />,
              onSelect: () => {
                openUrlInBackgroundTab(safeHref);
                onBackgroundOpen?.(link);
              },
            },
            ...(onAddToDeck
              ? [
                  {
                    id: 'add-deck',
                    label: 'Add to deck…',
                    icon: <Layers />,
                    onSelect: () => onAddToDeck(link, null),
                  },
                ]
              : []),
            ...(onToggleToRead
              ? [
                  {
                    id: 'to-read',
                    label: queuedToRead ? 'Remove from To-Read' : 'Add to To-Read',
                    icon: queuedToRead ? <BookmarkCheck /> : <BookOpen />,
                    onSelect: () => onToggleToRead(link),
                  },
                ]
              : []),
            {
              id: 'copy',
              label: 'Copy link',
              icon: <Copy />,
              onSelect: () => {
                if (onCopyLink) onCopyLink(link);
                else void navigator.clipboard?.writeText(safeHref).catch(() => {});
              },
            },
          ]}
          trigger={(triggerProps) => (
            <button
              {...triggerProps}
              type="button"
              className="mc-rb is-small"
              aria-label={`More actions for ${title}`}
              title="Card actions"
              onClick={(event) => {
                event.stopPropagation();
                triggerProps.onClick();
              }}
            >
              <MoreHorizontal aria-hidden="true" />
            </button>
          )}
        />
      )}
    </>
  );
  const shared = {
    label,
    meta: siteBrand ? undefined : meta,
    metaIcon: siteBrand ? <SiteIcon brand={siteBrand} /> : undefined,
    itemKey: itemKey('link', link.id),
    href: safeHref,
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
    const postTextNode = text ? (
      <span className="mc-post-text" dir="auto">
        {variant === 'timeline' ? text : withoutBlankLines(text)}
      </span>
    ) : (
      <span className="mc-post-text is-waiting" aria-hidden="true" />
    );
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
              {safeHref ? (
                <a className="mc-card-link" href={safeHref} target="_blank" rel="noopener noreferrer" onClick={handlePostTextLinkClick}>
                  {postTextNode}
                </a>
              ) : (
                postTextNode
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
  /** Optional time-of-day stamp in the Timeline footer strip. */
  metaDate?: string;
  /** Skip setting data-item-key when wrapped by an outer EntryShell that already carries it. */
  omitItemKey?: boolean;
}

/** A task as a card: a big check, the title, its due chip. */
const TaskMemoryCardBase = ({
  task,
  label,
  onToggleDone,
  onActivate,
  selected = false,
  selectionMode = false,
  metaDate,
  omitItemKey = false,
}: TaskMemoryCardProps) => (
  <MemoryCard
    kind="task"
    title={task.title}
    label={label}
    meta="task"
    metaDate={metaDate}
    itemKey={omitItemKey ? undefined : itemKey('task', task.id)}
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
  onDoubleClick?: () => void;
  actions?: ReactNode;
  className?: string;
  hideLabelStrip?: boolean;
  omitItemKey?: boolean;
  selected?: boolean;
  selectionMode?: boolean;
}

/** A jot: neutral paper card, the words big, the time on the shared label strip. */
const JotMemoryCardBase = ({
  jot,
  label,
  onActivate,
  onDoubleClick,
  actions,
  className,
  hideLabelStrip = false,
  omitItemKey = false,
  selected = false,
  selectionMode = false,
}: JotMemoryCardProps) => (
  <MemoryCard
    kind="jot"
    className={className}
    title={jot.body}
    label={label}
    meta={timeOf(jot.created_at)}
    itemKey={omitItemKey ? undefined : `jot:${jot.id}`}
    onActivate={onActivate ? () => onActivate(jot) : undefined}
    onDoubleClick={onDoubleClick}
    actions={actions}
    hideLabelStrip={hideLabelStrip}
    selected={selected}
    selectionMode={selectionMode}
    isNew={useJustSaved(jot.save_state)}
    below={isUnsaved(jot.save_state) ? <SaveState table="jots" id={jot.id} state={jot.save_state} /> : undefined}
    agent={agentOf(jot)}
  />
);

export const JotMemoryCard = memo(JotMemoryCardBase);
