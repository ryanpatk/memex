import {
  appendToDeck,
  deckKindFor,
  deckRows,
  filingKey,
  fingerprint,
  freezeRows,
  isEmptyQuery,
  nextDeckPosition,
  serializeQuery,
  type Deck,
  type DeckContents,
  type DeckLink,
  type SearchQuery,
  type ChangeTable,
  type CreateSavedViewData,
  type LinkWithTag,
  type NoteWithTags,
  type Profile,
  type SavedView,
  type SelfMessage,
  type TaskWithTags,
  type UpdateLinkData,
  type UpdateNoteData,
  type UpdateProfileData,
  type UpdateSavedViewData,
  type UpdateSelfMessageData,
  type UpdateTaskData,
  withRead,
  withToRead,
} from '@memex/core';
import { changes, rowsNow } from './changes';

/*
 * Every write in the app. Each is done the moment it's called: it's on this
 * device and on screen, and goes to the server behind it (data/changes.ts).
 * Nothing to await, nothing to catch; a write the server refuses is reported
 * by the shell (data/refusals.ts).
 */

const newId = () => crypto.randomUUID();

/** Put new things at the top of the manual order. */
const topOf = (rows: { order_index?: number | null }[] | undefined) =>
  (rows ?? []).reduce((min, row) => Math.min(min, row.order_index ?? min), 1) - 1;

/* ---------- Making things ---------- */

export const createJot = ({ body, profile_id }: { body: string; profile_id: string | null }): SelfMessage => {
  const at = changes.stamp();
  const jot: SelfMessage = { id: newId(), user_id: '', profile_id, body, created_at: at, updated_at: at };
  changes.create('jots', jot.id, { ...jot }, { at });
  return jot;
};

export const createNote = ({ title, body = '' }: { title?: string; body?: string }): NoteWithTags => {
  const at = changes.stamp();
  const note: NoteWithTags = { id: newId(), user_id: '', title, body, order_index: 0, created_at: at, updated_at: at, tags: [] };
  changes.create('notes', note.id, { ...note }, { at });
  return note;
};

export const createTask = ({ title }: { title: string }): TaskWithTags => {
  const at = changes.stamp();
  const order_index = topOf(rowsNow<TaskWithTags>('tasks'));
  const task: TaskWithTags = { id: newId(), user_id: '', title, is_done: false, order_index, created_at: at, updated_at: at, tags: [] };
  changes.create('tasks', task.id, { ...task }, { at });
  return task;
};

export const createSpace = ({ name, color = null }: { name: string; color?: string | null }): Profile => {
  const at = changes.stamp();
  const space: Profile = { id: newId(), user_id: '', name, color, position: null, hidden: false, created_at: at, updated_at: at };
  changes.create('spaces', space.id, { ...space }, { at });
  return space;
};

export const createView = (data: CreateSavedViewData): SavedView => {
  const at = changes.stamp();
  const view: SavedView = { id: newId(), user_id: '', position: 0, ...data, created_at: at, updated_at: at };
  changes.create('views', view.id, { ...view }, { at });
  return view;
};

/* ---------- Changing things ---------- */

export const updateLink = (id: string, updates: UpdateLinkData) => changes.update('links', id, { ...updates });

/** Pin, unpin or place a global pin. */
export const setLinkPin = (id: string, pinned: boolean, position: number | null) =>
  changes.update('links', id, { is_super_favorite: pinned, pin_position: position }, { quiet: true });

export const updateNote = (id: string, updates: UpdateNoteData) => {
  // What the text was, so an edit that goes out late can tell if another device changed it meanwhile
  const saved = updates.body === undefined ? undefined : rowsNow<NoteWithTags>('notes')?.find((note) => note.id === id);
  changes.update('notes', id, { ...updates }, saved ? { base: { body: fingerprint(saved.body) } } : {});
};

export const updateTask = (id: string, updates: UpdateTaskData) => changes.update('tasks', id, { ...updates });

export const updateJot = (id: string, updates: UpdateSelfMessageData) => changes.update('jots', id, { ...updates });

export const updateSpace = (id: string, updates: UpdateProfileData) => changes.update('spaces', id, { ...updates });

export const updateView = (id: string, updates: UpdateSavedViewData) => changes.update('views', id, { ...updates });

/* ---------- Filing ---------- */

export type FileableType = 'link' | 'note' | 'task';

