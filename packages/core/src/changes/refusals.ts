import type { Change } from './types';

/*
 * The server said no (not “can't reach it”; those are tried again). Things
 * you wrote are never thrown away: they stay on screen, waiting for Retry.
 * Everything else goes back to how it was, and says so.
 */

const WRITTEN = ['title', 'body', 'description', 'detail', 'url', 'name'];
const FILING = ['spaceLinks', 'spaceNotes', 'spaceTasks'];

/** True when the change holds something you wrote. */
export const staysOnScreen = ({ table, kind, fields, quiet }: Pick<Change, 'table' | 'kind' | 'fields' | 'quiet'>): boolean => {
  if (quiet || kind === 'delete' || FILING.includes(table) || table === 'deckLinks') return false;
  return kind === 'create' || WRITTEN.some((field) => field in fields);
};

/** What to say about it; null when there's nothing worth saying (a page's own title didn't store). */
export const rolledBackMessage = (change: Pick<Change, 'table' | 'kind' | 'fields' | 'quiet'>): string | null => {
  const { table, kind, fields, quiet } = change;
  if (staysOnScreen(change)) {
    if (kind === 'create') return `${table === 'links' ? 'A link' : 'That'} didn’t save. It’s still here: press Retry.`;
    return 'That edit didn’t save. It’s still here: press Retry.';
  }
  if (table === 'proposals') return 'That proposal was already decided somewhere else.';
  if (table === 'deckLinks') return kind === 'delete' ? 'Couldn’t take that out of the deck, so it’s back.' : kind === 'create' ? 'Couldn’t add that to the deck, so it’s as it was.' : 'Couldn’t move that in the deck, so it’s back where it was.';
  if (table === 'decks' && 'last_opened_at' in fields) return null;
  if ('is_super_favorite' in fields) return 'Couldn’t change the pin, so it’s as it was.';
  if (quiet) return null;
  if (FILING.includes(table)) return kind === 'delete' ? 'Couldn’t take that out of its space, so it’s back.' : 'Couldn’t file that, so it’s back where it was.';
  if (kind === 'delete') return 'Couldn’t delete that, so it’s back.';
  if (table === 'jots' && 'profile_id' in fields) return 'Couldn’t move that, so it’s back where it was.';
  return 'Couldn’t save that change, so it’s back as it was.';
};
