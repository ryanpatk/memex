/**
 * CaptureStore (packages/core/src/capture/service.ts) over PostgREST, for
 * one user. Every query goes through `userScope`, so it is limited to the
 * token's user; join rows are written only for ids the service has already
 * ownership-checked.
 */
import {
  CAPTURE_DATE_COLUMNS,
  CaptureConflictError,
  type CapturedLink,
  type LinkContentUpdate,
  type CaptureList,
  type CaptureStore,
  type LinkMatch,
  type NewCapturedLink,
} from '../../packages/core/src/capture';
import { DbError, inList, pgQuote, type UserDb } from './db';

/** Columns capture reads and returns (also the API's link shape). */
export const LINK_COLUMNS =
  'id,url,title,description,favicon_url,preview_image_url,source,source_id,lists,captured_by,captured_client,url_key,created_at,excerpt,content_meta,content_status,content_fetched_at';

/** The only columns the read behind a capture may write (capture/enrich.ts). */
const CONTENT_COLUMNS = ['excerpt', 'content_meta', 'content_status', 'content_fetched_at', 'title', 'description', 'favicon_url', 'preview_image_url'] as const;

/**
 * Until migration 20261220120000 is applied, links has no posted_at or
 * platform_saved_at, and PostgREST refuses an insert that names them
 * (PGRST204; 42703 from Postgres itself). Such an insert is sent again
 * without them, and later inserts on this isolate leave them out until this
 * long has passed, then try them again; reads never name them.
 */
const DATE_COLUMNS_RECHECK_MS = 10 * 60_000;
let dateColumnsMissingAt: number | null = null;

/** Tests: forget that the date columns were missing. */
export const resetCaptureDateColumns = () => {
  dateColumnsMissingAt = null;
};

const isMissingColumn = (err: unknown) => err instanceof DbError && (err.code === 'PGRST204' || err.code === '42703');
const hasDates = (row: object) => CAPTURE_DATE_COLUMNS.some((column) => column in row);
const withoutDates = <T extends object>(row: T): T => {
  const copy = { ...row } as Record<string, unknown>;
  for (const column of CAPTURE_DATE_COLUMNS) delete copy[column];
  return copy as T;
};

/** Insert rows that may carry the date columns, leaving them out where the database has none yet. */
async function insertWithDates<R, T extends object>(rows: T[], insert: (rows: T[]) => Promise<R>, now: () => number = Date.now): Promise<R> {
  const missing = dateColumnsMissingAt != null && now() - dateColumnsMissingAt < DATE_COLUMNS_RECHECK_MS;
  if (!rows.some(hasDates)) return insert(rows);
  if (missing) return insert(rows.map(withoutDates));
  try {
    const out = await insert(rows);
    dateColumnsMissingAt = null;
    return out;
  } catch (err) {
    if (!isMissingColumn(err)) throw err;
    dateColumnsMissingAt = now();
    return insert(rows.map(withoutDates));
  }
}

const DEFAULT_PROJECT_NAME = 'Library';
const MAX_CANDIDATES = 25;
/** A batch's candidate filter is split so no PostgREST URL gets long (kept under ~7 KB encoded; servers commonly allow 8 KB). */
const MAX_FILTER_CHARS = 4500;

/**
 * `*fragment*` for LIKE. Fragments are built from validated ids, so the only
 * wildcard they can hold is `_` (YouTube ids); a looser match only over-fetches.
 */
const likeAnywhere = (fragment: string) => pgQuote(`*${fragment}*`);

/** The PostgREST `or=(…)` filter for a match. Over-fetches on purpose; the service re-checks each row. */
export function candidateFilter(match: LinkMatch): string {
  return `(${candidateTerms(match).join(',')})`;
}

/**
 * `or=(…)` filters covering many matches, each under MAX_FILTER_CHARS, so a
 * batch of 25 is one to a few reads instead of 25.
 */
export function candidateFilters(matches: LinkMatch[]): string[] {
  const filters: string[] = [];
  let terms: string[] = [];
  let size = 0;
  for (const match of matches) {
    const own = candidateTerms(match);
    const length = own.reduce((n, t) => n + t.length + 1, 0);
    if (terms.length && size + length > MAX_FILTER_CHARS) {
      filters.push(`(${terms.join(',')})`);
      terms = [];
      size = 0;
    }
    terms.push(...own);
    size += length;
  }
  if (terms.length) filters.push(`(${terms.join(',')})`);
  return filters;
}

function candidateTerms(match: LinkMatch): string[] {
  const terms: string[] = [];
  if (match.sourceId) terms.push(`and(source.eq.${pgQuote(match.source)},source_id.eq.${pgQuote(match.sourceId)})`);
  if (match.urlKey) terms.push(`url_key.eq.${pgQuote(match.urlKey)}`);
  if (match.urls.length) terms.push(`url.in.(${match.urls.map(pgQuote).join(',')})`);
  for (const fragment of match.idFragments) terms.push(`url.like.${likeAnywhere(fragment)}`);
  return terms;
}

