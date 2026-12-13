import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Pin, Plus } from 'lucide-react';
import Menu from '../../components/cards/Menu';
import { cards, decks } from './data';
import { AddButton, Chip, Glyphs, PinToggle, PlusKey, Segmented, Swap, Switch } from './parts';
import { color, tick } from './util';

type Say = (text: string) => void;
const picture = { '--pic': `url("${cards[0].art!.image}")` } as CSSProperties;
const deck = decks[0];
const confirm = (say: Say, on: boolean, yes: string, no: string) => {
  if (on) tick();
  say(on ? yes : no);
};

/** Choose one, take a filter off, flip a switch: the real controls. */
export function LiveChoices() {
  const [density, setDensity] = useState('compact');
  const [kind, setKind] = useState('all');
  const [chip, setChip] = useState(true);
  const [site, setSite] = useState(true);
  const [jots, setJots] = useState(true);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div className="r4-loose">
      <Segmented
        label="Density"
        value={density}
        options={[
          { id: 'compact', name: 'Compact' },
          { id: 'cozy', name: 'Cozy' },
        ]}
        onChange={setDensity}
      />
      <Segmented
        label="Kind"
        value={kind}
        options={[
          { id: 'all', name: 'All' },
          { id: 'links', name: 'Links' },
          { id: 'jots', name: 'Jots' },
        ]}
        onChange={setKind}
      />
      {chip ? (
        <Chip
          gold
          icon={<Pin />}
          removeLabel="Show every card, not only pinned ones"
          onRemove={() => {
            setChip(false);
            timer.current = window.setTimeout(() => setChip(true), 1400);
          }}
        >
          Pinned
        </Chip>
      ) : (
        <span className="r4-quiet">Taken off. It comes back in a moment.</span>
      )}
      {site ? (
        <Chip removeLabel="Remove the site filter" onRemove={() => setSite(false)}>tilejournal.example</Chip>
      ) : (
        <button type="button" className="r4-btn is-soft" onClick={() => setSite(true)}>Restore site filter</button>
      )}
      <Switch on={jots} onChange={setJots}>
        Show jots
      </Switch>
    </div>
  );
}

/** The real Add to deck menu. */
export function LiveMenu({ say }: { say: Say }) {
  const [inDecks, setInDecks] = useState(['Kitchen shortlist']);
  return (
    <Menu
      label="Add to deck"
      align="start"
      entries={decks.map((d) => ({
        id: d.name,
        label: d.name,
        color: color(d),
        checked: inDecks.includes(d.name),
        onSelect: () => {
          const on = !inDecks.includes(d.name);
          setInDecks(on ? [...inDecks, d.name] : inDecks.filter((name) => name !== d.name));
          confirm(say, on, `Added to ${d.name}`, `Removed from ${d.name}`);
        },
      }))}
      trigger={(props) => (
        <button type="button" {...props} className="r4-btn is-primary">
          <Plus />
          Add to deck
        </button>
      )}
    />
  );
}

/** Save, add, pin, filter and keep, live: press them to feel the motion. */
export function LiveKeys({ say }: { say: Say }) {
  const [saved, setSaved] = useState(false);
  const [added, setAdded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [only, setOnly] = useState(false);
  const [kept, setKept] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div className="r4-loose">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(true);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setSaved(false), 900);
          confirm(say, true, 'Card saved', '');
        }}
      >
        <PlusKey label="Save card" done={saved} />
      </form>
      <span className="r4-on-pic" style={picture}>
        <AddButton
          on={added}
          label={`Warm oak shelving in ${deck.name}`}
          onClick={() => {
            setAdded(!added);
            confirm(say, !added, `Added to ${deck.name}`, `Removed from ${deck.name}`);
          }}
        />
      </span>
      <PinToggle
        on={pinned}
        onClick={() => {
          setPinned(!pinned);
          confirm(say, !pinned, 'Pinned', 'Unpinned');
        }}
      />
      <button type="button" className="r4-btn is-gold" aria-pressed={only} onClick={() => setOnly(!only)}>
        <Pin />
        <span>Pinned</span>
      </button>
      <button
        type="button"
        className="r4-btn is-primary"
        data-on={kept}
        onClick={() => {
          setKept(!kept);
          confirm(say, !kept, 'Deck saved to your decks', 'Deck removed');
        }}
      >
        <Glyphs on={kept} off={<Plus />} done={<Check />} />
        <Swap on={kept} off="Save deck" done="Deck saved" />
      </button>
    </div>
  );
}
