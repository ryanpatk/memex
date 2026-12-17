import { useEffect, useMemo } from 'react';
import { Check } from 'lucide-react';
import { getHostname, getLinkTitle, isToRead, linksAsMarkdown, linksAsText, openableUrl, readingLists } from '@memex/core';
import { useAllLinks } from '../hooks/useLinks';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { updateLink } from '../data/writes';
import { useDeviceDensity, setDeviceDensity } from '../utils/density';
import { openAll } from '../utils/openAll';
import DensityButton from '../components/decks/DensityButton';
import FeedbackToast from '../components/ui/FeedbackToast';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function ReadingPage() {
  const { data, isPending, isError } = useAllLinks();
  const links = useMemo(() => (data ?? []).filter(isToRead)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)), [data]);
  const density = useDeviceDensity();
  const { toast, flash, handleAnimationEnd } = useFeedbackToast();
  useEffect(() => { document.title = 'To-Read · Hypergarden'; }, []);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash('Copied to clipboard');
    } catch {
      flash('Your browser blocked copying.');
    }
  }

  return (
    <main className={`mc-deck hg-reading mc-density-${density}`} aria-busy={isPending}>
      <header className="mc-deck-head">
        <h1 className="mc-deck-name">To-Read <small>{data && links.length}</small></h1>
        <div className="mc-deck-actions">
          <button className="mc-btn is-primary" disabled={!links.length} onClick={() => openAll(links, { name: 'To-Read', say: flash })}>Open tabs</button>
          <button className="mc-btn" disabled={!links.length} onClick={() => void copy(linksAsText(links))}>Copy links</button>
          <button className="mc-btn is-quiet" disabled={!links.length} onClick={() => void copy(linksAsMarkdown(links))}>Copy Markdown</button>
          <DensityButton density={density} onChange={setDeviceDensity} />
        </div>
      </header>
      {!links.length && <p className="mc-body mc-deck-empty">{isPending ? 'Loading…' : isError ? 'Couldn’t load your links.' : 'Choose “Add to To-Read” in a link’s menu to save it here.'}</p>}
      <ol className="mc-deck-rows">
        {links.map((link, index) => {
          const host = getHostname(link.url);
          const title = getLinkTitle(link);
          return (
            <li key={link.id} className="mc-deck-row">
              <a className="mc-deck-row-link" href={openableUrl(link.url) ?? undefined} target="_blank" rel="noopener noreferrer">
                <span className="mc-deck-n">{index + 1}</span>
                <span className="mc-deck-fav" aria-hidden="true">
                  {link.favicon_url ? <img src={link.favicon_url} alt="" width="20" height="20" loading="lazy" referrerPolicy="no-referrer" /> : host.charAt(0).toUpperCase()}
                </span>
                <span className="mc-deck-text">
                  <span className="mc-deck-title">{title}</span>
                  <span className="mc-deck-host">{host} · <time dateTime={link.created_at}>{date.format(new Date(link.created_at))}</time></span>
                </span>
              </a>
              <button className="mc-rb" title="Mark read" aria-label={`Mark read: ${title}`} onClick={() => {
                updateLink(link.id, { lists: readingLists(link, false) });
                flash('Marked read', { label: 'Undo', onClick: () => updateLink(link.id, { lists: readingLists(link, true) }) });
              }}><Check aria-hidden="true" /></button>
            </li>
          );
        })}
      </ol>
      {toast && <FeedbackToast {...toast} onAnimationEnd={handleAnimationEnd} />}
    </main>
  );
}
