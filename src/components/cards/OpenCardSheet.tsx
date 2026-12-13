import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowUpRight,
  Copy,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Trash2,
  Layers,
} from 'lucide-react';
import { type LinkWithTag, getLinkTitle, hostOf, relativeTime } from '@memex/core';
import { useProfiles } from '../../hooks/useProfiles';
import { useSpaceColors } from '../../hooks/useSpaceColors';
import { useProfileLinkMembership } from '../../hooks/useProfileLinks';
import { cue } from '../../utils/sound';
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
 * Refresh preview, Edit…, Delete. A label edge in the space's colour runs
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
  const title = getLinkTitle(link);
  const host = hostOf(link.url);
  const picture = link.preview_image_url && !imageFailed ? link.preview_image_url : null;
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

  return (
    <>
      <Sheet open={open && !editing} onClose={onClose} label={title} width={1120} initialFocus={openRef} className="mc-open-card">
        <div className="mc-open">
          {picture ? (
            <img className="mc-open-pic" src={picture} alt="" onError={() => setImageFailed(true)} />
          ) : (
            <div className="mc-open-pic is-empty" aria-hidden="true">
              {host.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="mc-open-body">
            <div className="mc-open-spaces">
              {decks.map((deck) => (
                <SpacePill key={deck.id} name={deck.name} color={deck.color} size="xs" selected to={deck.to} ariaLabel={`In the deck ${deck.name}. Open it`} />
              ))}
              {onAddToDeck && (
                <button type="button" className="mc-pill is-add is-xs is-plain" onClick={onAddToDeck}>
                  <Plus aria-hidden="true" width={18} height={18} /> Deck
                </button>
              )}
            </div>
            <h2 className={`mc-h1 mc-open-title${title.length > 180 ? ' is-very-long' : title.length > 80 ? ' is-long' : ''}`}>{title}</h2>
            <p className="mc-lab">
              <span translate="no">{host}</span> · saved {relativeTime(link.created_at)}
            </p>
            {link.description && <p className="mc-body mc-open-desc">{link.description}</p>}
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
              <Menu
                label="Card actions"
                align="start"
                entries={[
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
