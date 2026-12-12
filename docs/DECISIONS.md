# Decisions

Product and architecture decisions, newest first, with why and what followed. Short entries; the detail lives in the linked docs. Decisions 1–20 from the first roadmap (2026-10-24 to 2026-11-01) are a table in [`ROADMAP.md`](../ROADMAP.md) §8 and aren't repeated here except where they still steer.

**Dates.** Commit dates are local time (US Central); docs written the same evening often carry the next day's UTC date. Where they differ, both are given. **Status** is *decided* (the owner chose it), *default* (an agent chose it and the owner can reverse it) or *shipped* (in production).

**Adding one:** date, decision, why, consequences, links. Add a new entry rather than editing an old one; when one is reversed, add the new decision and mark the old one *superseded by* it.

---

## 2026-12-12 · Finding first: one search, one page key, import

*Decided (the owner said to proceed with search and import ahead of Milestone 2); shipped. The details are defaults.* Three parts of Milestone 3 were built before the extension work, because a bookmark manager that can't find a saved link from ⌘K, or take in the bookmarks someone already has, isn't one yet.

- **One matcher** (core `search.ts`) for ⌘K and Cards: every word must match, any order, accents ignored; title beats site beats address beats other text. ⌘K lists links, notes and tasks; Enter on a link opens the site, ⌘↵ its card.
- **One page key** (core `capture/urlKey.ts`) decides “already saved” in the web app, as it already did in memex-api.
- **Import is the one write outside the change log.** Batches of 200 through `links.createMany`, online only, safe to run twice. *Why:* the log sends one change at a time and stores each in the browser. No other write may copy this.
- **An import fetches nothing:** no previews, no Google favicons. Folders become decks with no home space; Pinboard tags are dropped while the tags UI is hidden.

Links: [`docs/import.md`](import.md) (with the list of defaults the owner can reverse).

## 2026-12-12 · Milestone 1 defaults

*Default, shipped; awaiting the owner's confirmation.* Chosen while building Decks; each is one line to change.

| Default | Where |
| --- | --- |
| A desktop lands on Decks; a phone keeps the Journal | `src/router/landing.ts`, `HomeRedirect` |
| Density: Compact on a desktop, Cozy on a phone | core `density.ts` (`defaultDensity`) |
| Share links expire in 30 days (7, 90 or never on offer) | `DEFAULT_DECK_SHARE_EXPIRY` |
| A deck made from Cards on All has no home space | Cards' Save as deck… |
| Dense rows are 44 px on touch screens, 34 px with a mouse | density styles |
| A share link is shown once: only its hash is stored, so it can't be shown again | memex-api `deckShares.ts` |

Links: [`docs/decks.md`](decks.md) → the choices the owner can reverse.

## 2026-12-11 · Decks, decisions 1–4

*Decided, shipped 2026-12-12 (commits dated 2026-12-11 local).*

