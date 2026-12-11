import type { ItemCounts } from '@memex/core';

interface LoadedLists {
  links?: readonly unknown[];
  notes?: readonly unknown[];
  tasks?: readonly { is_done: boolean }[];
  jots?: readonly unknown[];
}

/**
 * The counts, brought up to date from the lists that are loaded (each holds
 * every row). A list that isn't loaded leaves its count alone; the same
 * object comes back when nothing changed.
 */
export const patchCounts = (counts: ItemCounts, { links, notes, tasks, jots }: LoadedLists): ItemCounts => {
  const next: ItemCounts = {
    links: links?.length ?? counts.links,
    notes: notes?.length ?? counts.notes,
    tasks: tasks?.length ?? counts.tasks,
    openTasks: tasks ? tasks.filter((task) => !task.is_done).length : counts.openTasks,
    jots: jots?.length ?? counts.jots,
  };
  return (Object.keys(next) as (keyof ItemCounts)[]).every((key) => next[key] === counts[key]) ? counts : next;
};
