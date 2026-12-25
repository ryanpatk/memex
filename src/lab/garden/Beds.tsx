import { Bloom } from './Bloom';
import type { Specimen } from './data';
import { BEDS, FLOWERS, HUES, type Bed } from './petals';

interface BedsProps {
  counts: ReadonlyMap<string | null, number>;
  total: number;
  value: string | null;
  onChange: (bed: string | null) => void;
}
/** `?bed=none` is what sits in no bed. */
export const UNTENDED = 'none';

/** The bed index: every deck a drawer in one ruled row, a border in flower. */
export const BedIndex = ({ counts, total, value, onChange }: BedsProps) => {
  const cell = (id: string | null, name: string, count: number, bed: Bed | null) => (
    <button key={id ?? 'all'} type="button" className="gd-bed" aria-pressed={value === id} onClick={() => onChange(value === id ? null : id)}>
      <span className="gd-bed-top">
        {id === null ? <span className="gd-bed-all" aria-hidden="true">{FLOWERS.map((flower) => <i key={flower} style={{ background: `var(--gd-${flower})` }} />)}</span> : <Bloom flower={bed?.flower ?? null} size={26} />}
        <span className="gd-num">{count}</span>
      </span>
      <span className="gd-bed-name">{name}</span>
    </button>
  );
  return (
    <div className="gd-beds" role="group" aria-label="Beds">
      {cell(null, 'All beds', total, null)}
      {BEDS.map((bed) => cell(bed.id, bed.name, counts.get(bed.id) ?? 0, bed))}
      {cell(UNTENDED, 'Untended', counts.get(null) ?? 0, null)}
    </div>
  );
};

/** The colour check a herbarium sheet carries in its corner: six flowers, by name. */
export const ColourKey = () => (
  <ul className="gd-key" aria-label="Colour key">
    {FLOWERS.map((flower) => (
      <li key={flower}>
        <i style={{ background: `var(--gd-${flower})` }} aria-hidden="true" />
        {HUES[flower].name}
      </li>
    ))}
  </ul>
);

/** The whole of a bed’s planting in sixteen even spans, oldest first. */
const Weeks = ({ bed, items, now }: { bed: Bed; items: readonly Specimen[]; now: number }) => {
  const span = (1060 / 16) * 86_400_000;
  const weeks = Array.from({ length: 16 }, () => 0);
  for (const one of items) {
    const at = Math.floor((now - one.planted) / span);
    if (one.bed === bed.id && at >= 0 && at < 16) weeks[15 - at] += 1;
  }
  const most = Math.max(1, ...weeks);
  return (
    <span className="gd-weeks" aria-hidden="true">
      {weeks.map((n, i) => (
        <i key={i} style={{ transform: `scaleY(${n ? 0.24 + 0.76 * (n / most) : 0.07})`, background: n ? `var(--gd-${bed.flower})` : undefined }} />
      ))}
    </span>
  );
};

interface LivingBedsProps extends BedsProps {
  items: readonly Specimen[];
  now: number;
  /** What each rule has found since you last looked. */
  arrivals: Readonly<Record<string, number>>;
  onWelcome: (bed: string) => void;
}

/** Living beds: decks whose rule plants for you, with what has come up since you last looked. */
export const LivingBeds = ({ items, now, counts, value, onChange, arrivals, onWelcome }: LivingBedsProps) => (
  <div className="gd-living" role="group" aria-label="Living beds">
    {BEDS.filter((bed) => bed.rule).map((bed) => {
      const fresh = arrivals[bed.id] ?? 0;
      return (
        <div key={bed.id} className={`gd-living-bed${value === bed.id ? ' is-on' : ''}`}>
          <button type="button" className="gd-living-main" aria-pressed={value === bed.id} onClick={() => onChange(value === bed.id ? null : bed.id)}>
            <Bloom flower={bed.flower} size={34} />
            <span className="gd-living-words">
              <b>{bed.name}</b>
              <code translate="no">{bed.rule}</code>
            </span>
          </button>
          <span className="gd-living-foot">
            <Weeks bed={bed} items={items} now={now} />
            {fresh ? (
              <button type="button" className={`gd-new is-${bed.flower}`} onClick={() => onWelcome(bed.id)} aria-label={`${fresh} new in ${bed.name}. Show them`}>
                +{fresh} new
              </button>
            ) : (
              <span className="gd-num">{counts.get(bed.id) ?? 0}</span>
            )}
          </span>
        </div>
      );
    })}
  </div>
);

/** Beds as one slim row (Full HyperGarden). */
export const BedRow = ({ counts, value, onChange, arrivals, onWelcome }: Omit<LivingBedsProps, 'items' | 'now'>) => (
  <div className="gd-bedrow" role="group" aria-label="Beds">
    {BEDS.map((bed) => {
      const fresh = arrivals[bed.id] ?? 0;
      return (
        <button
          key={bed.id}
          type="button"
          className="gd-bedchip"
          aria-pressed={value === bed.id}
          aria-label={`${bed.name}, ${counts.get(bed.id) ?? 0} links${fresh ? `, ${fresh} new` : ''}`}
          onClick={() => (fresh ? onWelcome(bed.id) : onChange(value === bed.id ? null : bed.id))}
        >
          <Bloom flower={bed.flower} size={14} />
          {bed.name}
          {fresh > 0 && <span className={`gd-new is-${bed.flower}`}>+{fresh}</span>}
        </button>
      );
    })}
  </div>
);