const FILED_IN: Record<FileableType, { table: ChangeTable; column: string }> = {
  link: { table: 'spaceLinks', column: 'link_id' },
  note: { table: 'spaceNotes', column: 'note_id' },
  task: { table: 'spaceTasks', column: 'task_id' },
};

/** File things in a space. Filing one that's there already changes nothing. */
export const fileIn = (spaceId: string, type: FileableType, ids: readonly string[]) => {
  const { table, column } = FILED_IN[type];
  ids.forEach((id) => changes.create(table, filingKey(spaceId, id), { profile_id: spaceId, [column]: id }));
};

export const takeOut = (spaceId: string, type: FileableType, ids: readonly string[]) => {
  const { table } = FILED_IN[type];
  ids.forEach((id) => changes.remove(table, filingKey(spaceId, id)));
};

/** Pin, unpin or place a link in one space; pinning one that isn't filed there files it too. */
export const setSpacePin = (spaceId: string, linkId: string, pinned: boolean, position: number | null, filed: boolean) => {
  const pin = { is_super_favorite: pinned, pin_position: position };
  const key = filingKey(spaceId, linkId);
  if (filed) changes.update('spaceLinks', key, pin, { quiet: true });
  else if (pinned) changes.create('spaceLinks', key, { profile_id: spaceId, link_id: linkId, ...pin });
};

/* ---------- Deleting (the pages' Undo comes first) ---------- */

export const deleteLink = (id: string) => changes.remove('links', id);
export const deleteNote = (id: string) => changes.remove('notes', id);
export const deleteTask = (id: string) => changes.remove('tasks', id);
export const deleteJot = (id: string) => changes.remove('jots', id);
/** Its cards stay; jots written in it go with it. */
export const deleteSpace = (id: string) => changes.remove('spaces', id);
export const deleteView = (id: string) => changes.remove('views', id);

/* ---------- Decks (docs/decks.md) ---------- */

/**
 * A new deck, after your others. With a rule (`query`) it follows a search;
 * without one it's hand-picked. `kind` only records which (core `deckKindFor`).
 */
export const createDeck = ({
  name,
  space_id = null,
  query = null,
  color = null,
}: {
  name: string;
  space_id?: string | null;
  query?: SearchQuery | null;
  color?: string | null;
}): Deck => {
  const at = changes.stamp();
  const stored = query && !isEmptyQuery(query) ? serializeQuery(query) : null;
  const deck: Deck = {
    id: newId(),
    user_id: '',
    name,
    space_id,
    kind: deckKindFor(stored),
    query: stored,
    color,
    layout: {},
    position: nextDeckPosition(rowsNow<Deck>('decks') ?? []),
    last_opened_at: null,
    created_at: at,
    updated_at: at,
  };
  changes.create('decks', deck.id, { ...deck }, { at });
  return deck;
};

export const renameDeck = (id: string, name: string) => changes.update('decks', id, { name });

/** Its name, rule, colour, density (layout) or home space. A rule of null makes it hand-picked. */
export const updateDeck = (
  id: string,
  updates: { name?: string; layout?: Record<string, unknown>; space_id?: string | null; query?: SearchQuery | null; color?: string | null },
) => {
  const { query, ...rest } = updates;
  if (query === undefined) return changes.update('decks', id, { ...rest });
  const stored = query && !isEmptyQuery(query) ? serializeQuery(query) : null;
  return changes.update('decks', id, { ...rest, query: stored, kind: deckKindFor(stored) });
};

/** Its tabs were opened: quiet, so it doesn't count as an edit. */
export const markDeckOpened = (id: string) => changes.update('decks', id, { last_opened_at: new Date().toISOString() }, { quiet: true });

/** Its links and share links go with it; the links themselves stay. (The page's Undo comes first.) */
export const deleteDeck = (id: string) => changes.remove('decks', id);

/**
 * Adds links by hand after the deck's last one, in order; ones already added
 * stay where they are. A link the deck had hidden is added after all.
 * Returns the ids added.
 */
