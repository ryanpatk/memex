/**
 * @memex/core/http — the Repository over memexd, the plain Go backend
 * (backend/README.md). Phase 1: READS ONLY. Every write method rejects with
 * HttpRepositoryNotImplementedError until Phase 2; `createSupabaseRepository`
 * stays the default everywhere and nothing in the apps uses this yet.
 *
 * Reads answer exactly as the Supabase adapter does (same rows, fields,
 * order and counts; backend/README.md → Parity lists the few differences):
 * the parity test (parity.test.ts, backend/scripts/parity.sh) runs both
 * against one synthetic database and compares them.
 *
 * Auth stays Supabase's in Phases 1–4: pass the existing AuthRepository and
 * a function returning the current access token, sent as a bearer token.
 */
import type {
  AuthRepository,
  LinkDelta,
  LinkReadOptions,
  Repository,
} from '../repository'
import { orderSpaces } from '../spaceOrder'
import type {
  AgentToken,
  ApiToken,
  Deck,
  DeckLink,
  DeckShare,
  InboxProposal,
  ItemCounts,
  LinkWithTag,
  NoteWithTags,
  Profile,
  ProfileLinkMembership,
  ProfileLinkWithLink,
  Project,
  ProjectWithCounts,
  SavedView,
  SelfMessage,
  Tag,
  TaskWithTags,
} from '../types'

/** The part of fetch this adapter uses (core is typed without the DOM). */
export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{
  ok: boolean
  status: number
  headers: { get(name: string): string | null }
  json(): Promise<unknown>
  text(): Promise<string>
}>

export interface HttpRepositoryOptions {
  /** memexd's origin, e.g. https://memexd.example.com (no trailing /v1). */
  baseUrl: string
  /** The signed-in user's access token (Supabase's, in Phases 1–4); null when signed out. */
  getAccessToken: () => string | null | Promise<string | null>
  /** Sign-in, sign-out and sessions: Supabase's until built-in sessions land. */
  auth: AuthRepository
  /** Defaults to globalThis.fetch. */
  fetch?: FetchLike
  /** Links per page for full reads (memexd allows up to 5,000). Default 2,000. */
  linkPageSize?: number
}

/** memexd answered with an error. `status` drives isTransientError (408, 429, 5xx). */
export class HttpRepositoryError extends Error {
  readonly status: number
  readonly code: string
  readonly requestId: string | undefined
  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message)
    this.name = 'HttpRepositoryError'
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}

/** A write called on the read-only Phase 1 adapter. */
export class HttpRepositoryNotImplementedError extends Error {
  readonly method: string
  constructor(method: string) {
    super(
      `createHttpRepository: ${method} is not implemented until Phase 2 (writes); use createSupabaseRepository for writes`,
    )
    this.name = 'HttpRepositoryNotImplementedError'
    this.method = method
  }
}

interface List<T> {
  items: T[]
}

interface LinksPage {
  items: (LinkWithTag & { changed_at?: string | null })[]
  next_cursor: string | null
  total?: number
}

interface DeletionsPage {
  items: { link_id: string; deleted_at: string }[]
  next_cursor: string | null
}

/** Ids per `ids=` request, as the Supabase adapter batches them (short URLs). */
const ID_BATCH = 100

/** The link alone: changed_at is the sync's business, not a field of the link (as in the Supabase adapter). */
const withoutChangedAt = (row: LinkWithTag & { changed_at?: string | null }): LinkWithTag => {
  const link = { ...row }
  delete link.changed_at
  return link
}

/** One row per id, the first kept. */
const uniqueById = <Row extends { id: string }>(rows: Row[]): Row[] => {
  const seen = new Set<string>()
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
}