1. **A deck is a light container, separate from spaces.** An ordered set of links opened together as tabs; an optional home space; links from any space; a link can be in many decks. *Why:* spaces are few and long-lived contexts; a working set of tabs changes more often and crosses spaces. *Rejected:* making spaces do it (they'd need order and would stop being contexts); saved views only (a filter has no hand-picked order).
2. **A desktop opens on a space's decks; the phone keeps the Journal** and gains a Decks tab. *Why:* the desktop is where tabs are opened; the phone is where things are captured.
3. **Open all without an extension.** One click opens every tab; when the browser blocks pop-ups, a launch list opens the rest one key press each, plus a one-time tip and Copy links. *Why:* works today in any browser; the extension comes later. What browsers actually did: [`docs/open-tabs.md`](open-tabs.md).
4. **Private, read-only share links** instead of “just sign in” on a borrowed browser, moved into Milestone 1. Hashed, revocable, expiring, identical 404 for every failure. *Why:* the point is opening your links where you aren't signed in.

*Consequences:* tables `decks`, `deck_links`, `deck_shares` (additive migration `20261212120000_add_decks.sql`); `kind` reserves `session` and `smart` for later; density and work mode so a working screen can calm the Memory Cards look. Links: [`docs/decks.md`](decks.md).

## 2026-12-11 · Refocus: a bookmark manager and a portable web context

*Decided (the owner's direction; recorded here for the first time).* memex is the bookmark manager the owner wishes they had, and a portable web context: open a project's links as tabs from any browser, and switch between projects or research threads. *Why:* the second-brain features (Journal, notes, tasks) diluted it; a review of memex as a bookmark manager the same day found saving strong and finding weak ([`VISION.md`](../VISION.md) → “Where it stands”). *Consequences:* Milestone 1 became Decks; the Journal stays but is secondary on a desktop; Cards is where you find and file, decks are where you work. “Portable web context”, not “portable profile”: it carries links, their order and what was last opened, never logins, cookies, history or extensions.

## 2026-12-11 · The phone web app is the main client

*Decided, shipped.* The web app installed on a phone opens on the Journal, uses the iPhone app's icon, puts the Cards field at the bottom within thumb reach, and saves from the share sheet through an iOS Shortcut that calls memex-api `POST /api/share` with an ordinary access token (256-bit, stored only as its hash, revocable in Settings). A desktop opened on Cards, then Decks from Milestone 1. *Why:* the PWA ships the same day; the iPhone app waits on TestFlight. Links: [`docs/phone-web-app.md`](phone-web-app.md), [`docs/ios-shortcut.md`](ios-shortcut.md).

## 2026-12-10/11 · Every save is instant

*Decided, shipped 2026-12-11.* Every write goes through a change log: on screen at once, kept on the device, sent behind it; offline and refused writes are handled without a spinner. Saving a link went from 2.2–2.6 s on an ordinary network (3.8–9.5 s on a slow one) to 20–40 ms; every action is checked under 50 ms on a slow network in CI. A polish pass followed (the Emil Kowalski design-engineering skills, added to the repo 2026-12-11), with layout shift at 0. *Why:* capture in about two seconds is a principle; waiting on the network broke it. Links: [`docs/instant-save.md`](instant-save.md).

## 2026-11-18/19 · The spaces row

*Decided, shipped.* A compact sticky bar on Cards, space boards and Tasks (↑ back to top, the pills, Pinned); pills fit the window with the rest under More; a drop tray opens on every card drag (every space, + New space, Pin); Edit spaces reorders and hides spaces (additive `profiles.position`, `profiles.hidden`). *Why:* filing by drag needed a target that's always in reach, and the pill row overflowed. Links: [`docs/spaces-row.md`](spaces-row.md).

## 2026-11-18 · Pinned sites behind one gold button

*Decided, shipped.* One gold Pinned button opens a launcher (design C): a space's pins inside a space, the global ones elsewhere; ⌥1–9 opens them; drag to reorder or out to unpin; drop a card on the button to pin it (`pin_position`). *Why:* pins in the navigation cluttered it. Links: [`docs/pinned-sites.md`](pinned-sites.md).

## 2026-11-17 · One look: Memory Cards

*Decided, shipped.* Memory Cards became the only look; the classic Pastel Sky look was retired with its toggle (`?look=classic` is ignored, its browser keys cleared). *Why:* two looks doubled every UI change. The last classic build is tag `classic-design-final` / branch `archive/classic-design`; don't delete or move either. Links: [`design/memory-cards/SHIPPED.md`](../design/memory-cards/SHIPPED.md), [`design/README.md`](../design/README.md).

## 2026-11-16 · Memory Cards navigation and space colours

*Decided (design pass 2 dated Nov 16; built and committed 2026-11-17).* A top bar with space pills on a desktop, space tiles on a phone; the docked Journal panel cut; space colours chosen by the user (additive `profiles.color`, migration `20261116120000_add_space_color.sql`). Links: [`design/memory-cards/SHIPPED.md`](../design/memory-cards/SHIPPED.md) → “Choices made along the way”.

## 2026-11-04 · Brand: Joyful Systems

*Unverified date.* memex belongs to the Joyful Systems brand, “Make work feel like play”: a memory toy whose saves are memory cards and save files, and a shared memory bank for the owner and many agents. The repo first records this in [`design/memory-cards/README.md`](../design/memory-cards/README.md) (committed 2026-11-17), which calls it “only a design idea” and mentions “the Nov 4 hold”; Memory Cards then shipped on it. The abstract design language is older ([`JOYFUL_SYSTEMS.md`](../JOYFUL_SYSTEMS.md), 2026-09-07).

## 2026-11-01 · v1 scope (ROADMAP decisions 18–20)

*Decided, shipped 2026-11-02* ([`docs/v1-signoff.md`](v1-signoff.md)).

- **18:** v1 stays on Supabase + Cloudflare Workers: capture → app → hosted MCP, single user, the Expo app on TestFlight, the walk-away export. Leaving Supabase, the Tauri app and embeddings are v2.
- **19:** the MCP server lives on memex-api; agents add things, changes to existing things arrive as Inbox proposals, no tool deletes.
- **20:** the Expo app talks to Supabase through `packages/core` with RLS; memex-api stays focused on capture and MCP.

Links: [`ROADMAP.md`](../ROADMAP.md) §5 “Releases”, §8; [`docs/mcp.md`](mcp.md).

## Before 2026-11-01

Decisions 1–17 (feed direction, where the vault lives, Tauri, images in the vault, capture scope, MCP auth order, filing, the space page, Library views, the phone tab bar, the notebook Journal and more): [`ROADMAP.md`](../ROADMAP.md) §8, with the as-built docs [`docs/space-page.md`](space-page.md), [`docs/library-views.md`](library-views.md), [`docs/journal-17b.md`](journal-17b.md).
