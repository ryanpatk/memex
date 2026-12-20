import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { Check, Pin, Sparkles } from 'lucide-react';
import { dragAttrs } from '../../utils/itemDrag';
import { dateTitle } from '../../utils/postDates';
import LabelStrip, { type CardLabel } from './LabelStrip';

export type MemoryCardKind = 'picture' | 'link' | 'post' | 'note' | 'jot' | 'task';

export interface MemoryCardProps {
  kind: MemoryCardKind;
  title: string;
  label: CardLabel;
  /** Right side of the label strip: host, “note”, “task” or a time. */
  meta?: string;
  /** Locally bundled brand icon beside the footer meta label. */
  metaIcon?: ReactNode;
  /** After the meta in densities that show it (LabelStrip). */
  metaDate?: string;
  /** When `metaDate` is when the item was saved: its ISO time (a `<time>`, “Saved …” in full as its tooltip). */
  metaDateTime?: string;
  /** `${type}:${id}`: lets the page resolve ⌘/⇧-clicks, ⌘A and drags. */
  itemKey?: string;
  /** Real destination URL for link cards: enables native Cmd/Ctrl-click and middle-click background tabs. */
  href?: string;
  onActivate?: () => void;
  selected?: boolean;
  selectionMode?: boolean;
  /** Just written: plays the card-write drop (s14). */
  isNew?: boolean;
  /** Pinned to the top of its space. */
  pinned?: boolean;
  /** Written by an agent: the client's name for the badge. */
  agent?: string | null;
  /** Above the body: the picture (picture cards) or favicon block (links). */
  top?: ReactNode;
  excerpt?: string;
  /** In place of the title line: a post's author, words and picture (the title still names the card). */
  content?: ReactNode;
  /** More classes for the root (a card holding its size, a page with words). */
  className?: string;
  /** Leading control in the body row (the task check). */
  leading?: ReactNode;
  /** Under the title (the task's due chip). */
  below?: ReactNode;
  /** Hover-revealed round buttons in the top-right corner. */
  actions?: ReactNode;
  ariaLabel?: string;
  done?: boolean;
  /** Double-click handler (e.g. inline jot editing in the Timeline). */
  onDoubleClick?: () => void;
  /** Hide the bottom label strip (used for held middle jots in a stacked thought). */
  hideLabelStrip?: boolean;
  /** Ref for the root (picture cards hold their size while on screen). */
  rootRef?: (node: HTMLElement | null) => void;
  /**
   * The preview (title, picture, words) arrived after this card was drawn
   * waiting. A hook for the e-ink settle; it does not change layout.
   */
  previewArrived?: boolean;
}

/**
 * One body for every save (s05): a 28px card, an optional 16px-inset picture,
 * a 26px title and the label strip naming its space. Text-only cards wear the
 * space's colour: jots fill with it, notes tint from it. States (s06): hover
 * lift, press, focus ring, selected ring with a tick, card-write drop.
 */
const MemoryCard = ({
  kind,
  title,
  label,
  meta,
  metaIcon,
  metaDate,
  metaDateTime,
  itemKey,
  href,
  onActivate,
  selected = false,
  selectionMode = false,
  isNew = false,
  pinned = false,
  agent,
  top,
  excerpt,
  content,
  className,
  leading,
  below,
  actions,
  ariaLabel,
  done = false,
  onDoubleClick,
  hideLabelStrip = false,
  rootRef,
  previewArrived = false,
}: MemoryCardProps) => {
  const interactive = typeof onActivate === 'function';

  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (!interactive) return;
    if ((event.target as HTMLElement).closest('button, a, input')) return;
    onActivate();
  };

  const handleLinkClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (!interactive) return;
    event.preventDefault();
    onActivate();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!interactive || event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate();
    }
  };

  const textKind = kind === 'note' || kind === 'jot';
  const classes = [
    'mc-card',
    `is-${kind}`,
    kind === 'link' ? 'is-plain' : '',
    textKind && !label.name ? 'is-unfiled-card' : '',
    selected ? 'is-selected' : '',
    isNew ? 'is-new' : '',
    done ? 'is-done' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      ref={rootRef}
      className={classes}
      style={label.color ? ({ '--c': label.color } as CSSProperties) : undefined}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-pressed={interactive && selectionMode ? selected : undefined}
      aria-label={ariaLabel}
      data-item-key={itemKey}
      {...(previewArrived ? { 'data-preview-arrived': 'true' } : {})}
      {...(itemKey ? dragAttrs(itemKey, title) : {})}
      onClick={handleClick}
      onDoubleClick={onDoubleClick}
      onKeyDown={handleKeyDown}
    >
      {pinned && (
        <span className="mc-pin" aria-label="Pinned" role="img">
          <Pin aria-hidden="true" />
        </span>
      )}
      {top}
      {kind === 'task' ? (
        <div className="mc-card-task">
          {leading}
          <div>
            {agent && <AgentBadge name={agent} />}
            <p className="mc-card-title">{title}</p>
            {below}
          </div>
        </div>
      ) : (
        <div className="mc-card-body">
          {agent && textKind && <AgentBadge name={agent} />}
          {content ??
            (href ? (
              <a className="mc-card-link" href={href} target="_blank" rel="noopener noreferrer" onClick={handleLinkClick}>
                <p className="mc-card-title">{title}</p>
              </a>
            ) : (
              <p className="mc-card-title">{title}</p>
            ))}
          {excerpt && <p className="mc-card-excerpt">{excerpt}</p>}
          {below}
        </div>
      )}
      {agent && !textKind && kind !== 'task' && <AgentBadge name={agent} />}
      {!hideLabelStrip && <LabelStrip label={label} meta={meta} metaIcon={metaIcon} date={metaDate} dateTime={metaDateTime} dateTitle={metaDateTime ? dateTitle('Saved', metaDateTime) : undefined} />}
      {selectionMode ? (
        <span className={`mc-tick${selected ? '' : ' is-off'}`} aria-hidden="true">
          <Check />
        </span>
      ) : (
        actions && <div className="mc-card-hover">{actions}</div>
      )}
    </article>
  );
};

export const AgentBadge = ({ name }: { name: string }) => (
  <span className="mc-agent" title={`Written by ${name}`}>
    <Sparkles aria-hidden="true" width={16} height={16} />
    <span translate="no">{name}</span>
  </span>
);

export default MemoryCard;
