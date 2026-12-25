import { useEffect, useRef, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Shuffle, Sprout, X } from 'lucide-react';
import { Bloom } from './Bloom';
import type { Specimen } from './data';
import { agoLong, agoWords, onThisDay, seasonOf } from './life';
import { bedOf } from './petals';

const seasonWords = (ms: number) => {
  const { season, year } = seasonOf(ms);
  return `${season} ${year}`;
};

/** The link's picture, or its flower on a wash of its colour when it brought none. */
const Plate = ({ one, size }: { one: Specimen; size: number }) => {
  const flower = bedOf(one.bed)?.flower ?? null;
  return (
    <span className="gd-walk-pic" style={{ '--c': flower ? `var(--gd-${flower})` : 'var(--sc-ink-3)' } as CSSProperties}>
      {one.image ? <img src={one.image} alt="" draggable={false} decoding="async" /> : <Bloom flower={flower} size={size} />}
    </span>
  );
};

interface WalkProps {
  walk: readonly Specimen[];
  now: number;
  /** Which stop you are at, or null while the walk is only laid out. */
  at: number | null;
  slim?: boolean;
  onStop: (at: number | null) => void;
  /** Puts the strip away (Full HyperGarden, where it is a guest). */
  onClose?: () => void;
  onWander: () => void;
  onReplant: (id: string) => void;
  onOpen: (id: string) => void;
}

/**
 * Forgotten corners: a handful of links from other seasons, set along one
 * path. Walk it and the page shows one stop at a time; wander again and the
 * path goes somewhere else. Nothing here counts, reminds or runs out.
 */
export const Walk = ({ walk, now, at, slim = false, onStop, onClose, onWander, onReplant, onOpen }: WalkProps) => {
  const stage = useRef<HTMLDivElement>(null);
  const walking = at !== null && Boolean(walk[at]);
  useEffect(() => {
    if (walking) stage.current?.focus({ preventScroll: true });
  }, [walking]);
  const here = walking ? walk[at] : null;
  const bed = here ? bedOf(here.bed) : null;
  const step = (by: number) => {
    if (at === null) return;
    const next = at + by;
    if (next < 0) return;
    onStop(next >= walk.length ? null : next);
  };

  return (
    <section className={`gd-walk${slim ? ' is-slim' : ''}`} aria-label="Forgotten corners">
      <header className="gd-walk-head">
        <h2>
          Forgotten corners <span>· On this day</span>
        </h2>
        <div className="gd-walk-keys">
          <button type="button" className="mc-btn is-small" onClick={onWander}>
            <Shuffle aria-hidden="true" /> Wander again
          </button>
          {onClose && (
            <button type="button" className="mc-rb is-small" aria-label={walking ? 'Leave the path' : 'Put the walk away'} title={walking ? 'Leave the path' : 'Put the walk away'} onClick={() => (walking ? onStop(null) : onClose())}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {here && at !== null && (
        <div
          ref={stage}
          className="gd-stage"
          tabIndex={-1}
          role="group"
          aria-label={`Stop ${at + 1} of ${walk.length}: ${here.title}`}
          onKeyDown={(event) => {
            const act = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), Escape: () => onStop(null) }[event.key];
            if (!act) return;
            event.preventDefault();
            act();
          }}
        >
          <Plate one={here} size={120} />
          <div key={here.id} className="gd-stage-words hg-eink" aria-live="polite">
            <p className="gd-stage-when">
              {seasonWords(here.planted)} · {agoLong(now - here.planted)}
              {onThisDay(here.planted, now) && <em>On this day</em>}
            </p>
            <h3>{here.title}</h3>
            {here.excerpt && <p className="gd-stage-says">{here.excerpt}</p>}
            <p className="gd-stage-bed">
              <Bloom flower={bed?.flower ?? null} size={16} />
              {bed?.name ?? 'Untended'}
              <span translate="no">{here.host}</span>
            </p>
            <div className="gd-stage-keys">
              <button type="button" className="mc-btn" onClick={() => onReplant(here.id)}>
                <Sprout aria-hidden="true" /> Replant today
              </button>
              <button type="button" className="mc-btn is-quiet" onClick={() => onOpen(here.id)}>
                Details
              </button>
              <span className="gd-stage-nav">
                <button type="button" className="mc-rb" aria-label="Previous stop" disabled={at === 0} onClick={() => step(-1)}>
                  <ArrowLeft aria-hidden="true" />
                </button>
                <span className="gd-num">
                  {at + 1} / {walk.length}
                </span>
                <button type="button" className="mc-rb" aria-label={at + 1 === walk.length ? 'End of the path' : 'Next stop'} onClick={() => step(1)}>
                  <ArrowRight aria-hidden="true" />
                </button>
              </span>
            </div>
          </div>
        </div>
      )}

      <ol className="gd-path" key={walk.map((one) => one.id).join()}>
        {walk.map((one, i) => {
          const plot = bedOf(one.bed);
          return (
            <li key={one.id} className="hg-eink">
              <button type="button" className="gd-stop" aria-current={i === at ? 'step' : undefined} onClick={() => onStop(i)}>
                <span className="gd-stop-mark">
                  <Bloom flower={plot?.flower ?? null} size={slim ? 14 : 18} />
                  <span>
                    {onThisDay(one.planted, now) ? 'On this day' : seasonWords(one.planted)}
                    {!slim && <small>{agoWords(now - one.planted)}</small>}
                  </span>
                </span>
                <span className="gd-stop-card">
                  <Plate one={one} size={slim ? 26 : 56} />
                  <span className="gd-stop-words">
                    <b>{one.title}</b>
                    <span>{plot?.name ?? 'No bed'}</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
