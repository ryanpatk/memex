const HEIGHTS = [
  [360, 180, 300],
  [200, 340, 220],
];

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

/** Loading (d39): placeholder cards on the 3-column grid, each ending in a grey label. */
const CardsSkeleton = ({ view = 'grid' }: { view?: 'grid' | 'list' | 'table' }) =>
  view !== 'grid' ? <RowsSkeleton rows={7} table={view === 'table'} /> : (
  <div className="mc-skeleton" role="status" aria-label="Loading your cards…">
    {HEIGHTS[0].map((first, column) => (
      <div key={column} className="mc-skeleton-col">
        {[first, HEIGHTS[1][column]].map((height, index) => (
          <div key={index} className="mc-card is-loading" aria-hidden="true" style={{ height }}>
            {index === 0 && column !== 1 && <span className="mc-card-pic" style={{ height: height - 160 }} />}
            <div className="mc-card-body">
              <span className="mc-sk" style={{ height: 22, width: '80%' }} />
              <span className="mc-sk" style={{ height: 22, width: '55%', marginTop: 10 }} />
            </div>
            <div className="mc-lb" />
          </div>
        ))}
      </div>
    ))}
  </div>
);

export default CardsSkeleton;
