/**
 * To-Read, the owner's reading list (docs/to-read.md).
 *
 * Two nullable timestamps on a link, not `lists` (that column is which of
 * the source's lists held it: bookmarked, saved, liked). A missing value —
 * a row from before the migration, or a database that doesn't have the
 * columns yet — is the same as NULL.
 */

export interface ToReadFields {
  to_read_at?: string | null;
  read_at?: string | null;
}

/** On the open list: added, and not marked read since. */
export const isOnToRead = (link: ToReadFields): boolean => Boolean(link.to_read_at) && !link.read_at;

/** The fields a To-Read action writes. `at` is an ISO time. */
export const toReadChange = (action: 'add' | 'remove' | 'read', at: string): ToReadFields => {
  if (action === 'add') return { to_read_at: at, read_at: null };
  if (action === 'remove') return { to_read_at: null };
  return { read_at: at };
};

/**
 * The open list, oldest addition first: the first thing you added is #1.
 * Links with no `to_read_at`, and ones already marked read, are left out.
 */
export const toReadItems = <T extends ToReadFields>(links: readonly T[]): T[] =>
  links
    .filter(isOnToRead)
    .sort((a, b) => (a.to_read_at! < b.to_read_at! ? -1 : a.to_read_at! > b.to_read_at! ? 1 : 0));

/** Was on To-Read and has been marked read, and not taken off since. */
export const isReadFromList = (link: ToReadFields): boolean => Boolean(link.to_read_at) && Boolean(link.read_at);

/**
 * What a list has read, kept below the open list until taken off: newest
 * read first. A read time on a link no longer on the list is history only.
 */
export const readItems = <T extends ToReadFields>(links: readonly T[]): T[] =>
  links
    .filter(isReadFromList)
    .sort((a, b) => (a.read_at! < b.read_at! ? 1 : a.read_at! > b.read_at! ? -1 : 0));

/** The two fields as they stand, so an Undo can put them back exactly. */
export const toReadSnapshot = (link: ToReadFields): Required<ToReadFields> => ({
  to_read_at: link.to_read_at ?? null,
  read_at: link.read_at ?? null,
});
