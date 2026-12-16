import { useEffect, useRef, useState } from 'react';
import { Check, Ellipsis, Layers, Pin, Trash2 } from 'lucide-react';
import { DEFAULT_SORT, EMPTY_QUERY, queryChips, removeChip, type SearchQuery } from '@memex/core';
import EverythingBar from '../../components/cards/EverythingBar';
import LabelStrip from '../../components/cards/LabelStrip';
import Menu from '../../components/cards/Menu';
import FeedbackToast from '../../components/ui/FeedbackToast';
import { Switch } from '../../components/cards/Controls';

// The lab boot module loads the skin before this sheet mounts. Read the
// resolved tokens here so values in the legend cannot drift from the app.
function Swatches({ names, labels }: { names: string[]; labels?: string[] }) {
  const style = getComputedStyle(document.documentElement);
  return (
    <div className="sg-swatches">
      {names.map((name, index) => (
        <div key={name}>
          <i style={{ background: `var(--${name})` }} />
          <b>{labels?.[index] ?? index}</b>
          <span>{style.getPropertyValue('--' + name).trim().toUpperCase()}</span>
        </div>
      ))}
    </div>
  );
}

export function Tokens() {
  const ramp = (mode: string) => Array.from({ length: 11 }, (_, n) => `${mode}-${n}`);
  return (
    <div className="sg-sheet sg-tokens">
      <section className="sg-wide">
        <h2>Neutrals · Light</h2>
        <Swatches names={ramp('light')} />
        <h2>Neutrals · Dark</h2>
        <Swatches names={ramp('dark')} />
      </section>
      <section className="sg-wide">
        <h2>Electric blue and feedback</h2>
        <Swatches names={['mc-pri', 'mc-pri-hover', 'mc-pri-press', 'mc-ring', 'mc-sel-bg', 'mc-pri-ink', 'g-on', 'mc-ok', 'mc-warn', 'mc-err']}
          labels={['Action', 'Hover', 'Press', 'Focus', 'Tint', 'Link', 'On blue', 'Success', 'Warning', 'Error']} />
      </section>
      <section>
        <h2>Inter Variable</h2>
        {['Everything', 'Kitchen sketches', 'Card details', 'Morning reading', 'Search or save', 'Saved on Tuesday', '48 cards', 'Dec 14 · 09:32'].map((text, i) => {
          const size = [36, 26, 20, 18, 15, 14, 13, 12][i];
          const weight = [680, 680, 680, 600, 400, 400, 500, 500][i];
          return <div key={text} className="sg-type"><b style={{ fontSize: size, fontWeight: weight }}>{text}</b><span>{size} / {weight}</span></div>;
        })}
        <p>Tabular counts and dates. Phone fields use 16 px.</p>
      </section>
      <section>
        <h2>Edges and elevation</h2>
        <div className="sg-depth">
          {['card', 'float', 'pop', 'sheet'].map((name, i) => (
            <div key={name} style={{ boxShadow: `var(--mc-sh-${name})` }}>{['Card', 'Bar', 'Menu', 'Sheet'][i]}</div>
          ))}
        </div>
        <p>1 px hairline and inner light. Focus uses a 2 px ring with 2 px clearance, inset on fields. Fixed glass uses 18 px blur.</p>
        <h2>Concentric corners</h2>
        <div className="sg-row">
          <div className="sg-nest"><div>12</div></div>
          <p>Inner radius = max(4, outer − gap)<br />Card 18 − 6 = 12 · Field 16 − 10 = 6<br />Sheet 26 − 16 = 10 · Control 12 · Chip 8</p>
        </div>
      </section>
      <section>
        <h2>Motion</h2>
        <p>Press 60 ms · Hover and exit 100 ms · Confirmation 140 ms<br />cubic-bezier(0.2, 0, 0, 1)</p>
        <p>Sheet in 180 ms · Out 140 ms · cubic-bezier(0.16, 1, 0.3, 1)</p>
        <p>Skeletons pulse over 1.2 s and stay still with reduced motion.</p>
      </section>
    </div>
  );
}

