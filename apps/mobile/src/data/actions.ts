import type { QueryClient, QueryKey } from '@tanstack/react-query';
import {
  applyChanges,
  filingKey,
  fingerprint,
  getHostname,
  type ChangeLog,
  type ComposerResult,
  type InboxProposal,
  type LinkWithTag,
  type NoteWithTags,
  type Repository,
  type SelfMessage,
  type TaskWithTags,
} from '@memex/core';
import {
  createCaptureService,
  createRepositoryCaptureStore,
  parseCaptureInput,
  type CapturedBy,
  type CapturedLink,
  type PageMetadata,
} from '@memex/core/capture';
import { applyProposal, rejectProposal, type ProposalRepository, type ProposalTarget } from '@memex/core/agent';
import { keys } from './keys';

/*
 * The Journal's writes, as plain functions over the Repository and the React
 * Query cache (no React, so they're unit-tested on the demo repository).
 * Every write shows up at once. New things (`compose`) are optimistic rows
 * with `temp-` ids, replaced by the saved row when the Repository answers,
 * and rolled back if it fails (saves.ts keeps them if the phone is offline).
 * Everything else goes through the change log (changes.ts). Links go through core's capture service, so a link
 * saved here dedupes exactly like one from the extension and is marked
 * `captured_by: 'app'` with this client's name.
 */

export type FileableKind = 'link' | 'note' | 'task';
export type EntryKind = FileableKind | 'jot';
/** A link from the share sheet can carry what the sharing app knew and why you saved it. */
export interface LinkExtras {
  title?: string | null;
  note?: string | null;
  /** `app` from the composer (the default), `share` from the share sheet. */
  capturedBy?: CapturedBy;
}

export type Composed =
  | Exclude<ComposerResult, { kind: 'empty' | 'link' }>
  | (Extract<ComposerResult, { kind: 'link' }> & LinkExtras);

export interface ComposeOptions {
  /**
   * The id to create a jot, note or task with (a UUID chosen on the phone).
   * The outbox retries with the same one, so a save that reached the server
   * but lost its answer is found again instead of saved twice.
   */
  id?: string;
  /**
   * A retry: look for an earlier copy of a link on the server, not in the
   * cache (the first try may have saved it before the connection dropped).
   */
  retry?: boolean;
  /** When it was written (ISO), for a save that waited offline; jots, notes and tasks keep it. */
  createdAt?: string;
}

export interface ComposeOutcome {
  kind: Composed['kind'];
  id: string;
  /** A link that was already saved (nothing new was created). */
  duplicate?: boolean;
  /** Spaces the item couldn't be filed in (it was saved anyway). */
  unfiled?: string[];
}

export interface ActionsDeps {
  queryClient: QueryClient;
  repository: Repository;
  /** Where edits go (changes.ts). */
  changes: ChangeLog;
  /** `captured_client` for links saved here, e.g. `memex-ios/0.1.0`. */
  client: string;
  /** Page metadata for new links (the scraper); optional. */
  enrich?: (url: string) => Promise<PageMetadata>;
  now?: () => Date;
}

type Row = { id: string };
type MembershipRow = { profile_id: string } & Record<string, string>;

const MEMBERSHIP = {
  link: { key: keys.linkMembership, column: 'link_id' },
  note: { key: keys.noteMembership, column: 'note_id' },
  task: { key: keys.taskMembership, column: 'task_id' },
} as const;

const TABLE = { jot: 'jots', link: 'links', note: 'notes', task: 'tasks' } as const;
const FILED_IN = { link: 'spaceLinks', note: 'spaceNotes', task: 'spaceTasks' } as const;

const LIST = { jot: keys.jots, link: keys.links, note: keys.notes, task: keys.tasks } as const;

let seq = 0;
const tempId = () => `temp-${Date.now().toString(36)}-${(seq += 1)}`;

/** The favicon fallback the web uses when the scraper has none. */
export const faviconFor = (url: string) => {
  const host = getHostname(url).replace(/^www\./, '');
  return host ? `https://www.google.com/s2/favicons?domain=${host}&sz=64` : undefined;
};

const capturedToRow = (link: CapturedLink, base: LinkWithTag): LinkWithTag => ({
  ...base,
  id: link.id,
  url: link.url,
  title: link.title ?? undefined,
  description: link.description ?? undefined,
  favicon_url: link.favicon_url ?? undefined,
  preview_image_url: link.preview_image_url ?? undefined,
  source: link.source,
  source_id: link.source_id,
  lists: link.lists ?? [],
  captured_by: link.captured_by,
  captured_client: link.captured_client,
  url_key: link.url_key,
  created_at: link.created_at || base.created_at,
});

