/**
 * @memex/core/http — the Repository over memexd, the plain Go backend
 * (backend/README.md). Every read and write of the Repository (Phase 2);
 * `createSupabaseRepository` stays the default everywhere; the web app uses
 * this only in a build with VITE_API_BACKEND=go (src/data/createAppRepository.ts).
 *
 * It answers exactly as the Supabase adapter does (same rows, fields, order
 * and counts; backend/README.md → Parity lists the few differences): the
 * parity test (parity.test.ts, backend/scripts/parity.sh) runs both against
 * one synthetic database, reads and write flows, and compares them. A write
 * memexd refuses rejects with HttpRepositoryError carrying the HTTP status
 * and Postgres' code (`23505` for a unique violation, as PostgREST's errors
 * carry it, so isUniqueViolation works on both).
 *
 * Auth stays Supabase's in Phases 1–4: pass the existing AuthRepository and
 * a function returning the current access token, asked before every request
 * and sent as a bearer token (@memex/core/supabase createAccessTokenReader).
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
  Link,
  LinkWithTag,
  Note,
  NoteWithTags,
  Profile,
  ProfileLinkMembership,
  ProfileLinkWithLink,
  Project,
  ProjectWithCounts,
  SavedView,
  SelfMessage,
  Tag,
  Task,
  TaskWithTags,
} from '../types'

/** The part of fetch this adapter uses (core is typed without the DOM). */
export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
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

  /** Call a /v1 path; the parsed answer, undefined for a 204, null for a 404 when `nullOn404`. */
  const call = async (method: string, path: string, body: unknown, nullOn404: boolean): Promise<unknown> => {
    const token = await options.getAccessToken()
    if (!token) throw new HttpRepositoryError(401, 'unauthorized', 'Not signed in')
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await doFetch!(`${base}/v1${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (response.status === 204) return undefined
    if (response.ok) return await response.json()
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

  /** GET a /v1 path; null for a 404 when `nullOn404`. */
  async function get<T>(path: string, nullOn404: true): Promise<T | null>
  async function get<T>(path: string, nullOn404?: false): Promise<T>
  async function get<T>(path: string, nullOn404 = false): Promise<T | null> {
    return (await call('GET', path, undefined, nullOn404)) as T | null
  }

  /** A write: POST, PATCH, PUT or DELETE with a JSON body (none for undefined). */
  const send = async <T = void>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> =>
    (await call(method, path, body, false)) as T

  const id = (value: string) => encodeURIComponent(value)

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
      create: (data) => send<Link>('POST', '/links', data),
      createMany: async (rows) => {
        if (rows.length === 0) return
        await send('POST', '/links/batch', { rows })
      },
      update: (linkId, updates) => send<Link>('PATCH', `/links/${id(linkId)}`, updates),
      delete: (linkId) => send('DELETE', `/links/${id(linkId)}`),
      reorder: async (links) => {
        if (links.length === 0) return
        await send('POST', '/links/reorder', { links: links.map(({ id, order_index }) => ({ id, order_index })) })
      },
      setTags: (linkId, tagIds) => send('PUT', `/links/${id(linkId)}/tags`, { tag_ids: tagIds }),
    },

    notes: {
      getAll: () => items<NoteWithTags>('/notes'),
      create: (data) => send<Note>('POST', '/notes', data),
      update: (noteId, updates) => send<Note>('PATCH', `/notes/${id(noteId)}`, updates),
      delete: (noteId) => send('DELETE', `/notes/${id(noteId)}`),
      setTags: (noteId, tagIds) => send('PUT', `/notes/${id(noteId)}/tags`, { tag_ids: tagIds }),
    },

    tasks: {
      getAll: () => items<TaskWithTags>('/tasks'),
      create: (data) => send<Task>('POST', '/tasks', data),
      update: (taskId, updates) => send<Task>('PATCH', `/tasks/${id(taskId)}`, updates),
      delete: (taskId) => send('DELETE', `/tasks/${id(taskId)}`),
      setTags: (taskId, tagIds) => send('PUT', `/tasks/${id(taskId)}/tags`, { tag_ids: tagIds }),
    },

    tags: {
      getAll: () => items<Tag>('/tags'),
      getById: (id) => get<Tag>(`/tags/${encodeURIComponent(id)}`, true),
      getUsageCount: async (tagId) => (await get<{ count: number }>(`/tags/${encodeURIComponent(tagId)}/usage`)).count,
      create: (data) => send<Tag>('POST', '/tags', { name: data.name, color: data.color }),
      update: (tagId, updates) => send<Tag>('PATCH', `/tags/${id(tagId)}`, updates),
      delete: (tagId) => send('DELETE', `/tags/${id(tagId)}`),
    },

    spaces: {
      // memexd already orders them; orderSpaces again keeps the order identical to the Supabase adapter's.
      getAll: async () => orderSpaces(await items<Profile>('/spaces')),
      getById: (id) => get<Profile>(`/spaces/${encodeURIComponent(id)}`, true),
      create: (data) => send<Profile>('POST', '/spaces', data),
      update: (spaceId, updates) => send<Profile>('PATCH', `/spaces/${id(spaceId)}`, updates),
      delete: (spaceId) => send('DELETE', `/spaces/${id(spaceId)}`),
    },

    jots: {
      getAll: () => items<SelfMessage>('/jots'),
      create: (data) => send<SelfMessage>('POST', '/jots', data),
      // Only the text and where it lives change, as in the Supabase adapter.
      update: (jotId, updates) =>
        send<SelfMessage>('PATCH', `/jots/${id(jotId)}`, {
          ...(updates.body === undefined ? {} : { body: updates.body }),
          ...(updates.profile_id === undefined ? {} : { profile_id: updates.profile_id }),
        }),
      delete: (jotId) => send('DELETE', `/jots/${id(jotId)}`),
    },

    spaceLinks: {
      listMembership: () => items<ProfileLinkMembership>('/space-links'),
      getBySpace: (spaceId) => items<ProfileLinkWithLink>(`/spaces/${encodeURIComponent(spaceId)}/links`),
      setSuperFavorite: (spaceId, linkId, isSuperFavorite, pinPosition) =>
        send('PATCH', `/spaces/${id(spaceId)}/links/${id(linkId)}/pin`, {
          is_super_favorite: isSuperFavorite,
          ...(pinPosition === undefined ? {} : { pin_position: pinPosition }),
        }),
      addLinks: async (spaceId, linkIds) => {
        if (linkIds.length === 0) return
        await send('POST', `/spaces/${id(spaceId)}/links`, { link_ids: linkIds })
      },
      removeLink: (spaceId, linkId) => send('DELETE', `/spaces/${id(spaceId)}/links/${id(linkId)}`),
    },

    spaceNotes: {
      listMembership: () => items<{ profile_id: string; note_id: string }>('/space-notes'),
      addNotes: async (spaceId, noteIds) => {
        if (noteIds.length === 0) return
        await send('POST', `/spaces/${id(spaceId)}/notes`, { note_ids: noteIds })
      },
      removeNote: (spaceId, noteId) => send('DELETE', `/spaces/${id(spaceId)}/notes/${id(noteId)}`),
    },

    spaceTasks: {
      listMembership: () => items<{ profile_id: string; task_id: string }>('/space-tasks'),
      addTasks: async (spaceId, taskIds) => {
        if (taskIds.length === 0) return
        await send('POST', `/spaces/${id(spaceId)}/tasks`, { task_ids: taskIds })
      },
      removeTask: (spaceId, taskId) => send('DELETE', `/spaces/${id(spaceId)}/tasks/${id(taskId)}`),
    },

    // memexd never sends token_hash; nothing reads it from a list (the hash is only ever written).
    apiTokens: {
      getAll: () => items<ApiToken>('/api-tokens'),
      // memexd stores the hash and never sends it back; the row carries the one the caller already holds.
      create: async ({ name, token_hash }) => ({
        ...(await send<Omit<ApiToken, 'token_hash'>>('POST', '/api-tokens', { name, token_hash })),
        token_hash,
      }),
      delete: (tokenId) => send('DELETE', `/api-tokens/${id(tokenId)}`),
    },

    agentTokens: {
      getAll: () => items<AgentToken>('/agent-tokens'),
      revoke: (tokenId) => send('POST', `/agent-tokens/${id(tokenId)}/revoke`),
      revokeAll: async () => (await send<{ count: number }>('POST', '/agent-tokens/revoke-all')).count,
    },

    proposals: {
      getPending: () => items<InboxProposal>('/inbox-proposals'),
      decide: async (proposalId, status) => {
        try {
          await send('POST', `/inbox-proposals/${id(proposalId)}/decide`, { status })
        } catch (error) {
          // The Supabase adapter's words, so callers show the same message.
          if (error instanceof HttpRepositoryError && error.code === 'already_decided') {
            throw new Error('This proposal was already decided')
          }
          throw error
        }
      },
    },

    views: {
      getAll: () => items<SavedView>('/saved-views'),
      create: (data) => send<SavedView>('POST', '/saved-views', data),
      update: (viewId, updates) => send<SavedView>('PATCH', `/saved-views/${id(viewId)}`, updates),
      delete: (viewId) => send('DELETE', `/saved-views/${id(viewId)}`),
    },

    decks: {
      getAll: () => items<Deck>('/decks'),
      // kind follows the rule on the server (deckKindFor, ported).
      create: (data) => send<Deck>('POST', '/decks', data),
      update: (deckId, updates) => send<Deck>('PATCH', `/decks/${id(deckId)}`, updates),
      delete: (deckId) => send('DELETE', `/decks/${id(deckId)}`),
    },

    deckLinks: {
      getAll: () => items<DeckLink>('/deck-links'),
      add: async (deckId, rows) => {
        if (rows.length === 0) return
        await send('POST', `/decks/${id(deckId)}/links`, {
          rows: rows.map((row) => ({ ...(row.id ? { id: row.id } : {}), link_id: row.link_id, position: row.position, hidden: row.hidden === true })),
        })
      },
      remove: (deckId, linkId) => send('DELETE', `/decks/${id(deckId)}/links/${id(linkId)}`),
      reorder: async (deckId, moves) => {
        if (moves.length === 0) return
        await send('PATCH', `/decks/${id(deckId)}/links`, {
          moves: moves.map((move) => ({ link_id: move.link_id, position: move.position, ...(move.hidden === undefined ? {} : { hidden: move.hidden }) })),
        })
      },
    },

    deckShares: {
      getAll: () => items<DeckShare>('/deck-shares'),
      revoke: (shareId) => send('POST', `/deck-shares/${id(shareId)}/revoke`),
    },

    projects: {
      getAll: () => items<ProjectWithCounts>('/projects'),
      getById: (id) => get<Project>(`/projects/${encodeURIComponent(id)}`, true),
      create: (data) => send<Project>('POST', '/projects', data),
      update: (projectId, updates) => send<Project>('PATCH', `/projects/${id(projectId)}`, updates),
      delete: (projectId) => send('DELETE', `/projects/${id(projectId)}`),
    },
  }
}
