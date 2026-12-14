// Resolve the skin before the first layout pass.
import '../boot';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Moon, Sun } from 'lucide-react';
import { LiveChoices, LiveKeys, LiveMenu } from './ControlsLive';
import { ButtonStates, ChoiceStates, MenuStill, TrayStill } from './ControlsStill';
import { decks } from './data';
import { Brand, DeckLabel, Kbd, Toast } from './parts';
import { useInputKind, useToast } from './util';

const deck = decks[0];
const nothing = () => undefined;

/** Every Round 4 control in every state, then the same controls live. */
export function Controls() {
  const theme = useSearchParams()[0].get('theme') === 'dark' ? 'dark' : 'light';
  const toaster = useToast();
  useInputKind();
  useEffect(() => {
    document.title = 'Controls · Round 4 · design lab · memex';
  }, []);
  return (
    <main className="r4-spec">
      <header className="r4-row">
        <Brand />
        <h1>Controls</h1>
        <a className="r4-btn" href={`/lab/round-4?theme=${theme}`}>
          <ArrowLeft />
          Round 4
        </a>
        <a className="r4-btn" href="/lab/round-3/controls">
          Round 3, before <ArrowUpRight />
        </a>
        <a className="r4-btn is-soft" href={`?theme=${theme === 'dark' ? 'light' : 'dark'}`}>
          {theme === 'dark' ? <Sun /> : <Moon />}
          {theme === 'dark' ? 'Light' : 'Dark'}
        </a>
      </header>
      <p>
        A key is a flat fill that deepens under the pointer and dips a little when pressed. Nothing has a ledge, an outline or an offset shadow. A shadow means the thing floats over content. Only a confirmation is
        allowed to spring.
      </p>

      <ButtonStates />

      <section aria-labelledby="choose">
        <h2 id="choose">Choosing and filtering</h2>
        <p>A choice of one is a track with a paper thumb that slides. A filter that is on is a chip you can take off. A switch is for on or off.</p>
        <LiveChoices />
        <ChoiceStates />
      </section>

      <section aria-labelledby="menus">
        <h2 id="menus">Menus</h2>
        <p>A menu is paper with one soft shadow. A row is 8px inside a 12px menu. A deck is a small card wherever it is named, and a tick says which ones hold this card.</p>
        <div className="r4-loose">
          <LiveMenu say={toaster.announce} />
          <MenuStill />
        </div>
      </section>

      <section aria-labelledby="tray">
        <h2 id="tray">The tray and the Cards field</h2>
        <p>On a phone the deck being built rests on the field with its header showing, and opens over the lower half. The field stays at the bottom: type to search, press + or Enter to save.</p>
        <div className="r4-loose">
          <TrayStill open={false} />
          <TrayStill open />
        </div>
      </section>

      <section aria-labelledby="motion">
        <h2 id="motion">Try them</h2>
        <p>
          Press lands in 90ms and lets go on a spring. Save, add and pin swap their glyph on the same spring, and say what happened once. Words that change keep their width. Only transform and opacity move, a key
          press skips the motion, and with reduced motion nothing travels.
        </p>
        <LiveKeys say={toaster.announce} />
        <div className="r4-loose">
          <small>What a change says, once. Taking something away offers the way back, and waits while you point at it. A failure says so and offers another go.</small>
          <Toast className="r4-toast-still" toast={{ text: `Added to ${deck.name}`, open: true, n: 0 }} />
          <Toast className="r4-toast-still" toast={{ text: `Removed from ${deck.name}`, open: true, n: 0, action: { label: 'Undo', run: nothing } }} />
          <Toast className="r4-toast-still" toast={{ text: 'The browser blocked the copy', open: true, n: 0, tone: 'error', action: { label: 'Try again', run: nothing } }} />
        </div>
        <div className="r4-loose">
          <small>Small parts</small>
          {decks.slice(0, 4).map((d) => (
            <DeckLabel key={d.name} deck={d} />
          ))}
          <span className="r4-badge">Hand-picked</span>
          <span className="r4-row">
            <Kbd>/</Kbd> Search <Kbd>P</Kbd> Pin <Kbd>Esc</Kbd> Close
          </span>
        </div>
      </section>
      <Toast {...toaster} />
    </main>
  );
}
