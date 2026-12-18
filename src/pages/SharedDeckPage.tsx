import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { DENSITIES, DENSITY_LABELS, getHostname, isDeckShareToken, openableUrl, linksAsMarkdown, linksAsText, parsePublicDeck, type Density, type PublicDeck } from '@memex/core';
import { fetchPublicDeck } from '../data/apiUrl';
import { deviceDensity } from '../utils/density';
import { openAll, openOne } from '../utils/openAll';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { ToggleGroup } from '../components/cards/Controls';
import LaunchSheet from '../components/decks/LaunchSheet';
import { FeedbackToast } from '../components/ui';
import Wordmark from '../components/ui/Wordmark';
import Breath from '../components/ui/Breath';

/*
 * A shared deck (/d/:token, docs/decks.md → Share links): public, read-only,
 * for a browser that has never signed in. Outside the app's Providers: no
 * session, no query cache, nothing signed in is read, and nothing from here
 * is stored (the density switch is this visit's only). It shows the deck's
 * name, its links (icon, title, host) in order, Open N tabs (the same Open
 * all as the app), Copy links and each link on its own. Every failure is the
 * same: “This link isn't available.” The token never goes into the title,
 * a log, or a referrer.
 */

type Load = { state: 'loading' } | { state: 'ready'; deck: PublicDeck } | { state: 'gone' };

/** Tells search engines to stay away and browsers to send no referrer, while this page shows. */
const usePrivateMeta = () => {
  useEffect(() => {
    const added = [
      Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow' }),
      Object.assign(document.createElement('meta'), { name: 'referrer', content: 'no-referrer' }),
    ];
    added.forEach((meta) => document.head.appendChild(meta));
    return () => added.forEach((meta) => meta.remove());
  }, []);
};

const SharedDeckPage = () => {
  const { token = '' } = useParams<{ token: string }>();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [density, setDensity] = useState<Density>(() => deviceDensity());
  const { toast, flash, handleAnimationEnd } = useFeedbackToast();
  usePrivateMeta();

  useEffect(() => {
    if (!isDeckShareToken(token)) {
      setLoad({ state: 'gone' });
      return;
    }
    const controller = new AbortController();
    setLoad({ state: 'loading' });
    fetchPublicDeck(token, controller.signal)
      .then((raw) => {
        const deck = raw ? parsePublicDeck(raw) : null;
        setLoad(deck ? { state: 'ready', deck } : { state: 'gone' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ state: 'gone' });
      });
    return () => controller.abort();
  }, [token]);

  const deck = load.state === 'ready' ? load.deck : null;
  useEffect(() => {
    document.title = deck ? `${deck.name} · shared deck · HyperGarden` : 'Shared deck · HyperGarden';
  }, [deck]);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${what}.`);
    } catch {
      flash('Couldn’t copy. Your browser didn’t allow it.');
    }
  };

  const n = deck?.links.length ?? 0;
  const work = density !== 'cozy';

  return (
    <div className={`mc-shared mc-density-${density}${work ? ' is-work' : ''}`}>
      <Breath />
      <header className="mc-shared-top">
        <a href="/" className="mc-wm" aria-label="HyperGarden">
          <Wordmark />
        </a>
        <ToggleGroup<Density> label="Density" value={density} options={DENSITIES.map((value) => ({ value, label: DENSITY_LABELS[value] }))} onChange={setDensity} />
      </header>
      <main className="mc-shared-main" id="mc-main">
        {load.state === 'loading' ? (
          // The real header's shape, so nothing moves when the deck arrives
          <section className={`mc-deck mc-density-${density}${work ? ' is-work' : ''}`} aria-busy="true" aria-label="Loading the shared deck">
            <header className="mc-deck-head">
              <div className="mc-deck-titles">
                <p className="mc-lab mc-shared-kicker">Shared read-only deck</p>
                <p className="mc-deck-name mc-shared-sk-name" aria-hidden="true">
                  <span className="mc-sk" />
                </p>
                <p className="mc-lab mc-deck-meta" aria-hidden="true">
                  &nbsp;
                </p>
              </div>
              <div className="mc-deck-actions" aria-hidden="true">
                <button type="button" className="mc-btn is-primary mc-deck-open" disabled tabIndex={-1}>
                  Open tabs
                </button>
                <button type="button" className="mc-btn" disabled tabIndex={-1}>
                  Copy links
                </button>
                <button type="button" className="mc-btn is-quiet" disabled tabIndex={-1}>
                  Copy as Markdown
                </button>
              </div>
            </header>
            <ol className="mc-deck-rows">
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="mc-deck-row is-loading">
                  <span className="mc-sk" />
                </li>
              ))}
            </ol>
          </section>
        ) : !deck ? (
          <section className="mc-shared-gone">
            <h1 className="mc-h1">This link isn’t available.</h1>
            <p className="mc-body">It may have been revoked or have expired. Ask whoever sent it for a new one.</p>
          </section>
        ) : (
          <section className={`mc-deck mc-density-${density}${work ? ' is-work' : ''}`} aria-labelledby="mc-shared-name">
            <header className="mc-deck-head">
              <div className="mc-deck-titles">
                <p className="mc-lab mc-shared-kicker">
                  <span className="mc-shared-count-badge">
                    {n} link{n === 1 ? '' : 's'}
                  </span>
                  <span>Shared read-only deck</span>
                </p>
                <h1 id="mc-shared-name" className="mc-deck-name">
                  {deck.name}
                </h1>
              </div>
              <div className="mc-deck-actions">
                <button
                  type="button"
                  className="mc-btn is-primary mc-deck-open"
                  disabled={n === 0}
                  onClick={() => openAll(deck.links, { name: deck.name, say: flash })}
                >
                  Open {n} tab{n === 1 ? '' : 's'}
                </button>
                <button type="button" className="mc-btn" disabled={n === 0} onClick={() => void copy(linksAsText(deck.links), `${n} link${n === 1 ? '' : 's'}`)}>
                  Copy links
                </button>
                <button type="button" className="mc-btn is-quiet" disabled={n === 0} onClick={() => void copy(linksAsMarkdown(deck.links), 'as Markdown')}>
                  Copy as Markdown
                </button>
              </div>
            </header>
            {n === 0 ? (
              <p className="mc-body mc-deck-empty">This deck is empty.</p>
            ) : (
              <ol className="mc-deck-rows" aria-label={`Links in ${deck.name}, in order`}>
                {deck.links.map((link, index) => (
                  <li key={`${link.url}-${index}`} className="mc-deck-row">
                    <a
                      className="mc-deck-row-link"
                      href={openableUrl(link.url) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                      onClick={(event) => {
                        const safe = openableUrl(link.url);
                        // Only http(s) ever opens; anything else does nothing
                        if (!safe) return event.preventDefault();
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                        event.preventDefault();
                        if (!openOne(safe)) window.location.assign(safe);
                      }}
                    >
                      <span className="mc-deck-n" aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className="mc-deck-fav" aria-hidden="true">
                        {link.favicon_url ? (
                          <img src={link.favicon_url} alt="" width={20} height={20} loading="lazy" referrerPolicy="no-referrer" />
                        ) : (
                          getHostname(link.url).charAt(0).toUpperCase()
                        )}
                      </span>
                      <span className="mc-deck-text">
                        <span className="mc-deck-title">{link.title}</span>
                        <span className="mc-deck-host" translate="no">
                          {getHostname(link.url)}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </main>
      <LaunchSheet say={flash} />
      {toast && <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />}
    </div>
  );
};

export default SharedDeckPage;
