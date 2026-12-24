import Sheet from './Sheet';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl';

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Everything',
    rows: [
      ['/', 'Search everything'],
      ['↵', 'Save what you typed, or stack a chip'],
      [`${MOD}↵`, 'Save as a note'],
      ['X', 'Stage the card under the pointer'],
      [`${MOD} click`, 'Stage a card'],
      ['⇧ click', 'Stage a range'],
      [`${MOD}A`, 'Stage all on screen'],
      ['T', 'Open or collapse the tray'],
      ['S', 'Save the tray as a new deck'],
      ['A', 'Add the tray to a deck…'],
      ['O', 'Open the card'],
      ['⇧O', 'Open the staged cards'],
      ['D', 'Cozy, Compact or Dense'],
      ['J', 'Timeline'],
      ['⌫', 'Delete the staged cards, with Undo'],
      ['Esc', 'Stop staging, then clear the search'],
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
