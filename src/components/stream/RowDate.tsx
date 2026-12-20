import { relativeTime, shownDate, type LibrarySort, type StreamItem } from '@memex/core';
import { dateTitle, shortDate } from '../../utils/postDates';

/**
 * A List row's date: when the item was saved, the date its group (Today,
 * This week…) and the default sort go by; under Recently updated, “Updated …”
 * (core `shownDate`). Relative (“3 days ago”) or short (“Dec 3”, a post's row),
 * its full date as a tooltip.
 */
const RowDate = ({ item, sort, format = 'relative' }: { item: StreamItem; sort: LibrarySort; format?: 'relative' | 'short' }) => {
  const { at, updated } = shownDate(item, sort);
  const text = format === 'short' ? shortDate(at) : relativeTime(at);
  return (
    <time dateTime={at} title={dateTitle(updated ? 'Updated' : 'Saved', at)}>
      {updated ? `Updated ${text}` : text}
    </time>
  );
};

export default RowDate;
