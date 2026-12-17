import { BookOpen } from 'lucide-react';
import { isToRead, readingLists, type Link } from '@memex/core';
import { updateLink } from '../../data/writes';
import { notices } from '../../utils/notices';
import type { MenuEntry } from './Menu';

export function readingAction(link: Link): MenuEntry {
  const queued = isToRead(link);
  return {
    id: 'reading',
    label: queued ? 'Remove from To-Read' : 'Add to To-Read',
    icon: <BookOpen />,
    onSelect: () => {
      updateLink(link.id, { lists: readingLists(link, !queued) });
      notices.publish(queued ? 'Removed from To-Read' : 'Added to To-Read');
    },
  };
}
