# Decks

A **deck** is a set of cards you keep together and open as tabs. Since Milestone A (2026-12-12) decks are the only way to organise memex: **Everything** is the one searchable view of every card, and making a deck takes one key. Milestone 1 (2026-12-12) built decks as hand-picked sets with Open all and share links; this page describes them as they are now. Decisions: [`DECISIONS.md`](DECISIONS.md) → “Everything + Decks (Milestone A)”.

## One kind of deck

A deck's cards are:

> what its **rule** matches + cards **added by hand** − cards **hidden** from the rule

- The **rule** is a search (the same words, operators and chips as Everything's search bar), kept in `decks.query`. A deck with a rule follows that search: new saves that match show up by themselves. Since 2026-12-13 a rule can say who posted and what kind: `from:@lee_sample` follows that author's posts (the header reads `Follows from @lee_sample`), `type:post` follows every saved post, and a word in a rule also matches a link's excerpt ([`link-content.md`](link-content.md)). A post saved before then matches `from:` by the handle in its address.
- A deck with no rule is **hand-picked**: only what you put in it.
- **Hidden** cards are ones the rule matches that this deck leaves out. They are never shown, opened or shared.
- **Freeze** (deck •••, with the line “Freeze keeps these cards and stops following the search”) writes the deck's current links in as hand-added and clears the rule, with Undo. Notes and tasks the rule matched leave on Freeze: only links can be added by hand.
- The interface has no “smart” and “manual” kinds. `decks.kind` is written `smart` when a rule exists and `manual` otherwise, but the app reads the rule, never the kind.

The deck page says what it is in plain words under the name: `Follows “ramen” · 2 added · 1 hidden`, or `Hand-picked · 12 cards` (core `deckSummary`).

Core works every deck out (`packages/core/src/deckRules.ts`: `evaluateDeck`, `createDeckIndex`): membership, order (hand-placed rows by position, then rule matches), which decks a card is in, and `deck:` in a search. The app, memex-api's share links and the tests all use it, so they can't disagree. A rule that names another deck can't loop.

One link can be in many decks. Deleting a link takes it out of every deck; deleting a deck leaves its cards in Everything.

## Where decks are

| | |
|---|---|
| The deck strip (`/everything?show=decks`; `/decks` redirects here) | Hypergarden's one layout ([`design/hypergarden/README.md`](../design/hypergarden/README.md)): every deck in a row across the top of Everything, the ones opened last first (then by position), with a **Filter decks…** field and **+ New deck**. No folders, no groups. Each deck is a small memory card: name, `Follows …` or `Hand-picked`, how many cards, its colour on the label strip, and a drop target for dragged cards. The order holds still while it's shown. The top bar's **Decks** toggle shows and hides it. |
| `/decks/:id` | One deck's details, opened from ⌘K, a toast's **Open**, or a link. Its **Add cards** goes to Everything with `?build=<id>`, so the staging tray offers **Add N to “Deck”**. **← Everything** on top returns to the Everything you left (the browser's Back, so filters and scroll come back); opened cold it goes to Everything. Deleting the deck that's open stays on the page so its Undo works. |
| `/d/:token` | A deck's private read-only share link (below). Public, outside sign-in. |

The top bar has no tabs (2026-12-23): the wordmark, **Go to** (⌘K), the light/dark key and the account. **⌘K** lists decks: Enter opens the deck's page, **⌘↵ (Ctrl+↵) opens its tabs**. On Everything, the **Decks ▾** chip filters to one deck, to any deck, or to **No deck** (`in:loose`; it was the Loose chip), `deck:<name>` does the same from the keyboard, and each card's label strip names the first deck that shows it (“+N” for more; “Loose” for none). What was Pinned is a hand-picked deck named **Pinned** (and To-Read would have been a **To-Read** deck), [`staging-tray.md`](staging-tray.md).

A deck's **colour** is its own (`decks.color`, eight colours under •••), else the colour of the space it came from, else neutral. It goes on the label strip and dots, never on an edge or a band.

## Making a deck

- **S** on Everything: **Save as deck**.
  - With a search and nothing staged, the deck follows that search.
  - With cards staged, S puts the cursor in the staging tray's **Save as new deck** field instead: Enter makes a hand-picked deck of the staged links, in tray order ([`staging-tray.md`](staging-tray.md)).
  - A small panel asks for the **Name** (filled in from the search words, else the most common site, else “New deck”) and has one switch, **Keep following this search**, with a caption that says what Off means (“a fixed set of these 23”). **Make deck ↵**.
  - You stay where you were. A toast says `Deck “Ramen” made · 23` with **Open**, **Open tabs** and **Undo**.
- **A**: **Add to deck…** for the staged cards (the tray's **Add to existing deck…**), or the card under the pointer. Type to filter, the decks opened last come first, Enter picks, and `Create “<what you typed>”` makes a new one. A card the deck already shows stays as it is (“Already in …”). Undo takes back out only what it put in. A panel on a desktop, a sheet on a phone.
- **The staging tray** (replaced the selection bar, the Deck Builder and the drop tray on 2026-12-23): `N staged · Clear`, the staged cards, **Save as new deck**, **Add to existing deck…**, **Open N**, **Copy**, **Delete…**. **X** stages the card under the pointer, ⌘/Ctrl-click one, Shift-click a range, ⌘/Ctrl A everything shown; a card's **+** and the open card's **Stage** too. A pill and a bottom sheet on a phone. [`staging-tray.md`](staging-tray.md).
- **Drag** a card anywhere: a drop zone slides in on the right edge and the drop stages it.
- **New deck**: the tray's Save as new deck, S on a search, an open card's **+ Deck**, and Import bookmarks (folders become decks, [`import.md`](import.md)).

Only links are added by hand. Notes and tasks get into a deck through its rule. Jots can't be in a deck.

## The deck page

The name renames in place; **Open N tabs**; this deck's own density; ••• with Copy links, Copy as Markdown, Share link…, Freeze (when it has a rule), Colour, Delete deck. Rows: number, icon, title, host. Enter or a click opens one.

- **Taking a card out** (its ✕, or Backspace on a focused row): a rule match is **hidden**; a hand-added card is **removed**; a hand-added card the rule also matches is hidden, or it would come straight back. Every one has Undo.
- **`N hidden · Show`** at the foot lists the hidden cards with **Put back**.
- **Reorder** by dragging a row or **Shift+↑/↓**. Moving a rule match pins it in place as a hand-added row.
- **⇧O** opens the deck's tabs; **D** changes density.
- Deleting a deck hides it at once and goes for good after the 6-second Undo window, like every delete.

## Decks made from spaces

Spaces folded into decks (decision 1 of Milestone A). **Phase 1, additive:** migration `20261213120100_spaces_to_decks.sql` defines `public.memex_fold_spaces_into_decks()` and runs it. For each space that has no such deck yet it adds one `decks` row: the space's name, a rule on that space (`{"filters": {"spaces": ["<space id>"]}}`), the space's colour, `space_id`, a marker `layout.from_space`, and a position after the existing decks in the spaces' order. Hidden and empty spaces get one too. It is idempotent (run twice, nothing is made twice) and writes nothing but new `decks` rows: `profiles`, `profile_links`, `profile_notes` and `profile_tasks` are untouched.

- Because the deck *follows* the space, everything filed there shows in it, including notes and tasks, and so does anything filed later.
- `/spaces/:id` and Everything's old `?space=<id>` land on that space's deck (a `deck:` chip).
- A space's own pinned sites lead its deck.
- Filing into spaces left the interface: no space pill row, Move to…, space picker, Edit spaces, New space or drag-to-space. The one thing that still files is `@Space` in the composer, which the space's deck then picks up.
- **Phase 2** would retire the spaces tables. It is not planned, it is not additive, and it needs the owner's explicit OK.

## Data

Migrations, all additive:

- `20261212120000_add_decks.sql`: tables `decks`, `deck_links`, `deck_shares`.
- `20261213120000_deck_rules.sql`: `deck_links.hidden boolean NOT NULL DEFAULT false` and `decks.color text` (`#rrggbb` or NULL). `decks.query`, there since the first migration and unused, now holds the rule.
- `20261213120100_spaces_to_decks.sql`: above.

Tables:

- `decks`: `name` (1–80), `space_id` (the space it came from or has as home, `ON DELETE SET NULL`), `kind`, `query` (the rule, NULL = hand-picked), `color`, `layout` jsonb (`{ density?, from_space? }`), `position`, `last_opened_at`, timestamps. Its `updated_at` trigger ignores `last_opened_at`: opening a deck isn't editing it.
- `deck_links`: `deck_id`, `link_id` (both cascade), `position`, `hidden`, `section` (unused), unique `(deck_id, link_id)`. A row is either a card added by hand or, with `hidden`, a rule match left out.
- `deck_shares`: `deck_id`, `token_hash` (unique), `label`, `expires_at`, `revoked_at`, `last_viewed_at`. Revoking sets `revoked_at`; nothing is deleted.

RLS owner-only on every verb of all three; the same-owner triggers refuse a deck link to another user's deck or link, a share of another user's deck, and a space that isn't the owner's, whoever writes. pgTAP: `supabase/tests/decks.test.sql`, `supabase/tests/deck_rules.test.sql` (`scripts/test-db.sh --since 20261212000000`).

Core (`@memex/core`): the rule and its chips in `query.ts`; membership in `deckRules.ts`; order, `decksByRecent`, Open all's URL rules, copies and share limits in `decks.ts`; density in `density.ts`. Web writes in `src/data/writes.ts`, all through the change log: `createDeck`, `renameDeck`, `updateDeck`, `markDeckOpened` (quiet), `deleteDeck`, `addToDeck`, `removeFromDeck` / `putBackInDeck`, `hideInDeck` / `unhideInDeck`, `setDeckRowHidden`, `freezeDeck` (returns its Undo), `reorderDeck`. Every one shows in the next frame, is kept on the device and sent behind it, and fetches no list again (`scripts/check-decks.mjs`).

Vault: `decks/<id>.json` carries `name`, `kind`, `space`, `position`, `color`, `query`, `layout`, `links` (the hand-added ids in order) and `hidden` (ids); share links are never exported ([`vault-format.md`](vault-format.md)).

Demo data (`VITE_MEMEX_FIXTURES=1`): invented decks, including one that follows a search, one that follows a site with one card added and one hidden, and a frozen one. Worst-case data adds its own (an 80-character name, an empty deck, a one-letter one, rule decks).

## Open all

One shared utility (`src/utils/openAll.ts`, the launch sheet `components/decks/LaunchSheet.tsx`) for the deck page, Everything (the staging tray's Open N, ⇧O, and the “Open tabs” on the Deck made toast), ⌘↵ in ⌘K and the public page. Only http(s) URLs are ever opened. A deck opens what it shows now (rule matches and added cards, never hidden ones). More than 20 asks first. What browsers actually do, and why the launch sheet opens tabs behind memex on a computer: `docs/open-tabs.md`. Opening a deck sets its `last_opened_at`.

## Density

**Cozy** (the Memory Cards look), **Compact** (a smaller grid) and **Dense** (the List, tight rows: 34px with a mouse, 44px on a touch screen). Compact and Dense are **work mode**: no card-drop animation or “✓ Saved” stamp, no cue sounds, no hover lift, smaller radius and type; colours on label strips, the gold pin and wording stay.

- **Where:** Everything's ••• View panel and the toggle beside it on a desktop; each deck page (its own, `decks.layout.density`); the public page; **D** cycles it.
- **Stored:** per device in localStorage (`memex.density`), read before the first frame so nothing shifts. A saved view or a deck may carry its own.
- **Defaults:** Everything starts **Compact** on every device (`defaultDensity`); a deck page starts **Dense** on a desktop and **Compact** on a phone (`defaultDeckDensity`). Both in `packages/core/src/density.ts`.

## Share links

A private, read-only, revocable link to one deck, for a browser you aren't signed in to (Milestone 1, decision 4).

**Making one** (deck ••• → Share link…): memex-api `POST /deck-shares` with the app's Supabase session (checked by Supabase Auth, not by parsing a JWT; extension and agent tokens are refused). The server checks the deck is yours, makes 32 random bytes into `mxd_` + base64url, stores only the SHA-256, and returns the token once (`Cache-Control: no-store`, never logged). Expiry 7, 30 (the app's default) or 90 days, or never; an optional label. At most 5 live shares per deck and 50 per user. The sheet shows the link once with Copy and says it can't be shown again and that anyone with it sees the deck's titles, links and icons. It lists each share (label, made, expires, last viewed) with Revoke, which goes straight to the database through RLS, so it works even if memex-api is down.

**Reading one:** `GET /share/decks/<token>` (`api/src/publicDeck.ts`), before the access-token check and after the per-IP limiter, then its own `SHARE_RATE_LIMITER` (30 a minute per IP) before any lookup. A malformed token is a 404 without touching the database. The share is found by hash where not revoked and not expired; the deck and its links are read scoped by the share's owner as well as the deck. **What it shows:** the deck's current cards. For a deck with a rule, memex-api works the deck out on each view with the same core code the app uses (rule matches + added by hand − hidden), in the app's order, so new matches appear and hidden cards never do. Only links are shared (never notes or tasks), at most 500, and the answer carries only the deck's name and each link's title, URL and icon: never the rule, its search words, or the deck's colour. Saved-date rules use UTC days here. The answer is `{ name, links: [{ title, url, favicon_url }] }` in order, from an explicit column list: no ids, users, spaces, notes, tags, dates or pictures; only http(s) URLs; an empty title becomes the host. **Every failure is the same 404** (unknown, malformed, revoked, expired, deleted deck, and a database error). Headers on every answer: `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, CORS `*` for GET without credentials. `last_viewed_at` is set at most once a minute, best effort.

**The public page** `/d/:token` (`src/pages/SharedDeckPage.tsx`, its own chunk) sits outside the app's providers: no session, no query cache, nothing stored. (The app's Supabase client still starts with the bundle, as on every route, but nothing on this page reads it.) It shows the name, “Shared read-only deck”, the rows, Open N tabs (the same Open all), Copy links and each link (`rel="noopener noreferrer"`). It adds noindex and no-referrer meta tags; `public/_headers` sends the same headers for `/d/*`. Every failure reads “This link isn't available.” The token goes into no title, log or error report.

**Rules about posts.** A rule with `from:@handle` or `type:post` (2026-12-13) is worked out for a share link the same way as in the app: memex-api reads the extra columns it needs (`excerpt`, `content_meta`) by name to evaluate the rule, and the public answer is still exactly `{ name, links: [{ title, url, favicon_url }] }`. No excerpt, author or `content_meta` leaves through a share link; a test proves it (`api/src/publicDeck.test.ts`).

## Checks

- `scripts/check-decks.mjs`: no Decks tab, `/decks` and an old `?show=decks` land on Everything, the builder's Details opens a deck and ← Everything returns, on a desktop and a phone; S from a search (a deck that follows it, name filled in) and from a selection (hand-picked); the A picker (filter, create); the toast's Open, Open tabs and Undo; hide and put back; Freeze and its Undo; the header words; reorder; delete and Undo; ⌘K; every write on screen in under 50ms on a slow network, once on the server, no list fetched again; a share link and its public page.
- `scripts/check-everything.mjs`: landing, the bar, redirects, chips and operators, Timeline ([`library-views.md`](library-views.md)).
- `scripts/check-open-all.mjs`, `scripts/check-density.mjs`. Unit tests: `packages/core/src/query.test.ts`, `deckRules.test.ts`, `decks.test.ts`, `src/utils/openAll.test.ts`, `api/src/deckShares.test.ts`, `api/src/publicDeck.test.ts`.

## Choices the owner can reverse

Each is a default an agent chose (also listed in [`DECISIONS.md`](DECISIONS.md)).

- Every device opens on Everything; a desktop in its last layout (Compact grid first), a phone in Timeline (`src/router/landing.ts`, the layout default in `StreamPage`).
- Density: Compact on Everything; a deck page Dense on a desktop, Compact on a phone (`defaultDensity`, `defaultDeckDensity`).
- `kind` is derived from the rule.
- Freeze writes the current links, then clears the rule; notes and tasks leave.
- Taking out a hand-added card the rule matches hides it.
- Open N tabs uses what the deck shows now; over 20 asks (`OPEN_ALL_CONFIRM_OVER`).
- The Decks list is by last opened and holds still while open (`decksByRecent`).
- Colour: the deck's own, else its space's, else neutral; eight colours to pick from.
- Share links: current cards worked out on each view, at most 500 (`MAX_SHARED_LINKS`), saved-date rules in UTC days, 30-day expiry by default (`DEFAULT_DECK_SHARE_EXPIRY`).
- Card labels name the first deck that shows the card. A card in no deck keeps the strip with no words on it (*decided* by the owner 2026-12-13; the Loose chip still filters).
- On a phone, a Compact List row has a one-line title (ellipsis); Cozy keeps two lines.
- A deck's header lines never wrap: a long rule shortens with an ellipsis, the counts after it always show.
- `@Space` in the composer still files into the space (retiring it is spaces phase 2, which waits for the owner's OK).
- Hidden and empty spaces got a deck too.
- Timeline has no staging; the phone's tray has Delete… with a confirm.
- The Inbox doesn't suggest spaces (`SHOW_FILING_SUGGESTIONS`).

## Deferred

Pinned decks; sections, a note per card and “Add from Everything” inside a deck; arrow-key movement and Space quick look; per-type Cozy previews. Milestones B and C ([`ROADMAP.md`](../ROADMAP.md)): save a window as a deck and decks in the extension's popup (B3), export formats, the share page showing a post's text, MCP deck tools and “Recently opened” (B4), decks in the iPhone app (C). Named tab groups are not planned (decided 2026-12-13): Open all stays as it is.