export function createPostgrestCaptureStore(db: UserDb): CaptureStore {
  let projectId: Promise<string> | null = null;

  /** The hidden legacy 'Library' project every link still needs (links.project_id is NOT NULL). */
  const defaultProjectId = () =>
    (projectId ??= (async () => {
      const existing = await db.select<{ id: string }>('projects', {
        name: `eq.${DEFAULT_PROJECT_NAME}`,
        select: 'id',
        limit: '1',
      });
      if (existing[0]) return existing[0].id;
      const created = await db.insert<{ id: string }>('projects', {
        name: DEFAULT_PROJECT_NAME,
        description: 'Default link library (hidden)',
        is_starred: false,
      });
      return created[0].id;
    })());

  const owned = async (table: 'links' | 'profiles' | 'tags', ids: string[]) => {
    if (!ids.length) return [];
    const rows = await db.select<{ id: string }>(table, { id: inList(ids), select: 'id' });
    const found = new Set(rows.map((r) => r.id));
    return ids.filter((id) => found.has(id));
  };

  return {
    async findCandidates(match) {
      return db.select<CapturedLink>('links', {
        or: candidateFilter(match),
        select: LINK_COLUMNS,
        order: 'created_at.asc',
        limit: String(MAX_CANDIDATES),
      });
    },

    async insertLink(link: NewCapturedLink) {
      const project = await defaultProjectId();
      // New captures go to the top of the stack, matching the app.
      const top = await db.select<{ order_index: number }>('links', {
        project_id: `eq.${project}`,
        select: 'order_index',
        order: 'order_index.asc',
        limit: '1',
      });
      try {
        const rows = await insertWithDates([{ ...link, project_id: project, order_index: (top[0]?.order_index ?? 1) - 1 }], ([row]) =>
          db.insert<CapturedLink>('links', row!),
        );
        return pick(rows[0]);
      } catch (err) {
        if (err instanceof DbError && err.code === '23505') throw new CaptureConflictError();
        throw err;
      }
    },

    async findCandidatesMany(matches) {
      const filters = candidateFilters(matches);
      const pages = await Promise.all(
        filters.map((or) =>
          db.select<CapturedLink>('links', {
            or,
            select: LINK_COLUMNS,
            order: 'created_at.asc',
            // Room for every match in this read to bring back a few rows.
            limit: String(MAX_CANDIDATES * 4),
          }),
        ),
      );
      const seen = new Set<string>();
      return pages.flat().filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));
    },

    async topOrderIndex() {
      const project = await defaultProjectId();
      const top = await db.select<{ order_index: number | null }>('links', {
        project_id: `eq.${project}`,
        select: 'order_index',
        order: 'order_index.asc.nullslast',
        limit: '1',
      });
      return top[0]?.order_index ?? 1;
    },

    async insertLinks(links: NewCapturedLink[]) {
      if (!links.length) return [];
      const project = await defaultProjectId();
      try {
        // One INSERT for the batch; PostgREST answers with the rows in the order
        // sent. A bulk insert needs every object to carry the same keys, so a
        // key only some rows have (the excerpt) is null on the others.
        const keys = [...new Set(links.flatMap((link) => Object.keys(link)))];
        const rows = await insertWithDates(
          links.map((link) => ({
            ...Object.fromEntries(keys.map((key) => [key, (link as Record<string, unknown>)[key] ?? null])),
            project_id: project,
          })),
          (all) => db.insert<CapturedLink>('links', all),
        );
        return rows.map(pick);
      } catch (err) {
        if (err instanceof DbError && err.code === '23505') throw new CaptureConflictError();
        throw err;
      }
    },

    async setLists(linkId: string, lists: CaptureList[]) {
      await db.update('links', { id: `eq.${linkId}` }, { lists });
    },

    ownedLinkIds: (ids) => owned('links', ids),
    ownedSpaceIds: (ids) => owned('profiles', ids),
    ownedTagIds: (ids) => owned('tags', ids),

    async addToSpace(linkId, spaceId) {
      await db.joinInsert('profile_links', [{ profile_id: spaceId, link_id: linkId }], 'profile_id,link_id');
    },

    async addTags(linkId, tagIds) {
      await db.joinInsert(
        'link_tags',
        tagIds.map((tag_id) => ({ link_id: linkId, tag_id })),
        'link_id,tag_id',
      );
    },

    async getLink(linkId) {
      const rows = await db.select<CapturedLink>('links', { id: `eq.${linkId}`, select: LINK_COLUMNS, limit: '1' });
      return rows[0] ?? null;
    },

    async updateContent(linkId, update: LinkContentUpdate) {
      const patch: Record<string, unknown> = {};
      for (const column of CONTENT_COLUMNS) if (update[column] !== undefined) patch[column] = update[column];
      if (Object.keys(patch).length) await db.update('links', { id: `eq.${linkId}` }, patch);
    },

    async deleteLink(linkId) {
      const rows = await db.delete<{ id: string }>('links', { id: `eq.${linkId}`, select: 'id' });
      return rows.length > 0;
    },
  };
}

const COLUMNS = LINK_COLUMNS.split(',') as (keyof CapturedLink)[];
/** Trim an inserted row (`select=*` on insert) to the API's link shape. */
const pick = (row: CapturedLink): CapturedLink =>
  Object.fromEntries(COLUMNS.map((c) => [c, row[c] ?? null])) as unknown as CapturedLink;
