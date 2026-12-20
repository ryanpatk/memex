import { linkContentMeta, type LinkWithTag } from '@memex/core';

/*
 * The dates a card shows. A card's date is when it was saved (`created_at`,
 * core `shownDate`), the date the default sort and the date filters go by;
 * a post's own date (when it was written) is shown only in the open card,
 * labelled “posted”.
 */

const dayFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const dayYearFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const parse = (iso: string | null | undefined): Date | null => {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** “Dec 3”, with the year when it isn't this one. */
export const shortDate = (iso: string | null | undefined): string => {
  const date = parse(iso);
  if (!date) return '';
  return (date.getFullYear() === new Date().getFullYear() ? dayFmt : dayYearFmt).format(date);
};

/** “Saved Dec 3, 2024, 4:05 PM”: a date in full with what it is, for a tooltip; '' when there's no date. */
export const dateTitle = (word: 'Saved' | 'Updated' | 'Posted', iso: string | null | undefined): string => {
  const date = parse(iso);
  return date ? `${word} ${fullFmt.format(date)}` : '';
};

/** When a post was written, else when it was saved: the open card's “posted …”, never a card's date. */
export const postDate = (link: LinkWithTag): string => linkContentMeta(link)?.created_at ?? link.created_at;