/** One pin's new state (spaces/pinMenu.ts). */
export interface PinChange {
  id: string;
  pinned: boolean;
  position: number | null;
}

export const createJournalActions = ({ queryClient, repository, changes, client, enrich, now = () => new Date() }: ActionsDeps) => {
  const list = <T extends Row>(key: QueryKey) => queryClient.getQueryData<T[]>(key);
  const setList = <T extends Row>(key: QueryKey, update: (rows: T[]) => T[]) =>
    queryClient.setQueryData<T[]>(key, (rows) => update(rows ?? []));
  const add = <T extends Row>(key: QueryKey, row: T) => setList<T>(key, (rows) => [...rows, row]);
  const drop = (key: QueryKey, id: string) => setList<Row>(key, (rows) => rows.filter((r) => r.id !== id));
  const swap = <T extends Row>(key: QueryKey, id: string, next: T) =>
    setList<T>(key, (rows) => (rows.some((r) => r.id === id) ? rows.map((r) => (r.id === id ? next : r)) : [...rows, next]));
  const stamp = () => now().toISOString();

  const memberRow = (kind: FileableKind, id: string, spaceId: string): MembershipRow =>
    ({ profile_id: spaceId, [MEMBERSHIP[kind].column]: id }) as MembershipRow;
  const isMember = (kind: FileableKind, id: string, spaceId: string) => (row: MembershipRow) =>
    row.profile_id === spaceId && row[MEMBERSHIP[kind].column] === id;
  const setMembers = (kind: FileableKind, update: (rows: MembershipRow[]) => MembershipRow[]) =>
    queryClient.setQueryData<MembershipRow[]>(MEMBERSHIP[kind].key, (rows) => update(rows ?? []));

  const addToSpace = (kind: FileableKind, spaceId: string, id: string) =>
    kind === 'link'
      ? repository.spaceLinks.addLinks(spaceId, [id])
      : kind === 'note'
        ? repository.spaceNotes.addNotes(spaceId, [id])
        : repository.spaceTasks.addTasks(spaceId, [id]);

  const fileIn = (kind: FileableKind, spaceId: string, ids: string[]) =>
    ids.forEach((id) => changes.create(FILED_IN[kind], filingKey(spaceId, id), memberRow(kind, id, spaceId)));

  /** The Repository as core's applyProposal sees it, every write going through the change log. */
  const update = (table: 'links' | 'notes' | 'tasks') => ({
    update: async (id: string, fields: object) => changes.update(table, id, { ...fields }),
  });
  const writer = {
    links: update('links'),
    notes: update('notes'),
    tasks: update('tasks'),
    spaceLinks: { addLinks: async (spaceId: string, ids: string[]) => fileIn('link', spaceId, ids) },
    spaceNotes: { addNotes: async (spaceId: string, ids: string[]) => fileIn('note', spaceId, ids) },
    spaceTasks: { addTasks: async (spaceId: string, ids: string[]) => fileIn('task', spaceId, ids) },
    proposals: { decide: async (id: string, status: string) => changes.remove('proposals', id, { status }) },
  } as unknown as ProposalRepository;

  /** Optimistic membership rows for a new item, keyed by its temp id until it's saved. */
  const showFiled = (kind: FileableKind, id: string, spaceIds: string[]) =>
    setMembers(kind, (rows) => [...rows, ...spaceIds.filter((s) => !rows.some(isMember(kind, id, s))).map((s) => memberRow(kind, id, s))]);
  const renameFiled = (kind: FileableKind, from: string, to: string) => {
    const column = MEMBERSHIP[kind].column;
    setMembers(kind, (rows) => rows.map((r) => (r[column] === from ? { ...r, [column]: to } : r)));
  };
  const dropFiled = (kind: FileableKind, id: string) => {
    const column = MEMBERSHIP[kind].column;
    setMembers(kind, (rows) => rows.filter((r) => r[column] !== id));
  };

  /** File a freshly saved item; returns the spaces that failed (the item stays saved). */
  const fileNew = async (kind: FileableKind, id: string, spaceIds: string[]) => {
    const results = await Promise.allSettled(spaceIds.map((s) => addToSpace(kind, s, id)));
    const failed = spaceIds.filter((_, i) => results[i].status === 'rejected');
    failed.forEach((s) => setMembers(kind, (rows) => rows.filter((r) => !isMember(kind, id, s)(r))));
    return failed;
  };

  /** Create a note or task with its filing shown at once. */
  const createItem = async <T extends Row>(
    kind: 'note' | 'task',
    temp: T,
    spaceIds: string[],
    create: () => Promise<T>,
  ): Promise<ComposeOutcome> => {
    await queryClient.cancelQueries({ queryKey: LIST[kind] });
    add(LIST[kind], temp);
    showFiled(kind, temp.id, spaceIds);
    let row: T;
    try {
      row = await create();
    } catch (error) {
      drop(LIST[kind], temp.id);
      dropFiled(kind, temp.id);
      throw error;
    }
    swap(LIST[kind], temp.id, row);
    renameFiled(kind, temp.id, row.id);
    const unfiled = await fileNew(kind, row.id, spaceIds);
    return { kind, id: row.id, unfiled: unfiled.length ? unfiled : undefined };
  };

  const captureLink = async (
    { url, title, note, capturedBy = 'app' }: { url: string } & LinkExtras,
    spaceIds: string[],
    fresh = false,
  ): Promise<ComposeOutcome> => {
    const parsed = parseCaptureInput({ url, title, note, favicon: faviconFor(url) }, { defaultCapturedBy: capturedBy, defaultClient: client });
    if (!parsed.ok) throw new Error(parsed.error);
    const input = parsed.value;
    const at = stamp();
    const temp: LinkWithTag = {
      id: tempId(),
      user_id: '',
      project_id: 'pending',
      url: input.url,
      title: input.title ?? undefined,
      description: input.description ?? undefined,
      favicon_url: input.favicon ?? undefined,
      source: input.source,
      source_id: input.sourceId,
      captured_by: input.capturedBy,
      captured_client: client,
      created_at: at,
      updated_at: at,
      order_index: 0,
    };
    await queryClient.cancelQueries({ queryKey: keys.links });
    const cached = list<LinkWithTag>(keys.links);
    add(keys.links, temp);
    showFiled('link', temp.id, spaceIds);

    // A retry from the outbox reads the server's links, not a cache that may predate the first try.
    const capture = createCaptureService(
      createRepositoryCaptureStore(repository, { links: cached && !fresh ? () => cached : undefined }),
      { enrich },
    );
    let result: Awaited<ReturnType<typeof capture.capture>>;
    try {
      result = await capture.capture(input);
    } catch (error) {
      drop(keys.links, temp.id);
      dropFiled('link', temp.id);
      throw error;
    }

    if (result.duplicate) {
      drop(keys.links, temp.id);
      dropFiled('link', temp.id);
      showFiled('link', result.link.id, spaceIds);
    } else {
      swap(keys.links, temp.id, capturedToRow(result.link, temp));
      renameFiled('link', temp.id, result.link.id);
    }
    const unfiled = await fileNew('link', result.link.id, spaceIds);
    return { kind: 'link', id: result.link.id, duplicate: result.duplicate, unfiled: unfiled.length ? unfiled : undefined };
  };

  return {
    /** Save what the composer parsed: a jot, a link, a task or a note, filed in its @spaces. */
    async compose(result: Composed, { id, retry = false, createdAt }: ComposeOptions = {}): Promise<ComposeOutcome> {
      const spaceIds = result.spaces.map((s) => s.id);
      const at = createdAt ?? stamp();
      const given = { ...(id ? { id } : {}), ...(createdAt ? { created_at: createdAt } : {}) };
      switch (result.kind) {
        case 'jot': {
          // A jot lives in one place: the first @space, else the Journal itself.
          const profile_id = spaceIds[0] ?? null;
          const temp: SelfMessage = { id: tempId(), user_id: '', profile_id, body: result.body, created_at: at, updated_at: at };
          await queryClient.cancelQueries({ queryKey: keys.jots });
          add(keys.jots, temp);
          try {
            const row = await repository.jots.create({ ...given, profile_id, body: result.body });
            swap(keys.jots, temp.id, row);
            return { kind: 'jot', id: row.id };
          } catch (error) {
            drop(keys.jots, temp.id);
            throw error;
          }
        }
        case 'task': {
          const temp: TaskWithTags = { id: tempId(), user_id: '', title: result.title, is_done: false, order_index: -1, created_at: at, updated_at: at };
          return createItem('task', temp, spaceIds, async () => ({ ...(await repository.tasks.create({ ...given, title: result.title })) }));
        }
        case 'note': {
          const temp: NoteWithTags = { id: tempId(), user_id: '', title: result.title, body: result.body, order_index: 0, created_at: at, updated_at: at };
          return createItem('note', temp, spaceIds, async () => ({ ...(await repository.notes.create({ ...given, title: result.title, body: result.body })) }));
        }
        case 'link':
          return captureLink(result, spaceIds, retry);
      }
    },

    /* Everything below shows at once and is sent behind it (changes.ts). */

    /** Tick or untick a task. */
    async setTaskDone(task: TaskWithTags, done: boolean) {
      if (task.id.startsWith('temp-')) return;
      changes.update('tasks', task.id, { is_done: done });
    },

    /** Set a task's due date (a `YYYY-MM-DD` day), or clear it with null. */
    async setTaskDue(task: TaskWithTags, due: string | null) {
      if (task.id.startsWith('temp-')) return;
      changes.update('tasks', task.id, { due_date: due });
    },

    /** Rename a task (one line, up to 200 characters, like the composer's tasks). */
    async renameTask(task: TaskWithTags, title: string) {
      const clean = title.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (task.id.startsWith('temp-') || !clean || clean === task.title) return;
      changes.update('tasks', task.id, { title: clean });
    },

    /**
     * Save a note's title and markdown. Plain text in, plain text stored
     * (notes stay portable); an empty title is stored as null, like the web.
     */
    async updateNote(note: NoteWithTags, next: { title: string; body: string }) {
      if (note.id.startsWith('temp-')) return;
      // What the text was, so an edit that goes out late can tell if another device changed it meanwhile
      const saved = applyChanges('notes', list<NoteWithTags>(keys.notes) ?? [], changes.view('notes')).find((n) => n.id === note.id);
      changes.update(
        'notes',
        note.id,
        { title: next.title.trim() || null, body: next.body },
        saved ? { base: { body: fingerprint(saved.body ?? '') } } : {},
      );
    },

    /**
     * Approve or reject an agent's Inbox proposal with core's applyProposal /
     * rejectProposal (the web Inbox's path). It leaves the list at once.
     * Rejects when the item it's about is gone.
     */
    async decideProposal(proposal: InboxProposal, target: ProposalTarget | null, decision: 'apply' | 'reject') {
      if (decision === 'apply') await applyProposal(writer, proposal, target);
      else await rejectProposal(writer, proposal);
    },

    /** File an item in a space (idempotent). */
    async file(kind: FileableKind, id: string, spaceId: string) {
      fileIn(kind, spaceId, [id]);
    },

    /**
     * Pin, unpin or reorder pinned sites: the global pins (`spaceId` null:
     * links.is_super_favorite / pin_position) or one space's (profile_links).
     */
    async setPins(spaceId: string | null, pins: PinChange[]) {
      pins.forEach(({ id, pinned, position }) => {
        const pin = { is_super_favorite: pinned, pin_position: position };
        if (spaceId) changes.update('spaceLinks', filingKey(spaceId, id), pin, { quiet: true });
        else changes.update('links', id, pin, { quiet: true });
      });
    },

    /** Space order and hiding (docs/spaces-row.md): new places for some spaces and/or a space hidden from the pill rows. */
    async setSpaces(updates: { id: string; position?: number | null; hidden?: boolean }[]) {
      updates.forEach(({ id, ...fields }) => changes.update('spaces', id, fields));
    },

    /** Take an item out of a space. */
    async unfile(kind: FileableKind, id: string, spaceId: string) {
      changes.remove(FILED_IN[kind], filingKey(spaceId, id));
    },

    /** Delete for real (the Undo window is over; see deleteQueue.ts). */
    async remove(kind: EntryKind, id: string) {
      if (id.startsWith('temp-')) return;
      changes.remove(TABLE[kind], id);
    },
  };
};

export type JournalActions = ReturnType<typeof createJournalActions>;

/** `link:abc` → `{ kind: 'link', id: 'abc' }` (entry ids are stream item keys). */
export const parseEntryId = (entryId: string): { kind: EntryKind; id: string } => {
  const at = entryId.indexOf(':');
  return { kind: entryId.slice(0, at) as EntryKind, id: entryId.slice(at + 1) };
};
