# The staging tray

One place to gather cards and do something with them: make a deck, add to a deck, open them as tabs, copy them, or delete them. It replaced three things on 2026-12-23: the selection bar, the Deck Builder (the right-side panel and the phone's tray behind `?build=`) and the drop tray that opened on a drag. Decision: [`DECISIONS.md`](DECISIONS.md) → “One staging tray; Pinned and To-Read are decks”.

## Staging

A staged card is a selected card: the set lives in the Zustand store as `selectedItemKeys` (item keys, `link:<id>`, `note:<id>`, …), in the order they were staged. Pure rules in core `staging.ts` (`stageKeys`, `unstageKeys`, `toggleStaged`, `moveStaged`, `stagedLinkIds`, `parseStagedState`, `suggestStagedDeckName`); the store's `stageItems`, `unstageItems`, `moveStagedItem`, `clearItemSelection`.

Ways in, all on Everything:

- **X** on the card under the pointer; **⌘/Ctrl-click** a card; **Shift-click** for a range; **⌘/Ctrl A** for every card on screen (the grid's order, not the DOM). A long press on a phone, or View → Select cards, as before.
- The **+** key on a card (top right, on hover or focus; `.mc-card-stage-btn`), a check once staged.
- **Stage** in the open card (`hg-open-stage-btn`).
- **A drag** of any card: a drop zone (`.hg-tray-drop`) slides in on the right edge; dropping stages the card. A drop on the open tray stages it too. On a phone the drag is a long press and move (`POINTER_STAGE_*` events in `src/utils/itemDrag.ts`).

A staged card wears the accent: a hairline ring and a check in the corner (`is-staged`), in every density and layout. Esc leaves the picking mode but keeps what's staged; Esc again clears the search.

The first staged card opens the tray; Clear or the last card leaving shuts it. The staged set is kept in `sessionStorage` (`hg-staged-v1`, `src/store/stagingStorage.ts`), so a reload or a trip to a deck's page and back keeps it; a new tab starts empty. Cards deleted elsewhere drop out once the list has loaded (notes, tasks and jots too).

## The tray

`src/components/staging/StagingTray.tsx`, mounted once in `MemexShell`; styles in `src/styles/hypergarden/tray.css`.

- **Desktop:** a panel on the right, over the cards (it never pushes the grid, so nothing shifts), its top just under the search head (`--hg-tray-top`). **T** collapses it to a pill at the bottom right (“N staged”) and opens it again. Back to top, the scroll rail and the toasts step left of the panel.
- **Phone:** a pill above the search field (44 px tall); it opens a bottom sheet with a scrim. Focus moves to the sheet's heading; Esc or the chevron closes it and focus goes back to the pill.
- **Header:** the count (`aria-live`), Clear, Collapse.
- **List:** each staged card as a compact row (thumbnail or favicon, title, site), virtualized past a screen (52 px rows). Reorder by the grip (pointer drag) or the arrow keys, Home and End; × takes a card out.
- **Footer:**
  - **Save as new deck:** a colour dot (a menu of the deck colours, or none) and a name field, its placeholder named from what's staged (`suggestStagedDeckName`); Enter makes a hand-picked deck of the staged links in tray order, empties the tray and toasts “Deck “…” made · N links” with Open, Open tabs and Undo (Undo deletes the deck and stages the cards again). **S** with cards staged puts the cursor in this field.
  - **Add to existing deck…:** the deck picker (search, Create “…”, “Already in…”); adding empties the tray. **A** opens it.
  - With `?build=<deckId>` in the address (old Deck Builder links, a deck's “Add cards”), a first row offers **Add N to “Deck”**, and an × to stop.
  - **Open N** (tabs, through `openAll`), **Copy** (URLs or a Markdown list; **Share** on a phone), **Delete…**, which asks first (Cancel · Delete) and then deletes with one Undo.
  - Only links go in a deck; when notes, tasks or jots are staged the tray says how many aren't links.

Writes go through `src/data/writes.ts` like everything else (`createDeck`, `addToDeck`, `deleteDeck`); `stagingActions.ts` holds the pure steps (`stagedDeckLinks`, `saveStagedAsDeck`, `addStagedToDeck`) with their tests.

## Checks

- Unit: `packages/core/src/staging.test.ts`, `src/store/staging.test.ts`, `src/components/staging/stagingActions.test.ts`; `src/components/cards/hiddenForNow.test.ts` pins down that Pinned and To-Read are gone from the interface.
- Browser: `scripts/check-everything.mjs` (X, Esc, Clear, ⌘A; Back to top and the rail beside the panel and above the pill; phone sheet), `scripts/check-decks.mjs` (drag to the drop zone, a reload keeps the tray, `?build=`, save as a new deck, S, A), `scripts/check-instant.mjs` (add three to a deck, delete three), `scripts/check-open-all.mjs` (Open 3), `scripts/check-spaces.mjs` (a real drag in Grid, List and Table), `scripts/check-popovers.mjs` (the picker from the tray).

## Choices the owner can reverse

- The tray floats over the cards rather than narrowing the grid (no layout shift, no column changes at 20,000 cards).
- The staged set lasts the tab's session, not across tabs or devices.
- Esc keeps what's staged (only Clear, saving, adding or deleting empties the tray).
- T is the key for the tray (it was free).
- Adding to an existing deck empties the tray, as saving a new deck does.
