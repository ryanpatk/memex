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
  /** The date's ISO time, when it is one: then it is a `<time>`, with `dateTitle` as its tooltip. */
  dateTime?: string;
  /** The date in full with what it is (“Saved Dec 3, 2024, 4:05 PM”). */
  dateTitle?: string;
}

/**
 * The strip's date (hidden with its “ · ” where a density doesn't show it): a
 * `<time>` with its full date as a tooltip when it has one.
 */
const StripDate = ({ text, after, dateTime, title }: { text: string; after: boolean; dateTime?: string; title?: string }) => (
  <span className="mc-lb-date">
    {after && ' · '}
    {dateTime ? (
      <time dateTime={dateTime} title={title || undefined}>
        {text}
      </time>
    ) : (
      text
    )}
  </span>
);

/**
 * The label strip at the foot of every memory card (s05): the space's name on
 * the space's own colour, the source, kind or time on the right. A card in no
 * deck keeps the strip (same height, neutral) with no words on the left.
 */
const LabelStrip = ({ label, meta, metaIcon, date, dateTime, dateTitle }: LabelStripProps) => (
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
              <StripDate text={date} after={false} dateTime={dateTime} title={dateTitle} />
            </span>
          )
        ) : (
          <span className="mc-lb-meta-text">
            {meta}
            {date && <StripDate text={date} after={Boolean(meta)} dateTime={dateTime} title={dateTitle} />}
          </span>
        )}
      </i>
    )}
  </div>
);

export default LabelStrip;
