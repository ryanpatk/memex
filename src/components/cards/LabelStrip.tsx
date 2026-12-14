import type { CSSProperties, ReactNode } from 'react';

export interface CardLabel {
  /** The first deck's (or space's) name, or null when the card is in none: the strip then says nothing. */
  name: string | null;
  /** That space's colour. */
  color: string | null;
  /** How many more spaces hold the item (“Reading +1”). */
  extra: number;
}

interface LabelStripProps {
  label: CardLabel;
  /** Right side: source, kind or time. */
  meta?: string;
  /** Locally bundled brand mark beside the meta label for known sites. */
  metaIcon?: ReactNode;
  /** After the source, where a density shows it (Compact: “site · Dec 3”). */
  date?: string;
}

/**
 * The label strip at the foot of every memory card (s05): the space's name on
 * the space's own colour, the source, kind or time on the right. A card in no
 * deck keeps the strip (same height, neutral) with no words on the left.
 */
const LabelStrip = ({ label, meta, metaIcon, date }: LabelStripProps) => (
  <div
    className={`mc-lb${label.name ? '' : ' is-unfiled'}`}
    style={label.color ? ({ '--c': label.color } as CSSProperties) : undefined}
  >
    {/* The span stays when there's no deck to name, so the source or time keeps to the right */}
    <span translate={label.name ? 'no' : undefined}>
      {label.name}
      {label.name && label.extra > 0 && ` +${label.extra}`}
    </span>
    {(metaIcon || meta || date) && (
      <i translate="no">
        {metaIcon}
        {metaIcon ? (
          date && (
            <span className="mc-lb-meta-text">
              <span className="mc-lb-date">{date}</span>
            </span>
          )
        ) : (
          <span className="mc-lb-meta-text">
            {meta}
            {date && <span className="mc-lb-date">{meta ? ` · ${date}` : date}</span>}
          </span>
        )}
      </i>
    )}
  </div>
);

export default LabelStrip;
