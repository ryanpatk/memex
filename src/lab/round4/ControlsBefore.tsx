// Wears Round 3 (the address says so), so this page is the "before" of /lab/round-4/controls.
import '../boot';
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { Check, Pin, Plus } from 'lucide-react';
import { cards } from './data';

const STATES = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled'];
// Round 3 has no classes that hold a state. shots-r4.mjs reads this attribute and asks the browser to hold it.
const FORCE = ['', 'hover', 'active', 'focus-visible', ''];
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(132px, 1fr))', gap: '0 8px', alignItems: 'center', padding: '8px 0' };
const cell: CSSProperties = { display: 'grid', justifyItems: 'center', gap: 8, padding: '12px 4px 10px', fontSize: 12 };
const picture: CSSProperties = { position: 'relative', display: 'block', width: 72, height: 60, borderRadius: 4, background: `center / cover url("${cards[0].art!.image}")` };

function States({ name, active, children }: { name: string; active: string; children: (shown: { force?: string; disabled: boolean; on: boolean }) => ReactNode }) {
  return (
    <div role="group" aria-label={name} style={grid}>
      <b style={{ gridColumn: 'var(--before-title, auto)' }}>{name}</b>
      {[...STATES, active].map((label, i) => (
        <div key={label} style={cell}>
          {children({ force: FORCE[i] || undefined, disabled: i === 4, on: i === 5 })}
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

/** The Round 3 Lively keys, with their ledges, in the same six states as the Round 4 specimen. */
export function ControlsBefore() {
  useEffect(() => {
    document.title = 'Round 3 controls · design lab · memex';
  }, []);
  return (
    <main className="r3-gallery" style={{ maxWidth: 1180 }}>
      <style>{'@media(max-width: 1020px) { .r3-gallery { --before-title: 1 / -1; } }'}</style>
      <header>
        <a href="/lab/round-4/controls">Round 4 controls</a>
        <h1>Round 3 · Lively controls</h1>
      </header>
      <p style={{ maxWidth: '70ch', margin: '12px 0' }}>
        The keys as Round 3 drew them: a 3px ledge under the + and the gold Pinned, a hard ring on Add. Kept for the before and after. Hover, pressed and focus are held by the screenshot script; here, use the pointer.
      </p>
      <States name="Save" active="Saved">
        {({ force, disabled }) => (
          <span className="r3-search" style={{ margin: 0 }}>
            <button className="mc-plus" aria-label="Save card" data-force={force} disabled={disabled}>
              <Plus />
            </button>
          </span>
        )}
      </States>
      <States name="Pinned" active="Showing pinned">
        {({ force, disabled, on }) => (
          <span className="r3-head" style={{ minHeight: 0, padding: 0 }}>
            <button className="r3-gold" aria-pressed={on} data-force={force} disabled={disabled}>
              <Pin />
              <span>Pinned</span>
            </button>
          </span>
        )}
      </States>
      <States name="Main action" active="Done">
        {({ force, disabled, on }) => (
          <button className="r3-primary" aria-pressed={on} data-force={force} disabled={disabled}>
            {on ? <Check /> : <Plus />}
            {on ? 'Deck saved' : 'Save deck'}
          </button>
        )}
      </States>
      <States name="Add to deck" active="Added">
        {({ force, disabled, on }) => (
          <span className="r3-grid">
            <span className="r3-cell" style={picture}>
              <button className="r3-add" aria-label="Add to deck" aria-pressed={on} data-force={force} disabled={disabled} style={{ top: 12, right: 18 }}>
                {on ? <Check /> : <Plus />}
              </button>
            </span>
          </span>
        )}
      </States>
      <States name="Pin" active="Pinned">
        {({ force, disabled, on }) => (
          <button className="r3-gold" aria-label="Pin card" aria-pressed={on} data-force={force} disabled={disabled}>
            <Pin />
            <kbd>P</kbd>
          </button>
        )}
      </States>
    </main>
  );
}
