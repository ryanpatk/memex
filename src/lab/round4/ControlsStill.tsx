import type { CSSProperties, ReactNode } from 'react';
import { ArrowUpRight, Check, ChevronUp, Columns2, Layers, Pin, Plus, Search, Share2, X } from 'lucide-react';
import { cards, decks } from './data';
import { AddButton, Chip, DeckLabel, Glyphs, PinToggle, PlusKey, Swap, Switch } from './parts';
import { count, tint } from './util';

const STATES = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled'];
const HELD = ['', 'is-hover', 'is-press', 'is-focus', ''];
interface Shown {
  /** Holds a state still, for the picture: the same rules as the real pseudo-class. */
  cls: string;
  disabled: boolean;
  on: boolean;
}

/** One control in its six states. Only the captions participate in navigation. Live examples follow below. */
function States({ name, active, children }: { name: string; active: string; children: (shown: Shown) => ReactNode }) {
  return (
    <div className="r4-states" role="group" aria-label={name}>
      <b>{name}</b>
      {[...STATES, active].map((label, i) => {
        const control = children({ cls: HELD[i] ?? '', disabled: i === 4, on: i === 5 });
        return (
          <div key={label}>
            {control ? <span inert>{control}</span> : <span className="r4-na">Not used</span>}
            <small>{label}</small>
          </div>
        );
      })}
    </div>
  );
}

const picture = { '--pic': `url("${cards[0].art!.image}")` } as CSSProperties;
const deck = decks[0];

/** The keys, the buttons on a card, and the neutral buttons, each in every state. */
export function ButtonStates() {
  return (
    <>
      <section aria-labelledby="keys">
        <h2 id="keys">Keys</h2>
        <p>The blue + saves a card. Gold is Pinned, and only Pinned. A blue button with a word is the one main action on its screen.</p>
        <States name="Save" active="Saved">
          {({ cls, disabled, on }) => <PlusKey label="Save card" className={cls} disabled={disabled} done={on} />}
        </States>
        <States name="Pinned" active="Showing pinned">
          {({ cls, disabled, on }) => (
            <button type="button" className={`r4-btn is-gold ${cls}`} aria-pressed={on} disabled={disabled}>
              <Pin />
              <span>Pinned</span>
            </button>
          )}
        </States>
        <States name="Main action" active="Done">
          {({ cls, disabled, on }) => (
            <button type="button" className={`r4-btn is-primary ${cls}`} data-on={on} disabled={disabled}>
              <Glyphs on={on} off={<Plus />} done={<Check />} />
              <Swap on={on} off="Save deck" done="Deck saved" />
            </button>
          )}
        </States>
      </section>

      <section aria-labelledby="on-card">
        <h2 id="on-card">On a card</h2>
        <p>Add floats on the picture, so it is the one button with a shadow. Its target is 44px around a 32px face. Pin is quiet until it is on.</p>
        <States name="Add to deck" active="Added">
          {({ cls, disabled, on }) => (
            <span className="r4-on-pic" style={picture}>
              <AddButton on={on} label={`Warm oak shelving in ${deck.name}`} className={cls} disabled={disabled} />
            </span>
          )}
        </States>
        <States name="Pin" active="Pinned">
          {({ cls, disabled, on }) => <PinToggle on={on} className={cls} disabled={disabled} hint />}
        </States>
      </section>

      <section aria-labelledby="buttons">
        <h2 id="buttons">Buttons and pages</h2>
        <p>Everything else is a tint of the ink, so one button sits on the canvas, on paper and on a jot alike. A toggle that is on turns to paper with blue ink. The page you are on is a word on a tint, not a switch.</p>
        <States name="Soft" active="On">
          {({ cls, disabled, on }) => (
            <button type="button" className={`r4-btn is-soft ${cls}`} aria-pressed={on} disabled={disabled}>
              <Columns2 />
              Builder
            </button>
          )}
        </States>
        <States name="Quiet" active="On">
          {({ cls, disabled, on }) => (
            <button type="button" className={`r4-btn ${cls}`} aria-pressed={on} disabled={disabled}>
              <Share2 />
              Share
            </button>
          )}
        </States>
        <States name="Icon" active="On">
          {({ cls, disabled, on }) =>
            on ? null : (
              <button type="button" className={`r4-btn is-icon ${cls}`} aria-label="Close" disabled={disabled}>
                <X />
              </button>
            )
          }
        </States>
        <States name="Page" active="You are here">
          {({ cls, disabled, on }) =>
            disabled ? null : (
              <span className="r4-tabs">
                <a href="#buttons" className={cls} aria-current={on ? 'page' : undefined}>
                  <Layers />
                  <span>Decks</span>
                </a>
              </span>
            )
          }
        </States>
      </section>
    </>
  );
}

