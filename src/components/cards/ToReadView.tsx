import { BookOpen, Check, Copy, ExternalLink, FileText, X } from 'lucide-react';
import {
  DENSITIES,
  DENSITY_LABELS,
  cardDescription,
  cardText,
  getHostname,
  getLinkTitle,
  linksAsMarkdown,
  linksAsText,
  openableUrl,
  postTitle,
  relativeTime,
  type Density,
  type LinkWithTag,
} from '@memex/core';
import { openAll, openOne } from '../../utils/openAll';
import { useEinkRefresh } from '../../utils/einkMotion';
import { ToggleGroup } from './Controls';

interface ToReadViewProps {
  links: LinkWithTag[];
  totalCount: number;
  filtering: boolean;
  density: Density;
  onDensity: (next: Density) => void;
  onMarkRead: (link: LinkWithTag) => void;
  onOpenCard: (link: LinkWithTag) => void;
  onClose: () => void;
  flash: (message: string) => void;
}

/**
 * Internal Share-style To-Read reading list inspired directly by SharedDeckPage:
 * clean numbered reading rows, instant mark-read (with Undo), Open N tabs,
 * Copy links / Markdown, and Cozy / Compact / Dense density switching with
 * Hypergarden E-Ink refresh choreography.
 */
const ToReadView = ({
  links,
  totalCount,
  filtering,
  density,
  onDensity,
  onMarkRead,
  onOpenCard,
  onClose,
  flash,
}: ToReadViewProps) => {
  const n = links.length;
  const densityRefreshing = useEinkRefresh(`${density}:${n}`);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${what}.`);
    } catch {
      flash('Couldn’t copy. Your browser didn’t allow it.');
    }
  };

  return (
    <section className="hg-toread-wrap hg-eink-enter" aria-labelledby="hg-toread-heading">
      <div
        className={`hg-toread-sheet mc-density-${density}${density !== 'cozy' ? ' is-work' : ''}`}
        data-eink-refresh={densityRefreshing ? 'true' : undefined}
      >
        <header className="hg-toread-head">
          <div className="hg-toread-titles">
            <p className="hg-toread-kicker">
              <span className="hg-toread-badge">
                {n} {n === 1 ? 'link' : 'links'}
              </span>
              <span>{filtering && totalCount !== n ? `Filtered from ${totalCount} in queue` : 'Reading queue'}</span>
            </p>
            <h1 id="hg-toread-heading" className="hg-toread-title">
              To-Read
            </h1>
            <p className="hg-toread-sub">
              A quiet, ordered queue for links worth sitting down with. Check them off as you finish.
            </p>
          </div>
          <div className="hg-toread-controls">
            <ToggleGroup<Density>
              label="Reading list density"
              value={density}
              options={DENSITIES.map((value) => ({ value, label: DENSITY_LABELS[value] }))}
              onChange={onDensity}
            />
            <button
              type="button"
              className="mc-btn is-primary"
              disabled={n === 0}
              onClick={() => openAll(links, { name: 'To-Read', say: flash })}
            >
              <ExternalLink aria-hidden="true" />
              Open {n} tab{n === 1 ? '' : 's'}
            </button>
            <button
              type="button"
              className="mc-btn"
              disabled={n === 0}
              onClick={() => void copy(linksAsText(links), `${n} link${n === 1 ? '' : 's'}`)}
            >
              <Copy aria-hidden="true" />
              Copy links
            </button>
            <button
              type="button"
              className="mc-btn is-quiet"
              disabled={n === 0}
              onClick={() => void copy(linksAsMarkdown(links), 'as Markdown')}
            >
              Markdown
            </button>
            <button type="button" className="mc-rb" onClick={onClose} aria-label="Back to Everything" title="Back to Everything">
              <X aria-hidden="true" />
            </button>
          </div>
        </header>

        {n === 0 ? (
          <div className="hg-toread-empty">
            <span className="mc-slot" aria-hidden="true">
              <BookOpen />
            </span>
            <h2 className="mc-h2">{filtering ? 'No queued links match this filter' : 'Your reading queue is clear'}</h2>
            <p>
              {filtering
                ? 'Clear your search to see everything waiting in To-Read.'
                : 'Open any card’s menu or details sheet and choose “Add to To-Read” to stage it here.'}
            </p>
            <button type="button" className="mc-btn is-primary" onClick={onClose}>
              Back to Everything
            </button>
          </div>
        ) : (
          <ol className="hg-toread-rows" aria-label="Links queued to read, in order">
            {links.map((link, index) => {
              const title = postTitle(link) ?? getLinkTitle(link);
              const host = getHostname(link.url);
              const safe = openableUrl(link.url);
              const excerpt = density === 'cozy' ? cardText(link) || cardDescription(link) : '';
              const num = String(index + 1).padStart(2, '0');
              return (
                <li key={link.id} className="hg-toread-row">
                  <a
                    className="hg-toread-link"
                    href={safe ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    onClick={(event) => {
                      if (!safe) return event.preventDefault();
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                      event.preventDefault();
                      if (!openOne(safe)) window.location.assign(safe);
                    }}
                  >
                    <span className="hg-toread-index" aria-hidden="true">
                      {num}
                    </span>
                    <span className="hg-toread-fav" aria-hidden="true">
                      {link.favicon_url ? (
                        <img src={link.favicon_url} alt="" width={16} height={16} loading="lazy" referrerPolicy="no-referrer" />
                      ) : (
                        host.charAt(0).toUpperCase()
                      )}
                    </span>
                    <span className="hg-toread-text">
                      <span className="hg-toread-row-title">{title}</span>
                      {excerpt && <span className="hg-toread-excerpt">{excerpt}</span>}
                      <span className="hg-toread-meta" translate="no">
                        {host} · {relativeTime(link.created_at)}
                      </span>
                    </span>
                  </a>
                  <span className="hg-toread-row-actions">
                    <button
                      type="button"
                      className="mc-rb is-small"
                      aria-label={`Card details for ${title}`}
                      title="Open card details"
                      onClick={() => onOpenCard(link)}
                    >
                      <FileText aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="hg-toread-check"
                      aria-label={`Mark “${title}” as read`}
                      title="Mark as read"
                      onClick={() => onMarkRead(link)}
                    >
                      <Check aria-hidden="true" />
                      <span>Read</span>
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
};

export default ToReadView;
