import { useRef } from 'react';
import { skeletonColumns } from '../../utils/gridSkeleton';
import { useGridGeometry } from '../stream/useGridGeometry';

/** Loading: rows as List and Table will show them. */
const RowsSkeleton = ({ rows, table }: { rows: number; table: boolean }) => (
  <div className={`mc-skeleton-rows${table ? ' is-table' : ''}`} role="status" aria-label="Loading your cards…">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} aria-hidden="true">
        <span className="mc-sk" style={{ width: 32, height: 32 }} />
        <span className="mc-sk" style={{ width: `${[46, 62, 38][i % 3]}%`, height: 20 }} />
      </div>
    ))}
  </div>
);

interface GridSkeletonProps {
  /** The grid's minimum column width (gridMinColumn): the same number MasonryLayout gets. */
  minColumnWidth: number;
  compact: boolean;
}

/**
 * Loading (d39): placeholder cards in exactly the grid's columns. It is an
 * element with the grid's own classes (`memex-masonry mc-grid`) in the
 * grid's place, so it gets the same width, gaps and density rules, and its
 * columns come from the same formula (useGridGeometry → masonryGeometry):
 * the cards arrive in the columns the placeholder showed, at every width,
 * density and with the Deck Builder open or shut.
 */
const GridSkeleton = ({ minColumnWidth, compact }: GridSkeletonProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const geometry = useGridGeometry(ref, minColumnWidth);
  const screen = typeof window === 'undefined' ? 900 : window.innerHeight;
  const columns = skeletonColumns(geometry, compact, screen);
  return (
    <div
      ref={ref}
      className="memex-masonry mc-grid mc-skeleton"
      role="status"
      aria-label="Loading your cards…"
      data-columns={columns.length || undefined}
    >
      {columns.map((cards, column) => (
        <div key={column} className="mc-skeleton-col" style={{ width: geometry.columnWidth }} aria-hidden="true">
          {cards.map((card, index) => (
            <div key={index} className="mc-card is-loading" style={{ height: card.height }}>
              {card.picture !== null && <span className="mc-card-pic" style={{ height: card.picture }} />}
              <div className="mc-card-body">
                <span className="mc-sk" style={{ height: compact ? 14 : 22, width: '80%' }} />
                <span className="mc-sk" style={{ height: compact ? 14 : 22, width: '55%', marginTop: compact ? 6 : 10 }} />
              </div>
              <div className="mc-lb" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

interface CardsSkeletonProps {
  view?: 'grid' | 'list' | 'table';
  /** The grid's minimum column width (gridMinColumn); default the Cozy one. */
  minColumnWidth?: number;
  compact?: boolean;
}

const CardsSkeleton = ({ view = 'grid', minColumnWidth = 340, compact = false }: CardsSkeletonProps) =>
  view !== 'grid' ? <RowsSkeleton rows={7} table={view === 'table'} /> : <GridSkeleton minColumnWidth={minColumnWidth} compact={compact} />;

export default CardsSkeleton;
