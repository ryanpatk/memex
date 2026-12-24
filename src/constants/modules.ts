/**
 * Navigation model (Milestone A, docs/DECISIONS.md 2026-12-12): Everything
 * (`/everything`) is home: one searchable view of every card, in four
 * layouts (Grid, List, Table, Timeline). Decks (`/decks`, `/decks/:id`) are
 * the only way to organise. The Journal is Everything's Timeline layout
 * (`?view=timeline`); Tasks (`/tasks`) is off the bar, reached from ⌘K and
 * the account menu. Old addresses (`/`, `/journal`, `/library`, `/home`,
 * `/links`, `/notes`, `/spaces`, `/spaces/:id`) redirect, carrying their
 * query along (src/router/redirects.ts).
 */

/** The app's root: where sign-in lands, redirected to Everything. */
export const ROOT_PATH = '/';
export const EVERYTHING_PATH = '/everything';
/** The same page under the name the code used before Milestone A. */
export const LIBRARY_PATH = EVERYTHING_PATH;
/** Everything's old address; still redirects, query and all. */
export const LEGACY_LIBRARY_PATH = '/library';
/** The Journal's old address of its own. */
export const LEGACY_JOURNAL_PATH = '/journal';
/** The Library's oldest address; the extension still deep-links `/home?link=<id>`. */
export const LEGACY_HOME_PATH = '/home';
export const SPACES_PATH = '/spaces';
/** The Tasks view: open tasks, grouped by space or due date. Off the bar; ⌘K and the account menu go there. */
export const TASKS_PATH = '/tasks';
/** The Inbox page (Memory Cards d25); an old `/?inbox=1` link redirects here. */
export const INBOX_PATH = '/inbox';

export const spacePath = (spaceId: string) => `${SPACES_PATH}/${spaceId}`;

/** Decks (docs/decks.md): every deck, and one deck's page. */
export const DECKS_PATH = '/decks';
export const deckPath = (deckId: string, spaceId?: string | null) =>
  `${DECKS_PATH}/${deckId}${spaceId ? `?${SPACE_PARAM}=${encodeURIComponent(spaceId)}` : ''}`;
/** The public page for a deck's share link (no sign-in). */
export const SHARED_DECK_PATH = '/d/:token';

/**
 * Hypergarden's one layout (design/hypergarden/README.md → One layout): what
 * Everything shows in place of its cards, in the URL as `?show=read` (the
 * To-Read reading list). Decks have no pane: the “In a deck” filter shows a
 * deck as context on the grid, and the Deck Builder opens its details. An
 * old `?show=decks` names nothing and is dropped. `/decks` and `/read`
 * redirect here.
 */
export const SHOW_PARAM = 'show';
export type Pane = 'read';
const PANES: readonly Pane[] = ['read'];
/** The panes a `?show=` value names, in a fixed order. */
export const parseShow = (value: string | null | undefined): Pane[] => {
  const named = (value ?? '').split(',');
  return PANES.filter((pane) => named.includes(pane));
};
/** `?show=` with one pane turned on or off; null when nothing is left. */
export const toggleShow = (value: string | null | undefined, pane: Pane, on?: boolean): string | null => {
  const now = parseShow(value);
  const next = (on ?? !now.includes(pane)) ? [...new Set([...now, pane])] : now.filter((one) => one !== pane);
  const ordered = PANES.filter((one) => next.includes(one));
  return ordered.length ? ordered.join(',') : null;
};
/**
 * An address's search with one pane turned on or off and every other param
 * left as it was, as `?…` (or '' when nothing is left). Leaving To-Read keeps
 * Everything's words, filters, sort and layout, so you come back to the
 * Everything you left.
 */
export const searchWithPane = (search: string, pane: Pane, on?: boolean): string => {
  const params = new URLSearchParams(search);
  const show = toggleShow(params.get(SHOW_PARAM), pane, on);
  if (show) params.set(SHOW_PARAM, show);
  else params.delete(SHOW_PARAM);
  const query = params.toString();
  return query ? `?${query}` : '';
};
/** Everything showing only cards that are in a deck (the “In a deck” filter): where Decks went. */
export const IN_A_DECK_PATH = `${EVERYTHING_PATH}?in=deck`;
/** To-Read's old short addresses: both redirect to Everything (To-Read retired 2026-12-23; its links are a deck). */
export const READ_PATH = '/read';
export const TO_READ_ALIAS_PATH = '/to-read';

