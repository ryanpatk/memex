import { linkContentMeta, type LinkWithTag } from '@memex/core';

/* The dates a card that says what was saved shows (components/cards/PostParts.tsx). */

const dayFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const dayYearFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** “Dec 3”, with the year when it isn't this one. */
export const shortDate = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return (date.getFullYear() === new Date().getFullYear() ? dayFmt : dayYearFmt).format(date);
};

/** When a post was written, else when it was saved. */
export const postDate = (link: LinkWithTag): string => linkContentMeta(link)?.created_at ?? link.created_at;
