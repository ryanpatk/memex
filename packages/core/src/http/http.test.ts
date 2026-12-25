import { describe, expect, it, vi } from 'vitest'
import type { AuthRepository } from '../repository'
import { isTransientError, isUniqueViolation } from '../errors'
import {
  createHttpRepository,
  HttpRepositoryError,
  type FetchLike,
} from './index'

type Route = (url: URL, method: string) => { status?: number; body?: unknown }

const fakeAuth = {} as AuthRepository

/** A fetch that answers from `route` and records every call. */
const fakeFetch = (route: Route) => {
  const calls: { url: URL; method: string; headers: Record<string, string>; body: unknown }[] = []
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method, headers: init?.headers ?? {}, body: init?.body === undefined ? undefined : JSON.parse(init.body) })
    const { status = 200, body } = route(url, method)
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name: string) => (name === 'X-Request-ID' ? 'req-1' : null) },
      json: async () => body,
      text: async () => JSON.stringify(body),
    }
  }
  return { fetch, calls }
}

const repo = (route: Route, token: string | null = 'access-token') => {
  const f = fakeFetch(route)
  return {
    ...f,
    repo: createHttpRepository({ baseUrl: 'https://api.example.test/', getAccessToken: () => token, auth: fakeAuth, fetch: f.fetch, linkPageSize: 2 }),
  }
}

const link = (id: string, extra: Record<string, unknown> = {}) => ({ id, url: `https://example.test/${id}`, changed_at: '2026-01-01T00:00:00+00:00', link_tags: [], tag: null, ...extra })

