import { getErrorMessage, isUniqueViolation } from '../errors';
import type { Repository } from '../repository';
import type { CreateLinkData, NoteWithTags, UpdateDeckData, UpdateLinkData, UpdateNoteData, UpdateProfileData, UpdateSavedViewData, UpdateSelfMessageData, UpdateTaskData } from '../types';
import { fingerprint } from './fingerprint';
import type { Change } from './types';

/** An edit sent this long after it was made may meet one from another device. */
const LATE_MS = 60_000;

type SendRepository = Pick<
  Repository,
  'jots' | 'links' | 'notes' | 'tasks' | 'spaces' | 'views' | 'proposals' | 'decks' | 'deckLinks' | 'spaceLinks' | 'spaceNotes' | 'spaceTasks'
>;

export interface SendOptions {
  now?: () => number;
  /** A note was edited here (late) and on another device: both versions were kept. */
  onBothKept?: (note: { title?: string | null }) => void;
}

const LINK_COLUMNS = [
  'url', 'title', 'description', 'favicon_url', 'preview_image_url', 'source', 'source_id', 'lists', 'captured_by', 'captured_client', 'url_key', 'order_index', 'created_at',
  'excerpt', 'content_meta', 'content_status', 'content_fetched_at',
  'to_read_at', 'read_at',
] as const;

const only = (fields: Record<string, unknown>, columns: readonly string[]) =>
  Object.fromEntries(columns.filter((column) => fields[column] !== undefined).map((column) => [column, fields[column]]));

/** Already filed there: what was asked for. */
const unlessThere = async (work: Promise<void>) => {
  try {
    await work;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
};

/** Makes a Change on the server through the Repository. Every case is safe to repeat. */
export const createChangeSender = (repo: SendRepository, { now = Date.now, onBothKept }: SendOptions = {}) => {
  /**
   * A note's text edited offline, sent late: if another device changed the
   * text meanwhile, writing over it would lose that edit, so it's kept as a
   * note of its own first. (Edits sent straight away: the last one wins.)
   */
  const keepOtherVersion = async (change: Change) => {
    const from = change.base?.body;
    if (!from || typeof change.fields.body !== 'string') return;
    if (change.attempts === 0 && now() - Date.parse(change.at) < LATE_MS) return;
    const there = (await repo.notes.getAll()).find((note: NoteWithTags) => note.id === change.key);
    const current = there && fingerprint(there.body);
    if (!there || current === from || there.body === change.fields.body || change.tried?.includes(current as string)) return;
    await repo.notes.create({ id: change.id, title: `${there.title?.trim() || 'Untitled note'} (from another device)`, body: there.body });
    onBothKept?.(there);
  };

  return async (change: Change): Promise<unknown> => {
    const { table, kind, key, fields } = change;
    const [spaceId, itemId] = key.split(' ');
    switch (table) {
      case 'jots':
        if (kind === 'delete') return repo.jots.delete(key);
        if (kind === 'update') return repo.jots.update(key, fields as UpdateSelfMessageData);
        return repo.jots.create({ id: key, created_at: change.at, body: String(fields.body), profile_id: (fields.profile_id as string | null) ?? null });
      case 'links':
        if (kind === 'delete') return repo.links.delete(key);
        if (kind === 'update') return repo.links.update(key, fields as UpdateLinkData);
        return repo.links.create({ ...only(fields, LINK_COLUMNS), id: key } as CreateLinkData);
      case 'notes':
        if (kind === 'delete') return repo.notes.delete(key);
        if (kind === 'update') {
          await keepOtherVersion(change);
          return repo.notes.update(key, fields as UpdateNoteData);
        }
        return repo.notes.create({ id: key, created_at: change.at, title: (fields.title as string | null) ?? undefined, body: (fields.body as string | undefined) ?? '' });
      case 'tasks': {
        if (kind === 'delete') return repo.tasks.delete(key);
        if (kind === 'update') return repo.tasks.update(key, fields as UpdateTaskData);
        const made = await repo.tasks.create({ ...only(fields, ['title', 'detail', 'due_date', 'order_index']), title: String(fields.title), id: key, created_at: change.at });
        // Ticked before it was even sent
        return fields.is_done ? repo.tasks.update(key, { is_done: true }) : made;
      }
      case 'spaces': {
        if (kind === 'delete') return repo.spaces.delete(key);
        if (kind === 'update') return repo.spaces.update(key, fields as UpdateProfileData);
        const made = await repo.spaces.create({ id: key, name: String(fields.name), ...(fields.color ? { color: fields.color as string } : {}) });
        const rest = only(fields, ['position', 'hidden']) as UpdateProfileData;
        return rest.position != null || rest.hidden ? repo.spaces.update(key, rest) : made;
      }
      case 'views':
        if (kind === 'delete') return repo.views.delete(key);
        if (kind === 'update') return repo.views.update(key, fields as UpdateSavedViewData);
        return repo.views.create({ id: key, name: String(fields.name), definition: fields.definition as Record<string, unknown>, position: fields.position as number | undefined });
      case 'decks': {
        if (kind === 'delete') return repo.decks.delete(key);
        if (kind === 'update') return repo.decks.update(key, fields as UpdateDeckData);
        const made = await repo.decks.create({
          id: key,
          created_at: change.at,
          name: String(fields.name),
          space_id: (fields.space_id as string | null | undefined) ?? null,
          position: (fields.position as number | null | undefined) ?? null,
          layout: (fields.layout as Record<string, unknown> | undefined) ?? {},
          query: (fields.query as Record<string, unknown> | null | undefined) ?? null,
          color: (fields.color as string | null | undefined) ?? null,
        });
        // Opened before it was even sent
        return fields.last_opened_at ? repo.decks.update(key, { last_opened_at: fields.last_opened_at as string }) : made;
      }
      case 'deckLinks': {
        const [deckId, linkId] = [spaceId, itemId];
        if (kind === 'delete') return repo.deckLinks.remove(deckId, linkId);
        if (kind === 'create') {
          return repo.deckLinks.add(deckId, [{ id: fields.id as string | undefined, link_id: linkId, position: Number(fields.position), hidden: fields.hidden === true }]);
        }
        // A move, or a hidden match added by hand after all (hidden: false with its place)
        return repo.deckLinks.reorder(deckId, [{ link_id: linkId, position: Number(fields.position), ...(fields.hidden === undefined ? {} : { hidden: Boolean(fields.hidden) }) }]);
      }
      case 'proposals':
        try {
          await repo.proposals.decide(key, fields.status as 'applied' | 'rejected');
        } catch (error) {
          // It got through last time; only the answer was lost
          if (!(change.attempts > 0 && /already decided/.test(getErrorMessage(error)))) throw error;
        }
        return;
      case 'spaceLinks':
        if (kind === 'delete') return repo.spaceLinks.removeLink(spaceId, itemId);
        if (kind === 'create') await unlessThere(repo.spaceLinks.addLinks(spaceId, [itemId]));
        if (fields.is_super_favorite !== undefined) {
          await repo.spaceLinks.setSuperFavorite(spaceId, itemId, Boolean(fields.is_super_favorite), fields.pin_position as number | null | undefined);
        }
        return;
      case 'spaceNotes':
        return kind === 'delete' ? repo.spaceNotes.removeNote(spaceId, itemId) : unlessThere(repo.spaceNotes.addNotes(spaceId, [itemId]));
      case 'spaceTasks':
        return kind === 'delete' ? repo.spaceTasks.removeTask(spaceId, itemId) : unlessThere(repo.spaceTasks.addTasks(spaceId, [itemId]));
    }
  };
};
