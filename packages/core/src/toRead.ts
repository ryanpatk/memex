import type { Link } from './types';

/**
 * The list tag on `links.lists` marking an item in the user's internal To-Read
 * reading queue. Uses the existing `links.lists TEXT[]` column (additive,
 * zero schema migration required) and works across Supabase and in-memory repos.
 */
export const TO_READ_LIST = 'to-read' as const;

/** True when a link is currently queued in the user's To-Read reading list. */
export const isToRead = (link: Pick<Link, 'lists'> | null | undefined): boolean =>
  Boolean(link?.lists?.includes(TO_READ_LIST));

/**
 * Return a new `lists` array with `'to-read'` added or removed, preserving all
 * other source list tags (`'bookmarked'`, `'saved'`, `'liked'`, etc.).
 */
export const withToRead = (lists: readonly string[] | null | undefined, queued: boolean): string[] => {
  const current = (lists ?? []).filter((entry) => entry && entry !== TO_READ_LIST);
  return queued ? [...current, TO_READ_LIST] : current;
};

/**
 * Filter and order To-Read links for the reading queue (newest queued/saved first,
 * falling back cleanly when dates match).
 */
export const selectToReadLinks = <T extends Pick<Link, 'lists' | 'created_at' | 'updated_at'>>(
  links: readonly T[],
): T[] =>
  links
    .filter((link) => isToRead(link))
    .sort((a, b) => {
      const timeB = Date.parse(b.updated_at || b.created_at) || 0;
      const timeA = Date.parse(a.updated_at || a.created_at) || 0;
      return timeB - timeA;
    });
