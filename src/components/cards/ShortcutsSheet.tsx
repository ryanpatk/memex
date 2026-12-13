import Sheet from './Sheet';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl';
const ALT = IS_MAC ? '⌥' : 'Alt ';

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Everything',
    rows: [
      ['/', 'Search everything'],
      ['↵', 'Save what you typed, or stack a chip'],
      [`${MOD}↵`, 'Save as a note'],
      ['S', 'Save as deck'],
      ['A', 'Add to deck…'],
      ['X', 'Pick the card under the pointer'],
      ['⇧ click', 'Pick a range'],
      [`${MOD}A`, 'Pick all on screen'],
      ['O', 'Open the card'],
      ['⇧O', 'Open the picked cards'],
      ['D', 'Cozy, Compact or Dense'],
      ['J', 'Timeline'],
      ['⌫', 'Delete the picked cards, with Undo'],
      ['Esc', 'Stop picking, then clear the search'],
    ],
  },
  {
    title: 'Decks',
    rows: [
      ['↵', 'Open the link'],
      ['⇧O', 'Open the deck’s tabs'],
      ['⇧↑↓', 'Move a link in the deck'],
      ['⌫', 'Hide or take out, with Undo'],
      ['D', 'Cozy, Compact or Dense'],
    ],
  },
  {
    title: 'Anywhere',
    rows: [
      [`${MOD}K`, 'Go anywhere'],
      ['?', 'These keys'],
      [`${ALT}1–9`, 'Open a pinned site'],
      ['⇧←→', 'Move the focused pin'],
      ['N', 'New task, on Tasks'],
      ['␣', 'Tick a task'],
    ],
  },
];

/** Keys: Everything, Decks, Anywhere. */
const ShortcutsSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => (
  <Sheet open={open} onClose={onClose} title="Keys" width={1120}>
    <div className="mc-keys-grid">
      {GROUPS.map((group) => (
        <section key={group.title}>
          <h3 className="mc-h3">{group.title}</h3>
          <dl className="mc-keys-list">
            {group.rows.map(([key, what]) => (
              <div key={key} className="mc-keys-row">
                <dt>
                  <kbd className="mc-key" style={key.length > 2 ? { fontSize: 20 } : undefined}>
                    {key}
                  </kbd>
                </dt>
                <dd className="mc-body">{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  </Sheet>
);

export default ShortcutsSheet;
