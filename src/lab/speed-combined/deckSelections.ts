/** How the list marks the open deck (`?deckSel=`): options.css draws them. */
export const DECK_SELECTIONS = [
  ['tick', 'Tick', 'The card’s own edge, and one blue corner.'],
  ['tint', 'Tint', 'The edge turns blue at 1px, over a faint blue fill.'],
  ['label', 'Label', 'The card’s own edge, and a small “Selected” in mono.'],
] as const;
