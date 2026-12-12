import type { ItemType } from '../itemTypes';
import { scoreLink, scoreNote, scoreTask, searchWords } from '../search';
import type { LinkWithTag, NoteWithTags, Tag, TaskWithTags } from '../types';

/**
 * One row of the mixed stream. Every primitive is normalized to the same
 * envelope so filtering, sorting, and selection can treat them alike; the
 * payload keeps its full type for the card that renders it.
 */
export type StreamItem =
  | { type: 'link'; id: string; key: string; updatedAt: string; tags: Tag[]; link: LinkWithTag }
  | { type: 'note'; id: string; key: string; updatedAt: string; tags: Tag[]; note: NoteWithTags }
  | { type: 'task'; id: string; key: string; updatedAt: string; tags: Tag[]; task: TaskWithTags };

export const itemKey = (type: ItemType, id: string) => `${type}:${id}`;

export const parseItemKey = (key: string): { type: ItemType; id: string } => {
  const separator = key.indexOf(':');
  return {
    type: key.slice(0, separator) as ItemType,
    id: key.slice(separator + 1),
  };
};

/**
 * Merge the embedded join rows and any pre-resolved `tags` array into one
 * de-duplicated tag list. Links also carry a legacy single `tag`.
 */
export const mergeTags = (
  joins: { tag?: Tag }[] | undefined,
  direct: Tag[] | undefined,
  legacy?: Tag,
): Tag[] => {
  const map = new Map<string, Tag>();
  if (legacy) map.set(legacy.id, legacy);
  (joins ?? []).forEach((join) => {
    if (join.tag) map.set(join.tag.id, join.tag);
  });
  (direct ?? []).forEach((tag) => map.set(tag.id, tag));
  return Array.from(map.values());
};

/*
 * One item per row object: a list that changed by one row gives every other
 * row the very item it had before, so memoized cards (and anything worked
 * out per note) stay put when something is saved. Rows are never mutated;
 * a changed row is a new object, so it gets a new item.
 */
const once = <Row extends object>(make: (row: Row) => StreamItem) => {
  const made = new WeakMap<Row, StreamItem>();
  return (row: Row): StreamItem => {
    let item = made.get(row);
    if (!item) {
      item = make(row);
      made.set(row, item);
    }
    return item;
  };
};

export const linkToItem = once((link: LinkWithTag): StreamItem => {
  const tags = mergeTags(link.link_tags, link.tags, link.tag);
  return {
    type: 'link',
    id: link.id,
    key: itemKey('link', link.id),
    updatedAt: link.updated_at,
    tags,
    link: { ...link, tags },
  };
});

export const noteToItem = once((note: NoteWithTags): StreamItem => {
  const tags = mergeTags(note.note_tags, note.tags);
  return {
    type: 'note',
    id: note.id,
    key: itemKey('note', note.id),
    updatedAt: note.updated_at,
    tags,
    note: { ...note, tags },
  };
});

export const taskToItem = once((task: TaskWithTags): StreamItem => {
  const tags = mergeTags(task.task_tags, task.tags);
  return {
    type: 'task',
    id: task.id,
    key: itemKey('task', task.id),
    updatedAt: task.updated_at,
    tags,
    task: { ...task, tags },
  };
});

export const buildStreamItems = (
  links: LinkWithTag[] | undefined,
  notes: NoteWithTags[] | undefined,
  tasks: TaskWithTags[] | undefined,
): StreamItem[] => [
  ...(links ?? []).map(linkToItem),
  ...(notes ?? []).map(noteToItem),
  ...(tasks ?? []).map(taskToItem),
];

/** Items still being created optimistically carry a temp id (the phone's composer; everything else has its real id from the start). */
export const isPendingItem = (item: StreamItem) => item.id.startsWith('temp-');

/** How well an item matches the query's words (core `search.ts`); 0 = it doesn't. */
export const itemSearchScore = (item: StreamItem, words: readonly string[]): number =>
  item.type === 'link' ? scoreLink(item.link, words) : item.type === 'note' ? scoreNote(item.note, words) : scoreTask(item.task, words);

/**
 * Cards' field: every word of the query must be found in the item (any
 * order; case and accents ignored). An empty query matches everything.
 */
export const itemMatchesSearch = (item: StreamItem, query: string): boolean => {
  const words = searchWords(query);
  return words.length === 0 || itemSearchScore(item, words) > 0;
};

export const byUpdatedDesc = (a: StreamItem, b: StreamItem) =>
  b.updatedAt > a.updatedAt ? 1 : b.updatedAt < a.updatedAt ? -1 : 0;