/** A chip and a switch in every state they have. */
export function ChoiceStates() {
  return (
    <>
      <States name="Chip" active="On">
        {({ cls, disabled, on }) => (
          <Chip gold={on} disabled={disabled} icon={<Pin />} removeLabel="Remove" removeClass={cls}>
            Pinned
          </Chip>
        )}
      </States>
      <States name="Switch" active="On">
        {({ cls, disabled, on }) => (
          <Switch on={on} className={cls} disabled={disabled}>Jots</Switch>
        )}
      </States>
      <States name="Tray" active="Open">
        {({ cls, disabled, on }) => (
          <button type="button" className={`r4-btn is-icon r4-expand ${cls}`} aria-label="Cards in this deck" aria-expanded={on} disabled={disabled}>
            <ChevronUp />
          </button>
        )}
      </States>
    </>
  );
}

const ROWS: [label: string, cls: string, checked: boolean, disabled: boolean][] = [
  ['Default', '', false, false],
  ['Hover', 'is-hover', false, false],
  ['Pressed', 'is-press', false, false],
  ['Focus', 'is-focus', false, false],
  ['In this deck', '', true, false],
  ['Disabled', '', false, true],
];

/** The open menu, held still in each row state. */
export const MenuStill = () => (
  <div className="mc-menu r4-menu-still" inert>
    {ROWS.map(([label, cls, checked, disabled], i) => (
      <button type="button" key={label} className={`mc-mi ${cls}`} aria-checked={checked} disabled={disabled} tabIndex={-1}>
        <span className="mc-mi-icon" aria-hidden="true">
          <span className="mc-mi-dot" style={tint(decks[i])} />
        </span>
        <span>{label}</span>
        {checked && <small>✓</small>}
      </button>
    ))}
  </div>
);

/** The foot of a phone, held still: the deck tray resting on the Cards field, shut and open. */
export function TrayStill({ open }: { open: boolean }) {
  const held = cards.slice(0, 2);
  return (
    <div className="r4-phone-still" inert>
      <aside className={`r4-pane r4-tray-still${open ? '' : ' is-shut'}`} style={tint(deck)} data-expanded={open}>
        <div className="r4-row r4-pane-head">
          <DeckLabel deck={deck} />
          <span>{count(open ? held.length : 4)}</span>
          <button type="button" className="r4-btn is-icon r4-expand" aria-label="Cards in this deck" aria-expanded={open}>
            <ChevronUp />
          </button>
          <button type="button" className="r4-btn is-icon" aria-label="Close builder">
            <X />
          </button>
        </div>
        {open && (
          <div className="r4-tray">
            <div className="r4-row r4-tray-bar">
              <span className="r4-badge">Hand-picked</span>
              <button type="button" className="r4-btn is-primary">
                <ArrowUpRight />
                Open {count(held.length, 'tab')}
              </button>
              <button type="button" className="r4-btn is-soft">
                <Share2 />
                Share
              </button>
            </div>
            <ol>
              {held.map((card, i) => (
                <li key={card.id}>
                  <span>{i + 1}</span>
                  <button type="button" className="r4-member">
                    <img alt="" src={card.art!.image} />
                    <span>
                      <span>{card.title}</span>
                      <small>{card.site}</small>
                    </span>
                  </button>
                  <button type="button" className="r4-btn is-icon" aria-label={`Remove ${card.title}`}>
                    <X />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </aside>
      <div className="r4-search r4-field-still">
        <label className={open ? 'is-focus' : ''}>
          <Search />
          <input type="text" aria-label="Search or save a card" placeholder="Search or save a card…" defaultValue={open ? 'lime plaster' : ''} readOnly />
          {open && (
            <button type="button" className="r4-btn is-icon r4-clear" aria-label="Clear search">
              <X />
            </button>
          )}
        </label>
        <PlusKey label="Save card" />
      </div>
    </div>
  );
}
