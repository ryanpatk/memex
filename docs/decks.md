# Decks

Milestone 1 (2026-12-12): memex as a portable web context. From any browser, even one that isn't signed in, open a project's links as tabs, in the order you left them. A **deck** is an ordered set of links you open together: cards are what you save; a deck is a hand you deal into tabs (CONTEXT.md → Deck).

## What a deck is

- A light container, separate from spaces. A deck may have a **home space** (it shows with that space and takes its colour) or none (“Across spaces”), and it may hold links from any space. One link can be in many decks; each deck's order is its own.
- Deleting a space never deletes a deck: it just loses its home. Deleting a link takes it out of every deck. Deleting a deck leaves its links in Cards.
- `kind` is `manual` today. `session` (made from a browser window) and `smart` (a saved search) are reserved by the database constraint so a later milestone needs no migration; nothing uses them yet.

## Where decks are

| | |
|---|---|
| `/decks` | The chosen space's decks (the space pills work as on Cards; the choice is remembered on this device). **All** shows every deck in home-space order, the ones without a home last; each is a small memory card (name, the first five links’ icons, a label strip naming its home space or “Across spaces” with the link count). Desktop: the list on the left, the chosen deck on the right. Phone: the list, then each deck as a page of its own with ← Decks. |
| `/decks/:id` | One deck (with `?space=` keeping the list's space on a desktop). |
| `/d/:token` | A deck's private read-only share link (below). Public, outside sign-in. |

**Landing (decision 2):** a desktop opens on `/decks`: the installed app's `/home`, and signing in when no page was asked for (`src/router/landing.ts`, `HomeRedirect`). A phone keeps the Journal as home. Journal and Cards stay one click away in the top bar, which now reads Journal · Cards · **Decks** · Tasks; on a phone that's the bottom tab bar, with the + beside it (it fits at 375px).

**⌘K** lists decks as a group: Enter opens the deck's page, **⌘↵ (Ctrl+↵) opens its tabs** (a key press counts as a click to the browser).

## Making and arranging decks

- **+ New deck** on the Decks page: inside a chosen space it gets that home; its name is ready to type.
- **Save as deck…** in Cards' selection bar: a new deck, or add to one you have. Selection survives filters and search, so a deck across spaces is: select, change space or search, select more, Save as deck…. A new deck made from Cards gets the space Cards shows as its home (none on All).
- **Add to deck…** in an open card's •••.
- **Drag cards** onto a deck in the Decks list, or onto the open deck.
- The drop tray (it opens on every card drag) doesn't list decks: it would need its own section and sizes for a second kind of target. Dragging onto the Decks page does the job; noted as a follow-up.

On the deck page: the name renames in place (click it); **Open N tabs**; the density switch (this deck's own); ••• with Copy links, Copy as Markdown, Share link…, Move to space…, Delete deck. The links are rows: number, icon, title, host, and the saved date on hover. Enter or a click opens one. **Reorder** by dragging a row or with **Shift+↑/↓** on a focused row (Keys sheet → Decks); **take one out** with its × or Delete, with Undo. Deleting a deck hides it at once and goes for good after the 6-second Undo window, like every delete.

## Data

Migration `supabase/migrations/20261212120000_add_decks.sql` (additive: three new tables; nothing existing changed):

- `decks`: `name` (1–80), `space_id` (home, `ON DELETE SET NULL`), `kind` (`manual` · `session` · `smart`), `query` (unused), `layout` jsonb (`{ density? }`), `position`, `last_opened_at`, timestamps. Its `updated_at` trigger ignores `last_opened_at`: opening a deck isn't editing it.
- `deck_links`: `deck_id`, `link_id` (both cascade), `position` (1…n), `section` (unused), unique `(deck_id, link_id)`. Order works like pin order (core `pins.ts`): a move renumbers 1…n and writes only the rows whose number changed.
- `deck_shares`: `deck_id`, `token_hash` (unique), `label`, `expires_at`, `revoked_at`, `last_viewed_at`. Revoking sets `revoked_at`; nothing is deleted.

RLS owner-only on every verb of all three; the same-owner triggers refuse a deck link to another user's deck or link, a share of another user's deck, and a home space that isn't the owner's, whoever writes (the API uses the service role). pgTAP: `supabase/tests/decks.test.sql` (24 checks; `scripts/test-db.sh --since 20261212000000`).

Core (`@memex/core`): types in `types.ts`; the model in `decks.ts` (order, grouping by space, counts, adding after the last, moves, Open all's URL rules, copies, share token shape and limits, the public JSON); density in `density.ts`; the `Repository` areas `decks`, `deckLinks`, `deckShares` (Supabase and memory adapters); change-log tables `decks` and `deckLinks` (deck links are joins keyed `<deck> <link>`, removed with their deck or link; a deck waits for a new home space). Web writes in `src/data/writes.ts`: `createDeck`, `renameDeck`, `updateDeck`, `markDeckOpened` (quiet), `deleteDeck`, `addToDeck`, `removeFromDeck` / `putBackInDeck` (Undo), `reorderDeck`. Every one shows in the next frame, is kept on the device and sent behind it, and fetches no list again (`scripts/check-decks.mjs`).

Vault: `decks/<id>.json` (name, home space, layout, the link ids in order); share links are never exported (`docs/vault-format.md`).

Demo data (`VITE_MEMEX_FIXTURES=1`): three invented decks, two at home in a space and “Morning reading” across three spaces. Worst-case data has a deck at the 80-character limit holding every link, an empty one, a one-letter one and one in the longest-named space.

## Open all

One shared utility (`src/utils/openAll.ts`, the launch sheet `components/decks/LaunchSheet.tsx`) for the deck page, Cards (the selection bar's Open N and the View panel's Open all N when something is filtered), ⌘↵ in ⌘K and the public page. Only http(s) URLs are ever opened. More than 20 asks first. What browsers actually do, and why the launch sheet opens tabs behind memex on a computer: `docs/open-tabs.md`. Opening a deck sets its `last_opened_at`.

## Density

**Cozy** (the Memory Cards look, unchanged), **Compact** (a smaller grid: a 16:10 picture or none, a two-line 15px title, the label strip kept, 28px tall, in the space's colour; 20px corners, a 20px gap between cards) and **Dense** (the List, tightened to 34px rows: icon, title, host, space dot, date; 44px on a touch screen so a finger still has a target). Table stays its own layout and isn't offered on phones.

- **Where:** the View panel (Cozy · Compact · Dense), the quick toggle beside Cards' ••• on a desktop (on a phone it's in the View panel), the Decks page header, each deck page, the public page; **D** cycles it (Keys sheet).
- **Stored:** per device in localStorage (`memex.density`), read before the first frame so nothing shifts. A saved view may carry its own (`definition.density`, read forgivingly; opening the view applies it, like its layout); a deck may carry its own (`decks.layout.density`, set by its switch and the D key on its page). No migration.
- **Defaults:** a phone starts **Cozy** (one column; Compact is two); a desktop starts **Compact**. Each is one line in `packages/core/src/density.ts` (`defaultDensity`, `GRID_MIN_COLUMN`).
- **Work mode** (Compact and Dense): no card-drop animation or “✓ Saved” stamp, no cue sounds (hover ticks included), no hover lift or press travel, smaller radius and type. Space colours (the label strip, jots and notes), the gold pin, pills and wording stay. Colour is never an edge down the left side of a card or row: the first Compact did that and it was taken out (2026-12-12). Cozy is byte for byte the look it was.

## Share links

A private, read-only, revocable link to one deck, for a browser you aren't signed in to (decision 4).

**Making one** (deck ••• → Share link…): memex-api `POST /deck-shares` with the app's Supabase session (checked by Supabase Auth, not by parsing a JWT; extension and agent tokens are refused). The server checks the deck is yours, makes 32 random bytes into `mxd_` + base64url, stores only the SHA-256, and returns the token once (`Cache-Control: no-store`, never logged). Expiry 7, 30 (the app's default) or 90 days, or never; an optional label. At most 5 live shares per deck and 50 per user. The sheet shows the link once with Copy and says it can't be shown again and that anyone with it sees the deck's titles, links and icons. It lists each share (label, made, expires, last viewed) with Revoke, which goes straight to the database through RLS, so it works even if memex-api is down.

**Reading one:** `GET /share/decks/<token>` (`api/src/publicDeck.ts`), before the access-token check and after the per-IP limiter, then its own `SHARE_RATE_LIMITER` (30 a minute per IP) before any lookup. A malformed token is a 404 without touching the database. The share is found by hash where not revoked and not expired; the deck and its links are read scoped by the share's owner as well as the deck. The answer is `{ name, links: [{ title, url, favicon_url }] }` in order, from an explicit column list: no ids, users, spaces, notes, tags, dates or pictures; only http(s) URLs; an empty title becomes the host. **Every failure is the same 404** (unknown, malformed, revoked, expired, deleted deck, and a database error). Headers on every answer: `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, CORS `*` for GET without credentials. `last_viewed_at` is set at most once a minute, best effort.

**The public page** `/d/:token` (`src/pages/SharedDeckPage.tsx`, its own chunk) sits outside the app's providers: no session, no query cache, nothing stored. (The app's Supabase client still starts with the bundle, as on every route, but nothing on this page reads it.) It shows the name, “Shared read-only deck”, the rows, Open N tabs (the same Open all), Copy links and each link (`rel="noopener noreferrer"`). It adds noindex and no-referrer meta tags; `public/_headers` sends the same headers for `/d/*`. Every failure reads “This link isn't available.” The token goes into no title, log or error report.

## Checks

- `scripts/check-decks.mjs` (61): landing (desktop `/decks`, phone Journal), the phone's Decks tab and deck page, new deck, rename, Save as deck… across two spaces, Add to deck…, reorder by keyboard and drag, take out and Undo, delete and Undo then for good, ⌘K; every write on screen in under 50ms on a slow network, once on the server, no list fetched again; a share link made in the app, its public page with no session (reads only the share), revoke, and the same “isn't available” for a made-up link.
- `scripts/check-open-all.mjs` (28) and `scripts/check-density.mjs` (36): below and above. Unit tests: `packages/core/src/decks.test.ts`, `src/utils/openAll.test.ts`, `api/src/deckShares.test.ts`, `api/src/publicDeck.test.ts`.

## Choices Ryan can reverse

- Desktop lands on Decks (`src/router/landing.ts`, `HomeRedirect`).
- Density defaults: Compact on a desktop, Cozy on a phone (`defaultDensity`).
- Share expiry default 30 days (`DEFAULT_DECK_SHARE_EXPIRY`).
- A new deck made from Cards on All has no home space.
- Dense rows are 44px on touch screens (34px with a mouse).

## Not in this milestone

Smart (saved-search) decks and decks made from a browser window; the extension's tab groups, save-window and the web-to-extension bridge; “Recently opened” across browsers; pairing a browser by phone; phone-as-remote; MCP deck tools; notes inside decks; links.note, import, one-search, dedupe changes, link health and page text; the iPhone app (unchanged).