describe('createHttpRepository', () => {
  it('sends the bearer token and reads /v1', async () => {
    const { repo: r, calls } = repo(() => ({ body: { links: 3, notes: 1, tasks: 2, openTasks: 1, jots: 0 } }))
    await expect(r.counts.get()).resolves.toEqual({ links: 3, notes: 1, tasks: 2, openTasks: 1, jots: 0 })
    expect(calls[0].url.href).toBe('https://api.example.test/v1/counts')
    expect(calls[0].headers.Authorization).toBe('Bearer access-token')
  })

  it('refuses to call without a token', async () => {
    const { repo: r, calls } = repo(() => ({ body: {} }), null)
    await expect(r.notes.getAll()).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(0)
  })

  it('follows link cursors, reports progress, drops changed_at and duplicates', async () => {
    const pages: Record<string, unknown> = {
      '': { items: [link('a'), link('b')], next_cursor: 'c1', total: 3 },
      c1: { items: [link('b'), link('c')], next_cursor: null },
    }
    const { repo: r, calls } = repo((url) => ({ body: pages[url.searchParams.get('cursor') ?? ''] }))
    const progress = vi.fn()
    const rows = await r.links.getAll({ onProgress: progress })
    expect(rows.map((l) => l.id)).toEqual(['a', 'b', 'c'])
    expect(rows.every((l) => !('changed_at' in l))).toBe(true)
    expect(progress.mock.calls).toEqual([[{ loaded: 2, total: 3 }], [{ loaded: 4, total: 3 }]])
    expect(calls[0].url.searchParams.get('order')).toBe('created')
    expect(calls[0].url.searchParams.get('include_total')).toBe('1')
    expect(calls[1].url.searchParams.get('include_total')).toBeNull()
  })

  it('builds a delta with the newest server time as the watermark', async () => {
    const { repo: r, calls } = repo((url) => {
      if (url.pathname === '/v1/link-deletions') {
        return { body: { items: [{ link_id: 'gone', deleted_at: '2026-02-01T00:00:00.5+00:00' }, { link_id: 'gone', deleted_at: '2026-01-01T00:00:00+00:00' }], next_cursor: null } }
      }
      return { body: { items: [link('x', { changed_at: '2026-02-01T00:00:00.25+00:00' })], next_cursor: null } }
    })
    const delta = await r.links.getDelta('2026-01-01T00:00:00.000Z')
    expect(delta).toEqual({
      supported: true,
      upserts: [{ id: 'x', url: 'https://example.test/x', link_tags: [], tag: null }],
      deletedIds: ['gone'],
      watermark: '2026-02-01T00:00:00.5+00:00',
    })
    const linksCall = calls.find((c) => c.url.pathname === '/v1/links')!
    expect(linksCall.url.searchParams.get('order')).toBe('changed')
    expect(linksCall.url.searchParams.get('changed_since')).toBe('2026-01-01T00:00:00.000Z')
  })

  it('maps a 404 to null for single reads', async () => {
    const { repo: r } = repo(() => ({ status: 404, body: { error: { code: 'not_found', message: 'no such link' } } }))
    await expect(r.links.getById('nope')).resolves.toBeNull()
    await expect(r.tags.getById('nope')).resolves.toBeNull()
    await expect(r.spaces.getById('nope')).resolves.toBeNull()
    await expect(r.projects.getById('nope')).resolves.toBeNull()
  })

  it('throws errors that keep status, code and request id', async () => {
    const { repo: r } = repo(() => ({ status: 503, body: { error: { code: 'internal', message: 'something went wrong' } } }))
    const error = await r.decks.getAll().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(HttpRepositoryError)
    expect(error).toMatchObject({ status: 503, code: 'internal', requestId: 'req-1' })
    expect(isTransientError(error)).toBe(true)
  })

  it('batches getByIds and returns nothing for no ids', async () => {
    const { repo: r, calls } = repo((url) => ({
      body: { items: (url.searchParams.get('ids') ?? '').split(',').filter(Boolean).slice(0, 2).map((id) => link(id)), next_cursor: null },
    }))
    await expect(r.links.getByIds([])).resolves.toEqual([])
    expect(calls).toHaveLength(0)
    const ids = Array.from({ length: 150 }, (_, i) => `id${i}`)
    await r.links.getByIds([...ids, 'id0'])
    expect(calls).toHaveLength(2)
    expect(calls[0].url.searchParams.get('ids')!.split(',')).toHaveLength(100)
    expect(calls[1].url.searchParams.get('ids')!.split(',')).toHaveLength(50)
  })

  it('reads legacy views in manual order, and every link for no projects', async () => {
    const { repo: r, calls } = repo(() => ({ body: { items: [], next_cursor: null } }))
    await r.links.getByProjects(['p1', 'p2'])
    expect(calls[0].url.searchParams.get('order')).toBe('manual')
    expect(calls[0].url.search).toContain('project_id=p1&project_id=p2')
    await r.links.getByProjects([])
    expect(calls[1].url.searchParams.get('order')).toBe('created')
    await r.links.getByTag('t1')
    expect(calls[2].url.searchParams.get('tag_id')).toBe('t1')
  })

  it('keeps spaces in their order', async () => {
    const { repo: r } = repo(() => ({
      body: {
        items: [
          { id: 'b', created_at: '2026-01-02T00:00:00+00:00', position: null },
          { id: 'a', created_at: '2026-01-01T00:00:00+00:00', position: 1 },
        ],
      },
    }))
    expect((await r.spaces.getAll()).map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('sends each write to its route with a JSON body', async () => {
    const { repo: r, calls } = repo((url, method) => {
      if (url.pathname === '/v1/agent-tokens/revoke-all') return { body: { count: 2 } }
      if (method === 'DELETE' || url.pathname.endsWith('/tags') || url.pathname.endsWith('/revoke')) return { status: 204 }
      if (url.pathname === '/v1/api-tokens') return { status: 201, body: { id: 't1', name: 'n', user_id: 'u', created_at: 'c', last_used_at: null } }
      return { status: method === 'POST' ? 201 : 200, body: { id: 'row' } }
    })
    await expect(r.links.create({ id: 'l1', url: 'https://example.test', title: 'T' })).resolves.toEqual({ id: 'row' })
    await expect(r.links.update('l/1', { title: 'U', description: undefined, to_read_at: null })).resolves.toEqual({ id: 'row' })
    await r.links.delete('l1')
    await r.links.setTags('l1', ['t1', 't2'])
    await r.links.reorder([{ id: 'a', order_index: 1 }])
    await r.links.createMany([{ id: 'b', url: 'https://example.test/b' }])
    await r.jots.update('j1', { body: 'x', extra: 1 } as never)
    await r.spaceLinks.setSuperFavorite('s1', 'l1', true)
    await r.spaceLinks.setSuperFavorite('s1', 'l1', false, null)
    await r.deckLinks.add('d1', [{ link_id: 'l1', position: 1 }])
    await r.deckLinks.reorder('d1', [{ link_id: 'l1', position: 2 }])
    await expect(r.agentTokens.revokeAll()).resolves.toBe(2)
    await expect(r.apiTokens.create({ name: 'n', token_hash: 'h' })).resolves.toMatchObject({ id: 't1', token_hash: 'h' })
    await r.deckShares.revoke('sh1')
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      'POST /v1/links',
      'PATCH /v1/links/l%2F1',
      'DELETE /v1/links/l1',
      'PUT /v1/links/l1/tags',
      'POST /v1/links/reorder',
      'POST /v1/links/batch',
      'PATCH /v1/jots/j1',
      'PATCH /v1/spaces/s1/links/l1/pin',
      'PATCH /v1/spaces/s1/links/l1/pin',
      'POST /v1/decks/d1/links',
      'PATCH /v1/decks/d1/links',
      'POST /v1/agent-tokens/revoke-all',
      'POST /v1/api-tokens',
      'POST /v1/deck-shares/sh1/revoke',
    ])
    expect(calls.map((c) => c.body)).toEqual([
      { id: 'l1', url: 'https://example.test', title: 'T' },
      { title: 'U', to_read_at: null },
      undefined,
      { tag_ids: ['t1', 't2'] },
      { links: [{ id: 'a', order_index: 1 }] },
      { rows: [{ id: 'b', url: 'https://example.test/b' }] },
      { body: 'x' },
      { is_super_favorite: true },
      { is_super_favorite: false, pin_position: null },
      { rows: [{ link_id: 'l1', position: 1, hidden: false }] },
      { moves: [{ link_id: 'l1', position: 2 }] },
      undefined,
      { name: 'n', token_hash: 'h' },
      undefined,
    ])
    expect(calls[0].headers['Content-Type']).toBe('application/json')
    expect(calls[2].headers['Content-Type']).toBeUndefined()
    expect(calls.every((c) => c.headers.Authorization === 'Bearer access-token')).toBe(true)
  })

  it('skips empty batches without calling the server', async () => {
    const { repo: r, calls } = repo(() => ({ status: 204 }))
    await r.links.createMany([])
    await r.links.reorder([])
    await r.spaceLinks.addLinks('s', [])
    await r.spaceNotes.addNotes('s', [])
    await r.spaceTasks.addTasks('s', [])
    await r.deckLinks.add('d', [])
    await r.deckLinks.reorder('d', [])
    expect(calls).toHaveLength(0)
  })

  it('maps refused writes to HttpRepositoryError with the Postgres code', async () => {
    const answer = (status: number, code: string, message: string) => () => ({ status, body: { error: { code, message }, request_id: 'r1' } })
    const dup = await repo(answer(409, '23505', 'duplicate key value violates unique constraint "links_pkey"')).repo.links.create({ url: 'u' }).catch((e: unknown) => e)
    expect(dup).toBeInstanceOf(HttpRepositoryError)
    expect(dup).toMatchObject({ status: 409, code: '23505', requestId: 'req-1' })
    expect(isUniqueViolation(dup)).toBe(true)
    expect(isTransientError(dup)).toBe(false)

    const owner = await repo(answer(403, '42501', 'not the owner')).repo.deckLinks.add('d', [{ link_id: 'l', position: 1 }]).catch((e: unknown) => e)
    expect(owner).toMatchObject({ status: 403, code: '42501' })

    const missing = await repo(answer(404, 'not_found', 'not found')).repo.notes.update('n', { body: 'x' }).catch((e: unknown) => e)
    expect(missing).toMatchObject({ status: 404, code: 'not_found' })

    const decided = await repo(answer(409, 'already_decided', 'This proposal was already decided')).repo.proposals.decide('p', 'applied').catch((e: unknown) => e)
    expect((decided as Error).message).toBe('This proposal was already decided')

    const down = await repo(answer(503, 'unavailable', 'down')).repo.tasks.delete('t').catch((e: unknown) => e)
    expect(isTransientError(down)).toBe(true)
  })

  it('passes auth through untouched', () => {
    expect(repo(() => ({ body: {} })).repo.auth).toBe(fakeAuth)
  })
})
