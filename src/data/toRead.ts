import type { LinkWithTag } from '@memex/core';
import { isOnToRead, toReadChange, type ToReadFields } from '@memex/core';
import { changes, rowsNow } from './changes';

/*
 * To-Read writes (docs/to-read.md). Each one is on screen at once and sent
 * behind it, like every other write. Quiet: adding a link to the list does
 * not bump "Updated" and reshuffle Everything.
 *
 * Before migration 20261217120000 the columns are absent. The adapter drops
 * just those fields and saves the rest, so an older database still accepts
 * the write. The optimistic row keeps them until the next list read.
 */

const now = () => new Date().toISOString();

const patch = (id: string, fields: ToReadFields) =>
  // An interface has no index signature; spread it into a plain record
  changes.update('links', id, { ...fields }, { quiet: true });

/** Put a link on To-Read. One already read goes back on, unread. */
export const addToRead = (linkId: string) => patch(linkId, toReadChange('add', now()));

/** Take a link off To-Read. A read time it already has stays, as history. */
export const removeFromRead = (linkId: string) => patch(linkId, toReadChange('remove', now()));

/** Mark a link read. It leaves the open list; `to_read_at` stays so the history does. */
export const markLinkRead = (linkId: string) => patch(linkId, toReadChange('read', now()));

/** On the list → take it off. Otherwise put it on. */
export const toggleToRead = (linkId: string) => {
  const link = rowsNow<LinkWithTag>('links')?.find((row) => row.id === linkId);
  if (link && isOnToRead(link)) removeFromRead(linkId);
  else addToRead(linkId);
};

/** Mark a read link unread: back on the open list in its old place (`to_read_at` is kept). */
export const markLinkUnread = (linkId: string) => patch(linkId, { read_at: null });

/** Put both fields back as they were (core `toReadSnapshot`): every To-Read Undo. */
export const restoreToRead = (linkId: string, before: ToReadFields) => patch(linkId, before);
