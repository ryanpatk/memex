import { useMemo, useRef, type MouseEvent } from 'react';
import { BookOpen, Check, RotateCcw, X } from 'lucide-react';
import {
  DENSITIES,
  DENSITY_LABELS,
  deckLinkTitle,
  getHostname,
  itemKey,
  linksAsMarkdown,
  linksAsText,
  openableUrl,
  readItems,
  toReadItems,
  toReadSnapshot,
  type Density,
  type LinkWithTag,
} from '@memex/core';
import { markLinkRead, markLinkUnread, removeFromRead, restoreToRead } from '../../data/toRead';
import { openAll, openOne } from '../../utils/openAll';
import { dragAttrs } from '../../utils/itemDrag';
import { setDeviceDensity } from '../../utils/density';
import { cue } from '../../utils/sound';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import { ToggleGroup } from '../cards/Controls';
import { useScrollRailRows, type RailOrder } from '../cards/scrollRailFeed';

interface ToReadViewProps {
  /** The links the search and chips show: the reading list is the ones on it. */
  links: readonly LinkWithTag[];
  /** How many links are on the list before the search (useToRead), to tell “nothing on the list” from “nothing matches”. */
  allCount: number;
  searching: boolean;
  density: Density;
  /** Opens a link's card sheet (its details, decks, pin). */
  onDetails: (link: LinkWithTag) => void;
  flash: (message: string, action?: ToastAction | ToastAction[]) => void;
  dismiss: () => void;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * To-Read (design/hypergarden/README.md → To-Read): the signed-in reading
 * list, drawn as a shared deck is (SharedDeckPage: `mc-deck-head`, numbered
 * `mc-deck-rows`, Open tabs, Copy links, density), in Everything's canvas
 * when `?show=read`. A link is on it while `to_read_at` is set and `read_at`
 * isn't (core toRead.ts, docs/to-read.md), oldest addition first; marking it
 * read keeps it below, under Read, until it is taken off. Every change is
 * instant (data/toRead.ts), and each puts both fields back on Undo.
 */
const ToReadView = ({ links, allCount, searching, density, onDetails, flash, dismiss }: ToReadViewProps) => {
  const unread = useMemo(() => toReadItems(links), [links]);
  const read = useMemo(() => readItems(links), [links]);
  const n = unread.length;
  const work = density !== 'cozy';

  // The scroll rail (ScrollRail) down a long list: where you are only, since
  // the list runs by when each was added and its Read part by when each was
  // read, no one date to label it by
  const sectionRef = useRef<HTMLElement>(null);
  const railOrder = useMemo<RailOrder>(() => ({ count: unread.length + read.length, dateAt: null }), [read.length, unread.length]);
  useScrollRailRows(sectionRef, '.mc-deck-row', railOrder);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${what}.`);
    } catch {
      flash('Couldn’t copy. Your browser didn’t allow it.');
    }
  };

  const undo = (link: LinkWithTag) => {
    const before = toReadSnapshot(link);
    return {
      label: 'Undo',
      onClick: () => {
        restoreToRead(link.id, before);
        dismiss();
      },
    };
  };

  const markRead = (link: LinkWithTag, next: boolean) => {
    const action = undo(link);
    if (next) markLinkRead(link.id);
    else markLinkUnread(link.id);
    cue(next ? 'confirm' : 'move');
    flash(next ? 'Marked read.' : 'Back on the list.', action);
  };

  const takeOff = (link: LinkWithTag) => {
    const action = undo(link);
    removeFromRead(link.id);
    cue('dismiss');
    flash('Taken off To-Read. It stays in Everything.', action);
  };

  const open = (event: MouseEvent<HTMLAnchorElement>, link: LinkWithTag) => {
    const safe = openableUrl(link.url);
    // Only http(s) ever opens; anything else does nothing
    if (!safe) return event.preventDefault();
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    if (!openOne(safe)) window.location.assign(safe);
  };

  const row = (link: LinkWithTag, index: number, isRead: boolean) => {
    const title = deckLinkTitle(link);
    const host = getHostname(link.url);
    const key = itemKey('link', link.id);
    return (
      <li key={link.id} className={`mc-deck-row hg-read-row${isRead ? ' is-read' : ''}`} data-item-key={key} {...dragAttrs(key, title)}>
        <a className="mc-deck-row-link" href={openableUrl(link.url) ?? undefined} target="_blank" rel="noopener noreferrer" onClick={(event) => open(event, link)}>
          <span className="mc-deck-n" aria-hidden="true">
            {index + 1}
          </span>
          <span className="mc-deck-fav" aria-hidden="true">
            {link.favicon_url ? <img src={link.favicon_url} alt="" width={20} height={20} loading="lazy" referrerPolicy="no-referrer" /> : host.charAt(0).toUpperCase()}
          </span>
          <span className="mc-deck-text">
            <span className="mc-deck-title">{title}</span>
            <span className="mc-deck-host" translate="no">
              {host}
            </span>
          </span>
        </a>
        <span className="hg-read-actions">
          <button type="button" className="mc-btn is-small is-quiet hg-read-details" onClick={() => onDetails(link)} aria-label={`Details for ${title}`}>
            Details
          </button>
          <button
            type="button"
            className={`mc-rb hg-read-mark${isRead ? ' is-on' : ''}`}
            aria-pressed={isRead}
            aria-label={isRead ? `Mark “${title}” unread` : `Mark “${title}” read`}
            title={isRead ? 'Mark unread' : 'Mark read'}
            onClick={() => markRead(link, !isRead)}
          >
            {isRead ? <RotateCcw aria-hidden="true" /> : <Check aria-hidden="true" />}
          </button>
          <button type="button" className="mc-rb hg-read-remove" aria-label={`Take “${title}” off To-Read`} title="Take off To-Read" onClick={() => takeOff(link)}>
            <X aria-hidden="true" />
          </button>
        </span>
      </li>
    );
  };

  const empty = n === 0 && read.length === 0;

  return (
    <section ref={sectionRef} className={`mc-deck hg-to-read hg-eink hg-eink-dither mc-density-${density}${work ? ' is-work' : ''}`} aria-labelledby="hg-to-read-title">
      <header className="mc-deck-head">
        <div className="mc-deck-titles">
          <p className="mc-lab mc-shared-kicker">
            <span className="mc-shared-count-badge">{plural(n, 'to read', 'to read')}</span>
            <span>{read.length ? `${read.length} read` : 'Your reading list'}</span>
          </p>
          <h2 id="hg-to-read-title" className="mc-deck-name">
            To-Read
          </h2>
        </div>
        <div className="mc-deck-actions">
          <button type="button" className="mc-btn is-primary mc-deck-open" disabled={n === 0} onClick={() => openAll(unread, { name: 'To-Read', say: flash })}>
            Open {plural(n, 'tab')}
          </button>
          <button type="button" className="mc-btn" disabled={n === 0} onClick={() => void copy(linksAsText(unread), plural(n, 'link'))}>
            Copy links
          </button>
          <button type="button" className="mc-btn is-quiet" disabled={n === 0} onClick={() => void copy(linksAsMarkdown(unread), 'as Markdown')}>
            Copy as Markdown
          </button>
          <ToggleGroup<Density> label="Density" value={density} options={DENSITIES.map((value) => ({ value, label: DENSITY_LABELS[value] }))} onChange={setDeviceDensity} />
        </div>
      </header>
      {empty ? (
        <div className="hg-read-empty">
          <BookOpen aria-hidden="true" />
          {searching && allCount > 0 ? (
            <p className="mc-body">Nothing on your reading list matches this search.</p>
          ) : (
            <p className="mc-body">
              Nothing to read yet. Open any link’s card and press <b>To-Read</b>, or select cards and add them all at once.
            </p>
          )}
        </div>
      ) : (
        <>
          {n === 0 ? (
            <p className="mc-body mc-deck-empty">All read. What you’ve read stays below until you take it off.</p>
          ) : (
            <ol className="mc-deck-rows" aria-label="To read, oldest addition first">
              {unread.map((link, index) => row(link, index, false))}
            </ol>
          )}
          {read.length > 0 && (
            <>
              <h3 className="mc-lab hg-read-sec">Read · {read.length}</h3>
              <ol className="mc-deck-rows hg-read-done" aria-label="Read">
                {read.map((link, index) => row(link, index, true))}
              </ol>
            </>
          )}
        </>
      )}
    </section>
  );
};

/** Rows the placeholder holds: few enough to fit any screen, so no scrollbar comes and goes. */
const SKELETON_ROWS = 3;

/**
 * Loading: the reading list's own panel (the same section, header and row
 * classes, so the same margins and heights) with grey rows, until the links
 * are in. The generic rows placeholder sat 8px higher (the panel's top margin
 * collapses through the canvas) and ran past the screen, so a scrollbar came
 * and went when the list arrived.
 */
export const ToReadSkeleton = ({ density }: { density: Density }) => (
  <section
    className={`mc-deck hg-to-read is-loading mc-density-${density}${density !== 'cozy' ? ' is-work' : ''}`}
    role="status"
    aria-label="Loading your reading list…"
  >
    <header className="mc-deck-head" aria-hidden="true" inert>
      <div className="mc-deck-titles">
        <p className="mc-lab mc-shared-kicker">
          <span className="mc-shared-count-badge" style={{ visibility: 'hidden' }}>
            0 to read
          </span>
          <span>Your reading list</span>
        </p>
        <h2 className="mc-deck-name">To-Read</h2>
      </div>
      <div className="mc-deck-actions">
        <button type="button" className="mc-btn is-primary mc-deck-open" disabled>
          Open 0 tabs
        </button>
        <button type="button" className="mc-btn" disabled>
          Copy links
        </button>
        <button type="button" className="mc-btn is-quiet" disabled>
          Copy as Markdown
        </button>
        <ToggleGroup<Density> label="Density" value={density} options={DENSITIES.map((value) => ({ value, label: DENSITY_LABELS[value] }))} onChange={() => {}} />
      </div>
    </header>
    <ol className="mc-deck-rows" aria-hidden="true">
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <li key={i} className="mc-deck-row hg-read-row">
          <span className="mc-deck-row-link">
            <span className="mc-deck-n">{i + 1}</span>
            <span className="mc-deck-fav" />
            <span className="mc-deck-text">
              <span className="mc-deck-title">
                <span className="mc-sk" style={{ display: 'inline-block', width: `${[46, 62, 38][i % 3]}%`, height: '0.9em', verticalAlign: 'middle' }} />
              </span>
              <span className="mc-deck-host">
                <span className="mc-sk" style={{ display: 'inline-block', width: '7em', height: '0.9em', verticalAlign: 'middle' }} />
              </span>
            </span>
          </span>
        </li>
      ))}
    </ol>
  </section>
);

export default ToReadView;
