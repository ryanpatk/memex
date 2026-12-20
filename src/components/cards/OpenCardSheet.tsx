import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Trash2,
  Layers,
} from 'lucide-react';
import {
  type LinkWithTag,
  cardAuthor,
  cardAvatar,
  cardDescription,
  cardPicture,
  cardText,
  contentSourceLabel,
  getLinkTitle,
  hostOf,
  isOnToRead,
  isXPost,
  linkCardTitle,
  linkContentMeta,
  relativeTime,
} from '@memex/core';
import { Avatar, Linkified } from './PostParts';
import { toggleToRead } from '../../data/toRead';
import { dateTitle, postDate, shortDate } from '../../utils/postDates';
import { useProfiles } from '../../hooks/useProfiles';
import { useSpaceColors } from '../../hooks/useSpaceColors';
import { useProfileLinkMembership } from '../../hooks/useProfileLinks';
import { cue } from '../../utils/sound';
import { consumeBackgroundTabTip } from '../../utils/deckBuilder';
import { openUrlInBackgroundTab } from '../../utils/openUrlInBackgroundTab';
import EditLinkSheet from './EditLinkSheet';
import Menu from './Menu';
import Sheet from './Sheet';
import SpacePill from './SpacePill';

/** What “Refresh preview” found: new metadata, nothing new, or no answer from the scraper. */
export type RescrapeResult = 'updated' | 'unchanged' | 'failed';

const RESCRAPE_COPY: Record<RescrapeResult, string> = {
  updated: 'Preview refreshed.',
  unchanged: 'The preview is already up to date.',
  failed: 'Couldn’t refresh the preview.',
};

interface OpenCardSheetProps {
  link: LinkWithTag | null;
  onClose: () => void;
  isPinned: boolean;
  /** The space whose top bar pins go to (Cards with one space chosen); null for the global pins. */
  pinSpaceName?: string | null;
  onTogglePin: (next: boolean) => void;
  onOpen: () => void;
  onRescrape: () => Promise<RescrapeResult>;
  onDelete: () => void;
  /** “+ Space” and the space pills: file it (the Move sheet). */
  /** Retired with the spaces interface (Milestone A); the deck row replaces it. */
  onMove?: () => void;
  /** The decks this card is in right now, each a link to the deck. */
  decks?: { id: string; name: string; color: string; to: string }[];
  /** False until the decks are known: the pills and “+ Deck” then arrive together, and nothing moves. */
  decksReady?: boolean;
  onFeedback: (message: string) => void;
  /** Add to deck… (docs/decks.md). */
  onAddToDeck?: () => void;
}

/**
 * The open card (d11, decision 4): a centred card sheet in place of the 3C
 * in-place expand. Picture on the left, then the card's space pills with
 * “+ Space”, the title big, host and saved date, the description, one
 * primary action (Open) and ••• for the rest: Copy link, Pin (or Pin in
 * <space> when Cards shows one space; the gold Pinned button's launcher),
 * Refresh preview, Edit…, Delete. It shows everything the card knows of
 * what was saved (docs/link-content.md): a post's author and whole text,
 * the post it quotes, a page's first readable text, and where the text came
 * from. That text is from the web: plain text only, its addresses tappable
 * but never opened for you. An author's avatar is never the picture. A label edge in the space's colour runs
 * along the sheet's foot.
 */
