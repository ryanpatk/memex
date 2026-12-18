import { DECKS_PATH, EVERYTHING_PATH, SHOW_PARAM, parseShow, toggleShow, type Pane, INBOX_PARAM, INBOX_PATH, JOT_PARAM, TYPE_PARAM, VIEW_PARAM } from '../constants/modules';

/*
 * Where the old addresses go (Milestone A): everything that was the
 * Journal, the Library or a per-type page lands on Everything, with its
 * query carried along. Pure, so it can be tested.
 */

const withQuery = (path: string, params: URLSearchParams) => {
  const query = params.toString();
  return `${path}${query ? `?${query}` : ''}`;
};

/**
 * `/`: Everything in the layout this device used last. With something only
 * the Journal understood (`?jot=<id>`), the Timeline; `?inbox=1` is the Inbox.
 */
export const rootTarget = (search: string): string => {
  const params = new URLSearchParams(search);
  if (params.get(INBOX_PARAM) === '1') return INBOX_PATH;
  if (params.has(JOT_PARAM)) params.set(VIEW_PARAM, 'timeline');
  return withQuery(EVERYTHING_PATH, params);
};

/** `/journal`: Everything's Timeline. */
export const journalTarget = (search: string): string => {
  const params = new URLSearchParams(search);
  if (params.get(INBOX_PARAM) === '1') return INBOX_PATH;
  params.set(VIEW_PARAM, 'timeline');
  return withQuery(EVERYTHING_PATH, params);
};

/** `/library`, `/home`, `/links`, `/notes`, `/project/:id`, `/protected`: Everything, with a type for the per-type ones. */
export const everythingTarget = (search: string, type?: 'link' | 'note' | 'task'): string => {
  const params = new URLSearchParams(search);
  if (type) params.set(TYPE_PARAM, type);
  return withQuery(EVERYTHING_PATH, params);
};

/** A `?show=` that names only what still exists (an old `decks` is dropped). */
const cleanShow = (params: URLSearchParams) => {
  const show = toggleShow(params.get(SHOW_PARAM), 'read', parseShow(params.get(SHOW_PARAM)).includes('read'));
  if (show) params.set(SHOW_PARAM, show);
  else params.delete(SHOW_PARAM);
  return params;
};

/**
 * `/decks` (and `/spaces`): Everything. There is no Decks page or strip; a
 * deck is seen as context on the grid (the “In a deck” filter) and opened
 * from the Deck Builder. The query comes along; a `?q=` that filtered the
 * old Decks list now searches Everything, which still finds the deck's cards.
 */
export const decksTarget = (search: string): string => withQuery(EVERYTHING_PATH, cleanShow(new URLSearchParams(search)));

/** `/read`: Everything as the reading list (Hypergarden's one layout). The query comes along. */
export const paneTarget = (search: string, pane: Pane): string => {
  const params = cleanShow(new URLSearchParams(search));
  params.set(SHOW_PARAM, toggleShow(params.get(SHOW_PARAM), pane, true) ?? pane);
  return withQuery(EVERYTHING_PATH, params);
};

/**
 * `/spaces/:id`: the deck made from that space; if there isn't one (yet),
 * Everything filtered to what's filed there.
 */
export const spaceTarget = (spaceId: string, search: string, deckId: string | null): string => {
  const params = new URLSearchParams(search);
  params.delete('show');
  if (deckId) return withQuery(`${DECKS_PATH}/${deckId}`, params);
  params.set('space', spaceId);
  return withQuery(EVERYTHING_PATH, params);
};

/** Where signing in lands when nothing asked for a page: Everything, on every device. */
export const landingTarget = (requested: string): string => (requested === '/' ? EVERYTHING_PATH : requested);