export const addToDeck = (deckId: string, linkIds: readonly string[]): string[] => {
  const all = rowsNow<DeckLink>('deckLinks') ?? [];
  const hidden = new Set(all.filter((row) => row.deck_id === deckId && row.hidden).map((row) => row.link_id));
  const at = changes.stamp();
  return appendToDeck(deckRows(all, deckId), linkIds).map(({ link_id, position }) => {
    if (hidden.has(link_id)) changes.update('deckLinks', filingKey(deckId, link_id), { hidden: false, position }, { quiet: true });
    else {
      const row: DeckLink = { id: newId(), user_id: '', deck_id: deckId, link_id, position, hidden: false, section: null, created_at: at };
      changes.create('deckLinks', filingKey(deckId, link_id), { ...row });
    }
    return link_id;
  });
};

/**
 * Leaves links a deck's rule matches out of that deck (they stay in
 * Everything). Only for matches: a hand-added link is removed instead
 * (`removeFromDeck`).
 */
export const hideInDeck = (deckId: string, linkIds: readonly string[]) => {
  const at = changes.stamp();
  linkIds.forEach((link_id) => {
    const row: DeckLink = { id: newId(), user_id: '', deck_id: deckId, link_id, position: 0, hidden: true, section: null, created_at: at };
    changes.create('deckLinks', filingKey(deckId, link_id), { ...row });
  });
};

/**
 * A hand-added link the rule matches too: taking it out has to hide it, or
 * it would stay as a match. Its one row turns into a hidden one; `position`
 * turns it back (the Undo).
 */
export const setDeckRowHidden = (deckId: string, linkId: string, hidden: boolean, position = 0) =>
  changes.update('deckLinks', filingKey(deckId, linkId), { hidden, position: hidden ? 0 : position });

/** Lets the rule show them again (the hide's Undo, and “Show hidden”). */
export const unhideInDeck = (deckId: string, linkIds: readonly string[]) =>
  linkIds.forEach((linkId) => changes.remove('deckLinks', filingKey(deckId, linkId)));

/**
 * Freeze: what the rule shows now becomes a fixed set. Its matched links are
 * written as hand-added rows, in the order shown, then the rule is cleared.
 * Returns the Undo: the rule back, and only the rows this added removed.
 */
export const freezeDeck = (deckId: string, contents: Pick<DeckContents, 'entries' | 'rule'>): (() => void) => {
  const rule = contents.rule;
  const rows = freezeRows(contents, rowsNow<DeckLink>('deckLinks') ?? [], deckId);
  const at = changes.stamp();
  rows.forEach(({ link_id, position }) =>
    changes.create('deckLinks', filingKey(deckId, link_id), { id: newId(), user_id: '', deck_id: deckId, link_id, position, hidden: false, section: null, created_at: at }),
  );
  updateDeck(deckId, { query: null });
  return () => {
    updateDeck(deckId, { query: rule });
    rows.forEach(({ link_id }) => changes.remove('deckLinks', filingKey(deckId, link_id)));
  };
};

/** Takes links out of a deck; Undo puts them back where they were (`putBackInDeck`). */
export const removeFromDeck = (deckId: string, linkIds: readonly string[]) =>
  linkIds.forEach((linkId) => changes.remove('deckLinks', filingKey(deckId, linkId)));

export const putBackInDeck = (deckId: string, rows: readonly Pick<DeckLink, 'link_id' | 'position'>[]) => {
  const at = changes.stamp();
  rows.forEach(({ link_id, position }) =>
    changes.create('deckLinks', filingKey(deckId, link_id), { id: newId(), user_id: '', deck_id: deckId, link_id, position, hidden: false, section: null, created_at: at }),
  );
};

/** New places for links in a deck: only the rows whose number changes (core `deckPositionUpdates`). */
export const reorderDeck = (deckId: string, moves: readonly { id: string; position: number }[]) =>
  moves.forEach(({ id, position }) => changes.update('deckLinks', filingKey(deckId, id), { position }, { quiet: true }));

/* ---------- To-Read (core toRead.ts): `lists` holds 'to-read', and 'read' once read ---------- */

const listsOf = (id: string) => rowsNow<LinkWithTag>('links')?.find((link) => link.id === id)?.lists ?? [];

/** Put links on the reading list, or take them off. */
export const setToRead = (ids: readonly string[], on: boolean) =>
  ids.forEach((id) => changes.update('links', id, { lists: withToRead(listsOf(id), on) }));

/** Mark a link on the reading list read or unread. */
export const setRead = (id: string, read: boolean) => changes.update('links', id, { lists: withRead(listsOf(id), read) });

/** The links a page shows, outside React. */
export const linksNow = () => rowsNow<LinkWithTag>('links');