function SearchSample() {
  const [text, setText] = useState('lime plaster');
  const [query, setQuery] = useState<SearchQuery>({ ...EMPTY_QUERY, types: ['link'] });
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [saved, setSaved] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const deck = useRef<HTMLButtonElement>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const save = () => {
    setSaved(true);
    setText('');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(false), 900);
  };
  return (
    <EverythingBar fieldRef={field} saveDeckRef={deck} value={text} onChange={setText}
      onKeyDown={() => {}} onSubmit={save} onPasteSave={save} justSaved={saved} count={5} noun={['card', 'cards']}
      sort={sort} onSort={setSort} chips={queryChips(query)} query={query} onQuery={setQuery}
      onRemoveChip={(chip) => setQuery(removeChip(query, chip))} onClear={() => { setQuery(EMPTY_QUERY); setText(''); }}
      sites={[{ site: 'tilejournal.example', count: 5 }]} decks={[]} tools={null} onSaveAsDeck={save} canSaveDeck />
  );
}

export function Components() {
  const [pinned, setPinned] = useState(true);
  const [message, setMessage] = useState('Card saved');
  return (
    <div className="sg-sheet">
      <section className="sg-wide">
        <h2>Search, save and filter</h2>
        <SearchSample />
      </section>
      <section className="sg-wide">
        <h2>Buttons</h2>
        <div className="sg-buttons">
          {['Rest', 'Hover', 'Press', 'Focus', 'Disabled', 'Loading'].map((state) => (
            <div key={state}>
              <span>{state}</span>
              {['is-primary', ''].map((kind) => (
                <button key={kind} type="button" className={`mc-btn ${kind} sg-${state.toLowerCase()}`}
                  disabled={state === 'Disabled'} aria-busy={state === 'Loading'} onClick={() => setMessage('Deck saved')}>Save deck</button>
              ))}
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>Pin, menu and feedback</h2>
        <div className="sg-row">
          {[false, true].map((value) => (
            <button key={String(value)} type="button" className="mc-open-pin-btn" aria-pressed={value}
              onClick={() => { setPinned(!value); setMessage(value ? 'Unpinned' : 'Pinned'); }}>
              <Pin />{value ? 'Pinned' : 'Pin card'}
            </button>
          ))}
          <Switch label="Pinned" checked={pinned} onChange={setPinned} />
          <Menu label="Card actions" trigger={props => <button {...props} type="button" className="mc-rb" aria-label="Card actions"><Ellipsis /></button>}
            entries={[
              { id: 'pin', icon: <Pin />, label: pinned ? 'Unpin' : 'Pin card', onSelect: () => setPinned(!pinned) },
              { id: 'deck', icon: <Layers />, label: 'Add to deck', onSelect: () => setMessage('Added to Morning reading') },
              { id: 'delete', icon: <Trash2 />, label: 'Delete', danger: true, onSelect: () => setMessage('Card deleted') },
            ]} />
        </div>
        <div className="sg-row">
          <button className="mc-btn is-danger" type="button" onClick={() => setMessage('Card deleted')}>Delete</button>
          <button className="mc-btn is-quiet" type="button" onClick={() => setMessage('Card saved')}>Cancel</button>
        </div>
        <FeedbackToast key={message} phase="entering" message={message} action={{ label: 'Undo', onClick: () => setMessage('Undone') }} />
      </section>
      <section>
        <h2>Fields and focus</h2>
        <input className="mc-inp" aria-label="Deck name" placeholder="Name this deck" />
        <input className="mc-inp sg-focus" aria-label="Focused deck name" defaultValue="Morning reading" />
        <div className="sg-row"><button className="mc-plus is-done" type="button" aria-label="Saved" onClick={() => setMessage('Card saved')}><Check /></button>Saved</div>
      </section>
      <section>
        <h2>Deck label and loading</h2>
        <div className="mc-card">
          <div className="mc-card-body"><p className="mc-card-title">A field guide to zellige</p></div>
          <LabelStrip label={{ name: 'Tile research', color: null, extra: 1 }} meta="tilejournal.example" />
        </div>
        <div className="mc-card is-loading" role="status" aria-label="Loading card">
          <div className="mc-card-body"><span className="mc-sk" /><span className="mc-sk" /></div>
          <LabelStrip label={{ name: null, color: null, extra: 0 }} />
        </div>
      </section>
    </div>
  );
}
