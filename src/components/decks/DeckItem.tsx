import { memo, useState, type CSSProperties, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { cardPicture, getHostname, relativeTime, type Deck, type LinkWithTag } from '@memex/core';
import { ITEM_DRAG_TYPE, parseDragKeys } from '../../utils/itemDrag';

interface DeckItemProps {
  deck: Deck;
  count: number;
  /** Its links in order: the first few show as icons */
  links: LinkWithTag[];
  /** `Follows “ramen”`, or nothing for a hand-picked deck */
  follows: string | null;
  color: string;
  current: boolean;
  href: string;
  onAdd: (deck: Deck, linkIds: string[]) => void;
}

const SHOWN_ICONS = 5;

/**
 * One deck in the list, as a small memory card: its name, the first few
 * links' icons, and the label strip in the deck's colour saying what it
 * follows. A link to its page, and a place to drop cards.
 */
export const DeckItem = memo(({ deck, count, links, follows, color, current, href, onAdd }: DeckItemProps) => {
  const [over, setOver] = useState(false);
  const accepts = (event: DragEvent) => event.dataTransfer.types.includes(ITEM_DRAG_TYPE);
  const covers = links
    .map((link) => ({ id: link.id, pic: cardPicture(link) }))
    .filter((item): item is { id: string; pic: string } => Boolean(item.pic))
    .slice(0, 3);
  return (
    <li
      className={`mc-deck-item${current ? ' is-on' : ''}${over ? ' is-drop' : ''}`}
      style={{ '--c': color } as CSSProperties}
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        if (!accepts(event)) return;
        event.preventDefault();
        const ids = parseDragKeys(event.dataTransfer.getData(ITEM_DRAG_TYPE))
          .filter((key) => key.startsWith('link:'))
          .map((key) => key.slice(5));
        onAdd(deck, ids);
      }}
    >
      <Link to={href} className="mc-deck-item-link" aria-current={current ? 'page' : undefined}>
        <span className="mc-deck-item-body">
          {covers.length > 0 && (
            <span className="mc-deck-fan" aria-hidden="true">
              {covers.map(({ id, pic }) => (
                <img key={id} src={pic} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} />
              ))}
            </span>
          )}
          <span className="mc-deck-item-name">{deck.name}</span>
          {covers.length === 0 && (
            <span className="mc-deck-item-favs" aria-hidden="true">
              {links.slice(0, SHOWN_ICONS).map((link) => (
                <span key={link.id} className="mc-deck-item-fav">
                  {link.favicon_url ? <img src={link.favicon_url} alt="" width={16} height={16} loading="lazy" referrerPolicy="no-referrer" /> : getHostname(link.url).charAt(0).toUpperCase()}
                </span>
              ))}
              {links.length > SHOWN_ICONS && <span className="mc-deck-item-more">+{links.length - SHOWN_ICONS}</span>}
              {count === 0 && <span className="mc-deck-item-more">{follows ? 'Nothing matches yet' : 'No cards yet'}</span>}
            </span>
          )}
        </span>
        <span className="mc-lb">
          <span>{follows ?? 'Hand-picked'}</span>
          <i>
            {count} card{count === 1 ? '' : 's'}
            {deck.last_opened_at ? ` · ${relativeTime(deck.last_opened_at)}` : ''}
          </i>
        </span>
      </Link>
    </li>
  );
});

DeckItem.displayName = 'DeckItem';

export default DeckItem;
