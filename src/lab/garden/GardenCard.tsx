import { memo, type CSSProperties } from 'react';
import { Archive, Droplet, Trash2 } from 'lucide-react';
import MemoryCard from '../../components/cards/MemoryCard';
import { Bloom } from './Bloom';
import type { Specimen } from './data';
import { agoWords, patinaOf, petalsOpen, stageOf } from './life';
import { plateDate, plateNo, type Concept } from './plate';
import { PETALS, bedOf } from './petals';

interface GardenCardProps {
  one: Specimen;
  concept: Concept;
  /** The garden's time, which the “let time pass” dial can run ahead. */
  now: number;
  /** Tending or pruning: the card carries what can be done about it. */
  mode: 'all' | 'tend' | 'prune';
  onOpen: (id: string) => void;
  onTend: (id: string) => void;
  onCompost: (id: string) => void;
}

/** A link in the garden: the app's own MemoryCard, with a strip that says which bed and how it is doing. */
const GardenCardBase = ({ one, concept, now, mode, onOpen, onTend, onCompost }: GardenCardProps) => {
  const bed = bedOf(one.bed);
  const flower = bed?.flower ?? null;
  const plate = concept === 'herbarium';
  const alive = concept === 'living' || concept === 'full';
  const age = now - one.tended;
  const stage = stageOf(age);
  const open = alive ? (one.dead ? 0 : petalsOpen(age, flower ? PETALS[flower].length : 1)) : undefined;
  const when = agoWords(now - one.planted);

  return (
    <MemoryCard
      kind={one.image ? 'picture' : 'link'}
      title={one.title}
      label={{ name: bed?.name ?? null, color: flower ? `var(--gd-${flower})` : null, extra: 0 }}
      hideLabelStrip
      itemKey={undefined}
      onActivate={() => onOpen(one.id)}
      ariaLabel={`Open ${one.title}`}
      excerpt={one.excerpt}
      className={['gd-card', plate ? 'gd-plate' : '', alive ? `gd-patina-${one.dead ? 4 : patinaOf(age)}` : '', alive && stage === 'fresh' ? 'is-fresh' : '', concept === 'full' ? 'is-quiet' : '', alive && one.dead ? 'is-gone' : ''].filter(Boolean).join(' ')}
      top={
        <>
          {plate && (
            <p className="gd-plate-top">
              <span>{plateNo(one.no)}</span>
              <time dateTime={new Date(one.planted).toISOString()}>{plateDate(one.planted)}</time>
            </p>
          )}
          {one.image && (
            <span className="mc-card-pic-wrap gd-pic" style={{ '--gd-ratio': `1 / ${one.ratio}` } as CSSProperties}>
              <img className="mc-card-pic is-loaded" src={one.image} alt="" draggable={false} decoding="async" />
            </span>
          )}
        </>
      }
      below={
        <>
          {plate && (
            <p className="gd-plate-source">
              <span translate="no">{one.host}</span>
              <i>var. {one.variety}</i>
            </p>
          )}
          <div className={`gd-strip${bed ? '' : ' is-unbedded'}`} style={flower ? ({ '--gd-i': `var(--gd-${flower}-ink)` } as CSSProperties) : undefined}>
            <Bloom flower={flower} size={alive ? 16 : 13} open={open} />
            <span className="gd-strip-bed">{bed?.name ?? (alive ? 'No bed' : 'Untended')}</span>
            {!plate && (
              <span className="gd-strip-meta">
                {alive && one.dead ? 'gone' : alive ? when : one.host.replace('.example', '')}
              </span>
            )}
          </div>
          {alive && mode !== 'all' && (
            <div className="gd-care">
              <button type="button" className="gd-care-btn" onClick={() => onTend(one.id)}>
                {mode === 'tend' ? <Droplet aria-hidden="true" /> : <Archive aria-hidden="true" />}
                {mode === 'tend' ? 'Tend' : 'Use archive'}
              </button>
              <button type="button" className="gd-care-btn" onClick={() => onCompost(one.id)}>
                <Trash2 aria-hidden="true" />
                Compost
              </button>
            </div>
          )}
        </>
      }
    />
  );
};
export const GardenCard = memo(GardenCardBase);
