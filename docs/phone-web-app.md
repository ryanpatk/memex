# The installed web app on a phone

memex on Ryan's phone is mostly the web app added to the home screen (2026-12-11). Phone width is 760px and under (`src/utils/phone.ts`, the same line `shell.css` draws).

- **It opens on the Journal.** `/home` is the manifest's `start_url`, and an icon keeps the address it was added with, so the choice is made by `src/router/HomeRedirect.tsx`: the Journal on a phone, Cards on a desktop (and for an old `/home?link=…` link). Nothing remembers the last tab: bringing the app back keeps the page it was on, and only a fresh start comes through `/home`.
- **The whole screen.** An installed iOS app with a see-through status bar is told its window is one status bar shorter than it is (`dvh`, `innerHeight`), which left a dead strip along the bottom. In `display-mode: standalone` the page is `100vh` tall (`src/index.css`), which gets it back.
- **The keyboard** (`src/hooks/useKeyboardInset.ts`): `--mc-kb` is how much it covers and `html.has-keyboard` says it's up. The shell ends where the keyboard begins, sheets sit on top of it, the tab bar hides, and the page iOS slides up under the clock is slid back. “Covered” is measured against the tallest the window has been, because an installed app's `innerHeight` shrinks with the keyboard. Scroll positions are set, never `scrollBy`: iOS applies a relative scroll twice while the keyboard moves.
- **Saving.** The + beside the tab bar (`PhoneCapture`) opens Save something from any page. **Paste** (`PasteButton`, fingers only) is in the Journal's composer, the Cards field and that sheet: in the first two a link saves at once, so it's Paste, the phone's own “Paste”, done.
- **Sheets** (`Sheet`, `useSheetDrag`, rules in `sheetDrag.ts`): swipe down from anywhere that isn't scrolled or being typed in; it follows the finger, closes on a flick or past 30% of its height, and can be caught on its way. They slide down however they close. Reduced motion fades.
- **The current tab** again: its top, or the Journal's newest entry (`scrollPageHome`); already there, it drops the filters.
- **Long names** (`useFitHero`): a hero steps down until its name fits two lines, 24px at the least. The iPhone app's `fitTitle` is the same idea.
- **Focus rings** are off while you touch and back with the first Tab (`touchFocus.ts`).

Check it in a simulator's installed web app, not Safari: the strip and the keyboard are only wrong there. `VITE_MEMEX_FIXTURES=1 npm run dev`, then Share → Add to Home Screen on iOS 26 or later (iOS 18's simulator may say web apps open in the browser).