/** Where the auth pages land a signed-in user (it redirects to Everything). */
export const DEFAULT_MODULE_PATH = ROOT_PATH;

/** Query param carrying the type filter (comma-separated ItemType keys). */
export const TYPE_PARAM = 'type';
/** Query param carrying selected tag ids (comma-separated). */
export const TAGS_PARAM = 'tags';
/** Query param flag for the "Untagged" filter. */
export const UNTAGGED_PARAM = 'untagged';
/** Query param for the Source filter (comma-separated: x, pinterest, youtube, web). */
export const SOURCE_PARAM = 'source';
/** Query param for the Library's Space filter (space ids and `unfiled`). */
export const SPACE_PARAM = 'space';
/** Query param for the Library sort (`<field>:<asc|desc>`; absent = newest saved, core DEFAULT_SORT). */
export const SORT_PARAM = 'sort';
/** Query param that opens a note in the in-stack editor. */
export const NOTE_PARAM = 'note';
/** URL param for a link expanded in place in the stream (?link=<id>). */
export const LINK_PARAM = 'link';
/** URL param for Everything's layout: `grid` (masonry), `list`, `table`, `timeline`; absent = the one this device used last. */
export const VIEW_PARAM = 'view';
/** Everything in its Timeline layout: what the Journal became. */
export const TIMELINE_PATH = `${EVERYTHING_PATH}?${VIEW_PARAM}=timeline`;
/** The Timeline at one jot (`?jot=<id>`, from ⌘K). */
export const timelineJotPath = (jotId: string) => `${TIMELINE_PATH}&jot=${encodeURIComponent(jotId)}`;
/** The search text (words, "phrases", -exclusions). */
export const QUERY_PARAM = 'q';
/** Sites (comma-separated hosts). */
export const SITE_PARAM = 'site';
/** Authors' handles (`from:@handle`). */
export const FROM_PARAM = 'from';
/** Saved date: today, yesterday, week, month. */
export const SAVED_PARAM = 'saved';
/** Decks (ids or names, comma-separated). */
export const DECK_PARAM = 'deck';
/** `deck`: in a deck; `loose`: in none. */
export const IN_PARAM = 'in';
/** Tasks view grouping: absent = by space, `date` = by due date. */
export const GROUP_PARAM = 'group';
/** Tasks view: the Done list is open (`?done=1`). */
export const DONE_PARAM = 'done';
/** Journal: the Inbox tray is open (`?inbox=1`). */
export const INBOX_PARAM = 'inbox';
/** Journal: scroll to one jot and highlight it (`?jot=<id>`, from ⌘K); cleared once shown. */
export const JOT_PARAM = 'jot';

/**
 * Tag UI is parked while the core stream is refined: hides the tag chip row
 * and the tag pills on cards. Tag data, `?tags=` filtering, and tag editing in
 * the link details panel keep working; flip to true to show tags again.
 */
export const SHOW_TAGS_UI = false;

/**
 * Filing into spaces left the interface with Everything + Decks (decision
 * 2026-12-12): the Inbox no longer suggests a space for a save. The filer
 * (core `journal/filer.ts`) and the spaces tables stay; flip to bring the
 * suggestions back.
 */
export const SHOW_FILING_SUGGESTIONS = false;

/**
 * The Saved facet (a saved-date range) is off the chip row for now (decision
 * 2026-12-19). The `saved:` operator and `?saved=` still filter, and an
 * active one still shows as a chip with its ✕; flip to bring the menu back.
 */
export const SHOW_SAVED_FACET = false;

/**
 * The Inbox is hidden for now (decision 2026-12-19): no button in the top
 * bar, no entry in ⌘K, and nothing works out its count in the background
 * (`useInboxSummary` reads every link, note, task and jot). `/inbox` still
 * opens the page and `inbox_proposals` keeps its rows; flip to bring it back.
 */
export const SHOW_INBOX = false;