const OpenCardSheet = ({
  link: current,
  onClose,
  isPinned,
  pinSpaceName = null,
  onTogglePin,
  onOpen,
  onRescrape,
  onDelete,
  decks = [],
  decksReady = true,
  onFeedback,
  onAddToDeck,
}: OpenCardSheetProps) => {
  const { data: profiles } = useProfiles();
  const colors = useSpaceColors();
  const { data: membership } = useProfileLinkMembership();
  // The last one stays while its sheet slides away
  const [last, setLast] = useState(current);
  if (current && current !== last) setLast(current);
  const link = current ?? last;
  // On the To-Read reading list (core toRead.ts); the row updates the moment it's pressed
  const onReadingList = Boolean(link && isOnToRead(link));
  const [editing, setEditing] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const openRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    setEditing(false);
    setImageFailed(false);
  }, [link?.id]);

  const memberSpaces = useMemo(() => {
    if (!link) return [];
    const ids = new Set((membership ?? []).filter((row) => row.link_id === link.id).map((row) => row.profile_id));
    return (profiles ?? []).filter((space) => ids.has(space.id));
  }, [link, membership, profiles]);

  if (!link) return null;
  const open = current !== null;
  const host = hostOf(link.url);
  const text = cardText(link);
  const post = isXPost(link) && Boolean(text);
  const title = post ? linkCardTitle(link) : getLinkTitle(link);
  const shownPicture = cardPicture(link);
  const picture = shownPicture && !imageFailed ? shownPicture : null;
  const author = post ? cardAuthor(link) : null;
  const quoted = post ? linkContentMeta(link)?.quoted : undefined;
  const description = cardDescription(link);
  const source = link.excerpt?.trim() ? contentSourceLabel(link) : null;
  const edgeColor = decks[0]?.color ?? (memberSpaces[0] ? colors.get(memberSpaces[0].id) : undefined);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      cue('confirm');
      onFeedback('Link copied.');
    } catch {
      onFeedback('Couldn’t copy the link.');
    }
  };

  const rescrape = async () => {
    onFeedback('Refreshing preview…');
    try {
      onFeedback(RESCRAPE_COPY[await onRescrape()]);
    } catch {
      onFeedback(RESCRAPE_COPY.failed);
    }
  };

  const togglePin = () => {
    onTogglePin(!isPinned);
    onFeedback(isPinned ? 'Unpinned.' : pinSpaceName ? `Pinned in ${pinSpaceName}.` : 'Pinned.');
  };

  const openInBackground = () => {
    openUrlInBackgroundTab(link.url);
    const tip = consumeBackgroundTabTip();
    if (tip) onFeedback(tip);
  };

  return (
    <>
      <Sheet open={open && !editing} onClose={onClose} label={title} width={1120} initialFocus={openRef} className="mc-open-card">
        <div className={`mc-open${post && !picture ? ' is-text' : ''}`}>
          {picture ? (
            <img className="mc-open-pic" src={picture} alt="" onError={() => setImageFailed(true)} />
          ) : post ? null : (
            <div className="mc-open-pic is-empty" aria-hidden="true">
              {host.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="mc-open-body">
            <div className="mc-open-spaces">
              {decksReady &&
                decks.map((deck) => (
                  <SpacePill key={deck.id} name={deck.name} color={deck.color} size="xs" selected to={deck.to} ariaLabel={`In the deck ${deck.name}. Open it`} />
                ))}
              {decksReady && onAddToDeck && (
                <button type="button" className="mc-pill is-add is-xs is-plain" onClick={onAddToDeck}>
                  <Plus aria-hidden="true" width={18} height={18} /> Deck
                </button>
              )}
            </div>
            {post ? (
              <>
                {/* The words are the card: the heading names it for a screen reader */}
                <h2 className="mc-open-title is-post-title">{title}</h2>
                <div className="mc-open-by">
                  <Avatar src={cardAvatar(link)} name={author?.name ?? author?.handle ?? 'X'} size={44} />
                  <span className="mc-open-by-names">
                    <b translate="no" dir="auto">
                      {author?.name ?? (author?.handle ? `@${author.handle}` : 'A post on X')}
                    </b>
                    <span>
                      {author?.name && author.handle && <span translate="no">@{author.handle} · </span>}
                      {/* When the post was written, said as such: the card's own date is when it was saved (below) */}
                      <time dateTime={postDate(link)} title={dateTitle('Posted', postDate(link))}>
                        posted {shortDate(postDate(link))}
                      </time>
                    </span>
                  </span>
                </div>
                <p className="mc-open-text" dir="auto">
                  <Linkified text={text} />
                </p>
                {quoted && (
                  <div className="mc-open-quote">
                    <span className="mc-open-quote-by">
                      Quoted{quoted.author_name || quoted.author_handle ? ' · ' : ''}
                      <span translate="no">
                        {quoted.author_name}
                        {quoted.author_handle ? `${quoted.author_name ? ' ' : ''}@${quoted.author_handle}` : ''}
                      </span>
                    </span>
                    <span className="mc-open-quote-text" dir="auto">
                      {quoted.text}
                    </span>
                    {quoted.url && /^https?:\/\//.test(quoted.url) && (
                      <a href={quoted.url} target="_blank" rel="noopener noreferrer nofollow">
                        Open the quoted post
                      </a>
                    )}
                  </div>
                )}
                <a className="mc-open-url" href={link.url} target="_blank" rel="noopener noreferrer">
                  {link.favicon_url && <img src={link.favicon_url} alt="" width={16} height={16} referrerPolicy="no-referrer" />}
                  <span translate="no">{link.url.replace(/^https?:\/\//, '')}</span>
                  <ArrowUpRight aria-hidden="true" />
                </a>
                <p className="mc-lab">
                  <span translate="no">{host}</span> ·{' '}
                  <time dateTime={link.created_at} title={dateTitle('Saved', link.created_at)}>
                    saved {relativeTime(link.created_at)}
                  </time>
                </p>
              </>
            ) : (
              <>
                <h2 className={`mc-h1 mc-open-title${title.length > 180 ? ' is-very-long' : title.length > 80 ? ' is-long' : ''}`}>{title}</h2>
                <a className="mc-open-url" href={link.url} target="_blank" rel="noopener noreferrer">
                  {link.favicon_url && <img src={link.favicon_url} alt="" width={16} height={16} referrerPolicy="no-referrer" />}
                  <span translate="no">{link.url.replace(/^https?:\/\//, '')}</span>
                  <ArrowUpRight aria-hidden="true" />
                </a>
                <p className="mc-lab">
                  <span translate="no">{host}</span> ·{' '}
                  <time dateTime={link.created_at} title={dateTitle('Saved', link.created_at)}>
                    saved {relativeTime(link.created_at)}
                  </time>
                </p>
                {description && description !== text && <p className="mc-body mc-open-desc">{description}</p>}
                {text && (
                  <p className="mc-open-text is-page" dir="auto">
                    <Linkified text={text} />
                  </p>
                )}
              </>
            )}
            {source && <p className="mc-open-source">{source}</p>}
            <div className="mc-open-actions">
              <a
                ref={openRef}
                className="mc-btn is-primary"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onOpen()}
              >
                Open <ArrowUpRight aria-hidden="true" />
              </a>
              <button
                type="button"
                className="mc-open-pin-btn"
                aria-pressed={isPinned}
                aria-label={isPinned ? 'Pinned' : 'Pin card'}
                onClick={togglePin}
              >
                <Pin aria-hidden="true" />
                <span className="mc-swap">
                  <span aria-hidden={isPinned || undefined}>Pin card</span>
                  <span aria-hidden={!isPinned || undefined}>Pinned</span>
                </span>
              </button>
              <button
                type="button"
                className="mc-open-pin-btn hg-open-read-btn"
                aria-pressed={onReadingList}
                aria-label={onReadingList ? 'On To-Read' : 'Add to To-Read'}
                onClick={() => {
                  toggleToRead(link.id);
                  cue(onReadingList ? 'dismiss' : 'confirm');
                  onFeedback(onReadingList ? 'Taken off To-Read.' : 'Added to To-Read.');
                }}
              >
                <BookOpen aria-hidden="true" />
                <span className="mc-swap">
                  <span aria-hidden={onReadingList || undefined}>To-Read</span>
                  <span aria-hidden={!onReadingList || undefined}>On To-Read</span>
                </span>
              </button>
              <Menu
                label="Card actions"
                align="start"
                entries={[
                  { id: 'bg', label: 'Open in background', icon: <ExternalLink />, onSelect: openInBackground },
                  { id: 'copy', label: 'Copy link', icon: <Copy />, onSelect: () => void copy() },
                  {
                    id: 'pin',
                    label: pinSpaceName
                      ? isPinned
                        ? `Unpin from ${pinSpaceName}`
                        : `Pin in ${pinSpaceName}`
                      : isPinned
                        ? 'Unpin'
                        : 'Pin',
                    icon: isPinned ? <PinOff /> : <Pin />,
                    onSelect: togglePin,
                  },
                  ...(onAddToDeck ? [{ id: 'deck', label: 'Add to deck…', icon: <Layers />, onSelect: onAddToDeck }] : []),
                  { id: 'refresh', label: 'Refresh preview', icon: <RefreshCw />, onSelect: () => void rescrape() },
                  { id: 'edit', label: 'Edit…', icon: <Pencil />, onSelect: () => setEditing(true) },
                  { kind: 'separator', id: 'sep' },
                  { id: 'delete', label: 'Delete', icon: <Trash2 />, danger: true, onSelect: onDelete },
                ]}
                trigger={(props) => (
                  <button {...props} type="button" className="mc-rb" aria-label="More actions">
                    <MoreHorizontal aria-hidden="true" />
                  </button>
                )}
              />
            </div>
          </div>
        </div>
        <span className="mc-open-edge" style={edgeColor ? ({ '--c': edgeColor } as CSSProperties) : undefined} aria-hidden="true" />
      </Sheet>
      <EditLinkSheet
        open={open && editing}
        link={link}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onFeedback('Saved.');
        }}
      />
    </>
  );
};

export default OpenCardSheet;
