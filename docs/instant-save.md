# Instant saving

Saving a link on the web never waits for anything (2026-12-11). Paste, Enter (the space step opens), Enter (the card is there). Both answer within 50ms, whatever the network is doing.

## What was slow

Measured on a production build with 1,200 links, 120ms per database call and 1.5s per page scrape (ordinary broadband):

| | Before | After |
| --- | --- | --- |
| First Enter → space step, cursor in it (Grid) | 28–35ms, then a 200ms fade-in | 14–18ms, no fade |
| First Enter (Table, every row rendered) | 190–210ms | 12–18ms |
| Second Enter → card on screen | 2,200–2,600ms | 35ms |
| Second Enter → card, on a slow network (+400ms, 400kbps) | 3,800ms; 9,500ms in a space | 20–40ms |

The second Enter held the sheet open through all of this, one after another:

1. The page scrape for its title and picture: 1.5s here, up to 9s.
2. Asking the auth server who you are, twice: 250ms.
3. Looking up the hidden Library project: 130ms.
4. Looking up the lowest order number: 130ms.
5. The insert: 130ms.
6. In a space, reading the space's links and adding to them: 250ms.

Then, after the answer:

- Five count queries, twice.
- In a space, the whole membership list again.
- 50–140ms of work on the page: the grid, emptied by “searching” for the pasted URL, laid out again; the top bar's Inbox count recomputed (47ms); the browser's audio started for the sound (74ms, once a tab).

## How it works now

**`src/data/createLinkSaves.ts`** is the engine: plain TS over ports, tested in `linkSaves.test.ts`, wired up in `linkSaves.ts`. `linkSaves.save(url, spaces)` puts the link in an outbox on this device (core's `createOutbox`, the phone's) and returns. Behind it, oldest first and one at a time:

1. Insert the link, under the id its card already has.
2. File it in its spaces.
3. Show its title and picture when the page answers, then store them.

**On screen:** what's in the outbox is laid over the links list (`useAllLinks`, `useProfileLinkMembership`), marked `save_state`. A card keeps its id for life, so nothing flickers when it's confirmed.

**Never lost:** the outbox is in browser storage until the insert is confirmed, one entry per save so two tabs don't overwrite each other. Offline or a server error: “Not saved yet · Retry” on the card, and it retries by itself. Refused: “Didn’t save · Retry · Remove”. Reload, or come back tomorrow, and it carries on.

**Never twice:** the id is chosen here. Trying again after a lost answer finds the row already there (`links.create` in core).

**In order:** a newer save never overtakes an older one, and titles are stored in save order, because storing one moves its link to the top of “Updated”.

**Nothing fetched again:** a confirmed link goes into the cached list. Counts come from the cached lists (`utils/patchCounts.ts`). A fetch already on its way can't hide a link it left too early to see (`fetchLinks`, `fetchMembership`).

**Little to render:**

- `shareRows` keeps unchanged rows the same objects, matched by id. React Query matches by position, so one new row at the top made every card render again.
- `linkToItem` and friends make one item per row.
- List and Table render 40 rows, then more as you scroll (`useShownCount`).
- The Inbox count and the filing suggester catch up once you pause (`useSettled`).
- The sheet holds its own open state, so opening it doesn't render the page.
- Pasting a URL that's in none of your cards leaves the grid alone.
- Sounds play after the frame (`cue`).

## Checking it

```bash
node scripts/check-capture.mjs                    # three minutes; exits 1 on any failure
ONLY=speed,journal node scripts/check-capture.mjs # just the timings
```

It builds for production against a stand-in Supabase on this machine (`scripts/lib/fake-supabase.mjs`, made-up rows), slows the network, and presses real keys: both Enters under 50ms in Grid, List, Table, in a space and in the Journal; ten quick pastes all there, in order, once; refetches landing mid-save; refused, server-down, offline and lost-answer saves. Run it after touching capture, the links list, or anything in the top bar.

## Choices Ryan can reverse

- **The toast says “Saved” when it's safe on this device**, a moment before the server has it. If it then fails, the card says so.
- **The capture sheet doesn't fade in.** Other sheets still do.
- **The same URL saved twice before the first is confirmed is one link.** Saved again later, it's a second link, as before. (The Journal says “Already saved”.)
- **Jots, notes and tasks typed into the same sheet still wait for the server** (one short request, no scrape). The outbox can carry them too.
