# Opening a deck's tabs

How Open all works (Milestone 1, `docs/decks.md`) and what browsers actually do with it, measured on 2026-12-12. The code is `src/utils/openAll.ts` and `src/components/decks/LaunchSheet.tsx`; `scripts/check-open-all.mjs` checks the logic with `window.open` stubbed.

## The approach

1. **One click handler calls `window.open(url, '_blank')` for every link, synchronously, first to last.** Browsers let a page open new tabs only while a click or key press is being handled, so everything happens inside it.
2. **Blocked calls are detected by their return value:** `null` means the browser's pop-up blocker said no. `'noopener'` is *not* passed as a window feature, because with it `window.open` returns `null` even when the tab opened, and blocking couldn't be told apart. Instead the returned window's `opener` is cut straight away, so the new page can't reach memex.
3. **Only http and https URLs are ever opened** (core `openableUrl`): never `javascript:`, `data:`, `file:` or anything else, from Open all or from a row. A row whose link isn't http(s) has no `href` and does nothing.
4. **More than 20 asks first** (“Open 25 tabs?”), and the sheet's own button is a fresh click, so the browser still lets it open them.
5. **All opened:** a toast, “Opened 6 tabs.” **Some blocked:** the launch sheet: the links still to open in order, the next one focused. **Enter** (or a tap) opens it; each press is a new user gesture, which the blocker allows. A count (“3 of 6 open”), **Skip**, **Done**, **Copy links** (plain, one URL per line) and **Copy as Markdown**. The first time the sheet shows, a tip explains how to allow pop-ups for memex in Chrome, Safari and Firefox; it's remembered in localStorage (`memex.openAll.tipDismissed`) and never repeats. Nothing asks for a permission programmatically.
6. **On a computer, the launch sheet opens each tab *behind* memex** (a ⌘/Ctrl-click, as `openUrlInBackgroundTab` does), so memex stays in front and Enter, Enter, Enter goes down the list. When the first batch was blocked, the one tab the browser let through is closed again at once and the list starts from the first link. That is what makes the final order right (below). On a phone each opens in front, as a phone does.
7. The sheet is a native `<dialog>` (`Sheet`): labelled, focus trapped and given back to the button you pressed, Esc closes it, reduced motion fades.

## What Chrome does (measured)

Chrome for Testing 159.0.8154.59 (the same engine as Chrome 159), a fresh profile with Chrome's normal pop-up blocker, on this Mac. The production build ran against the local stand-in API (`scripts/lib/fake-supabase.mjs`) with a deck of 6 invented links (`https://example.com/?memex-open-test=1…6`). Clicks and key presses were real input events through the DevTools protocol (trusted, so they count as user gestures), and the tab strip's order was read with `chrome.tabs` from a small local probe extension. The script is kept in the session notes, not the repo.

| Case | One click on Open 6 tabs | Then | Final tab order |
|---|---|---|---|
| **Pop-ups allowed** for the site | 6 tabs open, the last in front. Toast: “Opened 6 tabs.” | nothing | memex · 1 · 2 · 3 · 4 · 5 · 6 ✓ |
| **Pop-ups blocked** (Chrome's default), first version | 1 tab opens *in front*; Chrome shows its blocked icon. Back on memex: “Opened 1 of 6.” | 5 × Enter, each opening a tab in front | memex · 6 · 5 · 4 · 3 · 2 · 1 ✗ |
| **Pop-ups blocked**, as shipped | The one tab Chrome let through is closed at once; memex stays in front with “Open 6 tabs. Your browser blocked the tabs. Press Enter to open each one: they open behind this tab, in order.” | 6 × Enter, each opening a tab behind memex | memex · 1 · 2 · 3 · 4 · 5 · 6 ✓ |

Why the first version came out backwards: Chrome puts a tab a page opens after the other tabs that page opened, but **forgets those when you switch tabs**. Each tab opened in front took you away from memex; coming back made Chrome forget, so the next tab landed right after memex, ahead of the earlier ones. Tabs opened behind memex never take you away, so Chrome keeps them in order. One click with pop-ups allowed opens them all at once, first to last, in order.

Quirks seen: with pop-ups blocked, Chrome lets exactly one `window.open` through per click and blocks the rest of that click. Allowing pop-ups for the site (the tip's steps) makes Open all one click from then on.

## What Safari does

- **Safari 27.2 on the Mac: not measured.** Driving Safari needs “Allow remote automation” in Safari's Developer settings (safaridriver refused: “You must enable ‘Allow remote automation’…”), and that's a setting on Ryan's Mac that this run didn't change. Nothing here is guessed: the code opens first to last in every browser, and the launch sheet opens tabs behind memex on a Mac as in Chrome. **To check:** Safari → Settings → Advanced → “Show features for web developers”, then Developer → “Allow remote automation”, and run Open all on a 6-link deck with pop-ups blocked and allowed (Safari → Settings for This Website… → Pop-up Windows).
- **iOS Safari (iPhone simulator, iOS 26.4, Block Pop-ups on by default), the public share page:** tapping Open 6 tabs opened **1** tab, in front. Back on memex (via the tab switcher) the sheet said “Opened 1 of 6. Your browser blocked the rest. Tap to open the next one.”, with the pop-up tip. Each tap on the next row opened that link in a new tab, in front. The automated run reached 3 of 6 before its taps started landing in the wrong place after tab switches (the test, not the app). The tab order couldn't be read: every invented link has the same page title and the simulator's tab overview shows only titles. On a phone the list is the way: allow pop-ups (Settings → Apps → Safari → Block Pop-ups off) to open everything with one tap.

## Not done

- Firefox wasn't measured (not installed here).
- Opening behind memex uses the same synthetic ⌘/Ctrl-click as the pinned sites; a browser that ignores it opens the tab in front, which still works, and the order may then come out as in the first Chrome row.
