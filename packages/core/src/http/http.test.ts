import { describe, expect, it, vi } from 'vitest'
import type { AuthRepository } from '../repository'
import { isTransientError } from '../errors'
import {
  createHttpRepository,
  HttpRepositoryError,
  HttpRepositoryNotImplementedError,
  type FetchLike,
} from './index'

type Route = (url: URL) => { status?: number; body: unknown }

const fakeAuth = {} as AuthRepository

/** A fetch that answers from `route` and records every call. */
const fakeFetch = (route: Route) => {
  const calls: { url: URL; headers: Record<string, string> }[] = []
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input)
    calls.push({ url, headers: init?.headers ?? {} })
    const { status = 200, body } = route(url)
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

  it('rejects every write until Phase 2, without calling the server', async () => {
    const { repo: r, calls } = repo(() => ({ body: {} }))
    const writes: [string, () => Promise<unknown>][] = [
      ['links.create', () => r.links.create({ url: 'https://example.test' } as never)],
      ['links.update', () => r.links.update('x', {})],
      ['notes.delete', () => r.notes.delete('x')],
      ['decks.create', () => r.decks.create({ name: 'x' } as never)],
      ['deckLinks.add', () => r.deckLinks.add('d', [])],
      ['agentTokens.revokeAll', () => r.agentTokens.revokeAll()],
      ['proposals.decide', () => r.proposals.decide('x', 'applied')],
    ]
    for (const [name, write] of writes) {
      const error = await write().catch((e: unknown) => e)
      expect(error).toBeInstanceOf(HttpRepositoryNotImplementedError)
      expect((error as Error).message).toContain(name)
      expect((error as Error).message).toContain('Phase 2')
    }
    expect(calls).toHaveLength(0)
  })

  it('passes auth through untouched', () => {
    expect(repo(() => ({ body: {} })).repo.auth).toBe(fakeAuth)
  })
})
