/**
 * To-Read: the signed-in reading list (design/hypergarden/README.md → To-Read).
 *
 * No new table: a link is on the list when its `lists` (the column capture
 * already keeps, migration 20261101120000) holds `to-read`, and it has been
 * read when it also holds `read`. Every other entry in `lists` (a source's
 * 'bookmarked', 'saved', 'liked') is left as it was. Pure, so the web app,
 * memex-api and the fixtures agree.
 */
import type { LinkWithTag } from './types';

export const TO_READ_LIST = 'to-read';
export const READ_LIST = 'read';

type Listed = { lists?: string[] | null };

/** On the reading list, read or not. */
export const isToRead = (link: Listed): boolean => Boolean(link.lists?.includes(TO_READ_LIST));

/** On the reading list and marked read. */
export const isRead = (link: Listed): boolean => isToRead(link) && Boolean(link.lists?.includes(READ_LIST));

const without = (lists: readonly string[], ...names: string[]) => lists.filter((name) => !names.includes(name));

/** `lists` with the link put on (unread) or taken off the reading list. Taking it off forgets that it was read. */
export const withToRead = (lists: readonly string[] | null | undefined, on: boolean): string[] => {
  const rest = without(lists ?? [], TO_READ_LIST, READ_LIST);
  return on ? [...rest, TO_READ_LIST] : rest;
};

/** `lists` with the link marked read or unread. Marking it read puts it on the list if it wasn't. */
export const withRead = (lists: readonly string[] | null | undefined, read: boolean): string[] => {
  const rest = without(lists ?? [], TO_READ_LIST, READ_LIST);
  return read ? [...rest, TO_READ_LIST, READ_LIST] : [...rest, TO_READ_LIST];
};

export interface ReadingList {
  /** Still to read: newest saved first. */
  unread: LinkWithTag[];
  /** Read, kept below until taken off: newest saved first. */
  read: LinkWithTag[];
}

const newestFirst = (a: LinkWithTag, b: LinkWithTag) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);

/** The reading list from any links (the ones a search shows, or all of them). */
export const readingList = (links: readonly LinkWithTag[]): ReadingList => {
  const unread: LinkWithTag[] = [];
  const read: LinkWithTag[] = [];
  for (const link of links) {
    if (!isToRead(link)) continue;
    (isRead(link) ? read : unread).push(link);
  }
  return { unread: unread.sort(newestFirst), read: read.sort(newestFirst) };
};