const query = (params: Record<string, string | string[] | undefined>): string => {
  const parts: string[] = []
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    for (const v of Array.isArray(value) ? value : [value]) {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`)
    }
  }
  return parts.length ? `?${parts.join('&')}` : ''
}

export const createHttpRepository = (options: HttpRepositoryOptions): Repository => {
  const base = options.baseUrl.replace(/\/+$/, '')
  const pageSize = Math.min(5000, Math.max(1, Math.floor(options.linkPageSize ?? 2000)))
  const doFetch: FetchLike | undefined = options.fetch ?? (globalThis as { fetch?: FetchLike }).fetch
  if (!doFetch) throw new Error('createHttpRepository: no fetch available; pass options.fetch')

  /** GET a /v1 path; null for a 404 when `nullOn404`. */
  async function get<T>(path: string, nullOn404: true): Promise<T | null>
  async function get<T>(path: string, nullOn404?: false): Promise<T>
  async function get<T>(path: string, nullOn404 = false): Promise<T | null> {
    const token = await options.getAccessToken()
    if (!token) throw new HttpRepositoryError(401, 'unauthorized', 'Not signed in')
    const response = await doFetch!(`${base}/v1${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (response.ok) return (await response.json()) as T
    if (response.status === 404 && nullOn404) return null
    let code = 'http_error'
    let message = `memexd answered ${response.status}`
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string } }
      code = body.error?.code ?? code
      message = body.error?.message ?? message
    } catch {
      // not JSON: keep the status line
    }
    throw new HttpRepositoryError(response.status, code, message, response.headers.get('X-Request-ID') ?? undefined)
  }

  const items = async <T>(path: string): Promise<T[]> => (await get<List<T>>(path)).items

  /** Every link a query matches, page after page (keyset pages can't be read in parallel). */
  const allLinks = async (
    params: Record<string, string | string[] | undefined>,
    options: LinkReadOptions = {},
  ): Promise<(LinkWithTag & { changed_at?: string | null })[]> => {
    const rows: LinksPage['items'] = []
    let cursor: string | undefined
    let total: number | null = null
    for (let first = true; ; first = false) {
      const page = await get<LinksPage>(
        `/links${query({ ...params, limit: String(pageSize), cursor, include_total: first && options.onProgress ? '1' : undefined })}`,
      )
      if (first) total = typeof page.total === 'number' ? page.total : null
      for (const row of page.items) rows.push(row)
      options.onProgress?.({ loaded: rows.length, total })
      if (!page.next_cursor) return rows
      cursor = page.next_cursor
    }
  }

  const allDeletions = async (since: string): Promise<DeletionsPage['items']> => {
    const rows: DeletionsPage['items'] = []
    let cursor: string | undefined
    for (;;) {
      const page = await get<DeletionsPage>(`/link-deletions${query({ since, limit: '5000', cursor })}`)
      for (const row of page.items) rows.push(row)
      if (!page.next_cursor) return rows
      cursor = page.next_cursor
    }
  }

  const getAllLinks = async (readOptions: LinkReadOptions = {}): Promise<LinkWithTag[]> =>
    uniqueById(await allLinks({ order: 'created' }, readOptions)).map(withoutChangedAt)

  const manualLinks = async (params: Record<string, string | string[]>): Promise<LinkWithTag[]> =>
    (await allLinks({ order: 'manual', ...params })).map(withoutChangedAt)

  const notYet = (method: string) => async (): Promise<never> => {
    throw new HttpRepositoryNotImplementedError(method)
  }

  return {
    auth: options.auth,

    counts: {
      get: () => get<ItemCounts>('/counts'),
    },

    links: {
      getAll: getAllLinks,
      getById: async (id) => {
        const row = await get<LinkWithTag & { changed_at?: string | null }>(`/links/${encodeURIComponent(id)}`, true)
        return row ? withoutChangedAt(row) : null
      },
      getByIds: async (ids) => {
        const wanted = [...new Set(ids)].filter(Boolean)
        const batches: string[][] = []
        for (let i = 0; i < wanted.length; i += ID_BATCH) batches.push(wanted.slice(i, i + ID_BATCH))
        const answers = await Promise.all(batches.map((batch) => allLinks({ ids: batch.join(',') })))
        return answers.flat().map(withoutChangedAt)
      },
      getDelta: async (since, readOptions = {}): Promise<LinkDelta> => {
        const [upserts, tombstones] = await Promise.all([
          allLinks({ order: 'changed', changed_since: since }, readOptions),
          allDeletions(since),
        ])
        let watermark: string | null = null
        let newest = -Infinity
        const consider = (at: string | null | undefined) => {
          const ms = at ? Date.parse(at) : NaN
          if (ms > newest) {
            newest = ms
            watermark = at as string
          }
        }
        upserts.forEach((row) => consider(row.changed_at))
        tombstones.forEach((row) => consider(row.deleted_at))
        return {
          supported: true,
          upserts: uniqueById(upserts).map(withoutChangedAt),
          deletedIds: [...new Set(tombstones.map((row) => row.link_id))],
          watermark,
        }
      },
      getByTag: (tagId) => manualLinks({ tag_id: tagId }),
      getByProject: (projectId) => manualLinks({ project_id: projectId }),
      getByProjects: (projectIds) => (projectIds.length === 0 ? getAllLinks() : manualLinks({ project_id: projectIds })),
      create: notYet('links.create'),
      createMany: notYet('links.createMany'),
      update: notYet('links.update'),
      delete: notYet('links.delete'),
      reorder: notYet('links.reorder'),
      setTags: notYet('links.setTags'),
    },

    notes: {
      getAll: () => items<NoteWithTags>('/notes'),
      create: notYet('notes.create'),
      update: notYet('notes.update'),
      delete: notYet('notes.delete'),
      setTags: notYet('notes.setTags'),
    },

    tasks: {
      getAll: () => items<TaskWithTags>('/tasks'),
      create: notYet('tasks.create'),
      update: notYet('tasks.update'),
      delete: notYet('tasks.delete'),
      setTags: notYet('tasks.setTags'),
    },

    tags: {
      getAll: () => items<Tag>('/tags'),
      getById: (id) => get<Tag>(`/tags/${encodeURIComponent(id)}`, true),
      getUsageCount: async (tagId) => (await get<{ count: number }>(`/tags/${encodeURIComponent(tagId)}/usage`)).count,
      create: notYet('tags.create'),
      update: notYet('tags.update'),
      delete: notYet('tags.delete'),
    },

    spaces: {
      // memexd already orders them; orderSpaces again keeps the order identical to the Supabase adapter's.
      getAll: async () => orderSpaces(await items<Profile>('/spaces')),
      getById: (id) => get<Profile>(`/spaces/${encodeURIComponent(id)}`, true),
      create: notYet('spaces.create'),
      update: notYet('spaces.update'),
      delete: notYet('spaces.delete'),
    },

    jots: {
      getAll: () => items<SelfMessage>('/jots'),
      create: notYet('jots.create'),
      update: notYet('jots.update'),
      delete: notYet('jots.delete'),
    },

    spaceLinks: {
      listMembership: () => items<ProfileLinkMembership>('/space-links'),
      getBySpace: (spaceId) => items<ProfileLinkWithLink>(`/spaces/${encodeURIComponent(spaceId)}/links`),
      setSuperFavorite: notYet('spaceLinks.setSuperFavorite'),
      addLinks: notYet('spaceLinks.addLinks'),
      removeLink: notYet('spaceLinks.removeLink'),
    },

    spaceNotes: {
      listMembership: () => items<{ profile_id: string; note_id: string }>('/space-notes'),
      addNotes: notYet('spaceNotes.addNotes'),
      removeNote: notYet('spaceNotes.removeNote'),
    },

    spaceTasks: {
      listMembership: () => items<{ profile_id: string; task_id: string }>('/space-tasks'),
      addTasks: notYet('spaceTasks.addTasks'),
      removeTask: notYet('spaceTasks.removeTask'),
    },

    // memexd never sends token_hash; nothing reads it from a list (the hash is only ever written).
    apiTokens: {
      getAll: () => items<ApiToken>('/api-tokens'),
      create: notYet('apiTokens.create'),
      delete: notYet('apiTokens.delete'),
    },

    agentTokens: {
      getAll: () => items<AgentToken>('/agent-tokens'),
      revoke: notYet('agentTokens.revoke'),
      revokeAll: notYet('agentTokens.revokeAll'),
    },

    proposals: {
      getPending: () => items<InboxProposal>('/inbox-proposals'),
      decide: notYet('proposals.decide'),
    },

    views: {
      getAll: () => items<SavedView>('/saved-views'),
      create: notYet('views.create'),
      update: notYet('views.update'),
      delete: notYet('views.delete'),
    },

    decks: {
      getAll: () => items<Deck>('/decks'),
      create: notYet('decks.create'),
      update: notYet('decks.update'),
      delete: notYet('decks.delete'),
    },

    deckLinks: {
      getAll: () => items<DeckLink>('/deck-links'),
      add: notYet('deckLinks.add'),
      remove: notYet('deckLinks.remove'),
      reorder: notYet('deckLinks.reorder'),
    },

    deckShares: {
      getAll: () => items<DeckShare>('/deck-shares'),
      revoke: notYet('deckShares.revoke'),
    },

    projects: {
      getAll: () => items<ProjectWithCounts>('/projects'),
      getById: (id) => get<Project>(`/projects/${encodeURIComponent(id)}`, true),
      create: notYet('projects.create'),
      update: notYet('projects.update'),
      delete: notYet('projects.delete'),
    },
  }
}
