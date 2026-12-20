import { describe, expect, it } from 'vitest'
import type { MemexSupabaseClient } from './client'
import { createLinksRepository } from './links'
import { LINK_COLUMNS, OPTIONAL_LINK_COLUMNS, isMissingTable, linkSelect, missingLinkColumns } from './linkColumns'

/*
 * A fake PostgREST for the links adapter: the row cap, exact counts, .range,
 * .in, .gte, .eq, .maybeSingle and ordering by the columns asked for. It
 * records every request (table, select, filters, range) and can refuse a
 * select that names a column this "database" doesn't have, or a table it
 * doesn't have, the way Postgres and PostgREST do.
 */
interface FakeOptions {
  cap?: number
  /** Columns of links that don't exist (an older database). */
  missingColumns?: string[]
  /** Tables that don't exist. */
  missingTables?: string[]
  /** Called as each request starts and ends, for concurrency checks. */
  onFlight?: (delta: 1 | -1) => void
}

type Row = Record<string, unknown>
interface Request {
  table: string
  select: string
  from?: number
  to?: number
  count: boolean
  filters: string[]
  ids?: string[]
}

const fakeClient = (tables: Record<string, Row[]>, options: FakeOptions = {}) => {
  const cap = options.cap ?? 1000
  const requests: Request[] = []
  const client = {
    from(table: string) {
      const state: {
        select: string
        count: boolean
        from?: number
        to?: number
        single: boolean
        filters: ((row: Row) => boolean)[]
        described: string[]
        orders: { column: string; ascending: boolean }[]
        ids?: string[]
      } = { select: '*', count: false, single: false, filters: [], described: [], orders: [] }
      const run = async () => {
        requests.push({ table, select: state.select, from: state.from, to: state.to, count: state.count, filters: state.described, ids: state.ids })
        options.onFlight?.(1)
        await new Promise((resolve) => setTimeout(resolve, 1))
        options.onFlight?.(-1)
        if (options.missingTables?.includes(table)) {
          return { data: null, error: { code: '42P01', message: `relation "public.${table}" does not exist` }, count: null, status: 404 }
        }
        const missing = (options.missingColumns ?? []).find((column) => new RegExp(`(^|[ ,])${column}(,|$)`).test(state.select))
        if (missing) {
          return { data: null, error: { code: '42703', message: `column ${table}.${missing} does not exist` }, count: null, status: 400 }
        }
        const rows = (tables[table] ?? []).filter((row) => state.filters.every((test) => test(row)))
        const sorted = [...rows].sort((a, b) => {
          for (const { column, ascending } of state.orders) {
            const x = String(a[column] ?? '')
            const y = String(b[column] ?? '')
            if (x !== y) return (x < y ? -1 : 1) * (ascending ? 1 : -1)
          }
          return 0
        })
        const count = state.count ? sorted.length : null
        if (state.single) return { data: sorted[0] ?? null, error: null, status: 200 }
        const start = state.from ?? 0
        const end = Math.min(state.to ?? Infinity, start + cap - 1)
        return { data: sorted.slice(start, end + 1), error: null, count, status: 200 }
      }
      const builder = {
        select(columns: string, opts?: { count?: string }) {
          state.select = columns.replace(/\s+/g, ' ').trim()
          state.count = opts?.count === 'exact'
          return builder
        },
        order(column: string, opts?: { ascending?: boolean }) {
          state.orders.push({ column, ascending: opts?.ascending ?? true })
          return builder
        },
        eq(column: string, value: unknown) {
          state.filters.push((row) => row[column] === value)
          state.described.push(`${column}=eq.${String(value)}`)
          return builder
        },
        gte(column: string, value: string) {
          state.filters.push((row) => String(row[column]) >= value)
          state.described.push(`${column}=gte.${value}`)
          return builder
        },
        in(column: string, values: string[]) {
          const wanted = new Set(values)
          state.ids = values
          state.filters.push((row) => wanted.has(row[column] as string))
          state.described.push(`${column}=in.(${values.length})`)
          return builder
        },
        range(from: number, to: number) {
          state.from = from
          state.to = to
          return builder
        },
        maybeSingle() {
          state.single = true
          return builder
        },
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => run().then(resolve, reject),
      }
      return builder
    },
  } as unknown as MemexSupabaseClient
  return { client, requests }
}

const pad = (n: number) => String(n).padStart(6, '0')
/** Links newest first by index: link 0 is the newest. */
const makeLinks = (n: number, changed: (i: number) => string = () => '2026-12-01T00:00:00.000Z') =>
  Array.from({ length: n }, (_, i) => ({
    id: `id-${pad(i)}`,
    url: `https://example.test/${i}`,
    title: `[test] ${i}`,
    created_at: new Date(Date.UTC(2026, 0, 1) + (n - i) * 1000).toISOString(),
    updated_at: changed(i),
    // The server's own time (migration 20261219120000), here the same as updated_at
    changed_at: changed(i),
  }))

describe('the link columns', () => {
  it('names every column instead of *, and leaves out the unused project join', () => {
    const select = linkSelect()
    expect(select).not.toMatch(/(^|, )\*(,|$)/)
    expect(select).not.toContain('project:projects')
    for (const column of LINK_COLUMNS) expect(select.split(', ')).toContain(column)
    expect(select).toContain('tag:tags(*)')
    expect(select).toContain('link_tags:link_tags(*, tag:tags(*))')
  })

  it('drops columns a database lacks, and link_tags when asked', () => {
    const select = linkSelect(new Set(['to_read_at', 'read_at', 'tag_id']), false)
    expect(select.split(', ')).not.toContain('to_read_at')
    expect(select.split(', ')).not.toContain('read_at')
    expect(select).not.toContain('tag:tags')
    expect(select).not.toContain('link_tags')
  })

  it('reads which optional columns an error says are missing, from Postgres or PostgREST', () => {
    expect(missingLinkColumns({ message: 'column links.to_read_at does not exist' })).toEqual(['to_read_at'])
    expect(missingLinkColumns({ message: "Could not find the 'read_at' column of 'links' in the schema cache" })).toEqual(['read_at'])
    // a required column, or any other error: nothing to drop
    expect(missingLinkColumns({ message: 'column links.url does not exist' })).toEqual([])
    expect(missingLinkColumns({ message: 'permission denied for table links' })).toEqual([])
    // excerpt is not mistaken for a column that merely contains it
    expect(missingLinkColumns({ message: 'column links.content_meta does not exist' })).toEqual(['content_meta'])
    expect(OPTIONAL_LINK_COLUMNS.every((column) => (LINK_COLUMNS as readonly string[]).includes(column))).toBe(true)
  })

  it('knows a missing table only when the error names it', () => {
    expect(isMissingTable({ code: '42P01', message: 'relation "public.link_deletions" does not exist' }, 'link_deletions')).toBe(true)
    expect(isMissingTable({ code: 'PGRST205', message: "Could not find the table 'public.link_deletions' in the schema cache" }, 'link_deletions')).toBe(true)
    expect(isMissingTable({ code: '42P01', message: 'relation "public.links" does not exist' }, 'link_deletions')).toBe(false)
    expect(isMissingTable({ message: 'link_deletions: permission denied' }, 'link_deletions')).toBe(false)
  })
})

describe('getAll', () => {
  it('reads 23,694 links in parallel pages, five at a time, in newest-first order', async () => {
    let inFlight = 0
    let most = 0
    const links = makeLinks(23_694)
    const { client, requests } = fakeClient({ links }, { onFlight: (d) => { inFlight += d; most = Math.max(most, inFlight) } })
    const progress: { loaded: number; total: number | null }[] = []
    const rows = await createLinksRepository(client).getAll({ onProgress: (p) => progress.push(p) })
    expect(rows).toHaveLength(23_694)
    expect(rows.map((row) => row.id)).toEqual(links.map((row) => row.id))
    expect(requests).toHaveLength(24)
    expect(requests[0].count).toBe(true)
    expect(requests.slice(1).every((r) => !r.count)).toBe(true)
    expect(most).toBeLessThanOrEqual(5)
    expect(most).toBeGreaterThan(1)
    expect(requests.every((r) => !r.select.includes('project:projects'))).toBe(true)
    expect(progress[0]).toEqual({ loaded: 1000, total: 23_694 })
    expect(progress.at(-1)).toEqual({ loaded: 23_694, total: 23_694 })
    for (let i = 1; i < progress.length; i += 1) expect(progress[i].loaded).toBeGreaterThan(progress[i - 1].loaded)
  })

  it('drops an optional column the database lacks and reads again, once for the session', async () => {
    const { client, requests } = fakeClient({ links: makeLinks(30) }, { missingColumns: ['to_read_at', 'read_at'] })
    const repository = createLinksRepository(client)
    expect(await repository.getAll()).toHaveLength(30)
    const tries = requests.length
    expect(tries).toBeGreaterThanOrEqual(2)
    expect(requests.at(-1)?.select.split(', ')).not.toContain('to_read_at')
    await repository.getAll()
    expect(requests.length).toBe(tries + 1)
  })

  it('passes a real error on', async () => {
    const client = {
      from: () => {
        const builder = {
          select: () => builder,
          order: () => builder,
          range: () => builder,
          then: (resolve: (v: unknown) => unknown) => resolve({ data: null, error: { message: 'permission denied for table links' }, count: null }),
        }
        return builder
      },
    } as unknown as MemexSupabaseClient
    await expect(createLinksRepository(client).getAll()).rejects.toMatchObject({ message: 'permission denied for table links' })
  })
})

describe('getByIds', () => {
  it('asks only for the ids given, a hundred to a request, each once', async () => {
    const links = makeLinks(500)
    const { client, requests } = fakeClient({ links })
    const ids = [...links.slice(0, 250).map((l) => l.id), links[3].id, 'id-missing', '']
    const rows = await createLinksRepository(client).getByIds(ids)
    expect(rows.map((row) => row.id).sort()).toEqual(links.slice(0, 250).map((l) => l.id).sort())
    expect(requests.map((r) => r.ids?.length)).toEqual([100, 100, 51])
    expect(requests.every((r) => r.filters.every((f) => f.startsWith('id=in.')))).toBe(true)
  })

  it('makes no request for no ids', async () => {
    const { client, requests } = fakeClient({ links: makeLinks(3) })
    expect(await createLinksRepository(client).getByIds([])).toEqual([])
    expect(requests).toHaveLength(0)
  })
})

describe('getDelta', () => {
  const since = '2026-12-10T00:00:00.000Z'

  it('returns links changed and deleted since, with the newest time seen as the watermark', async () => {
    const links = makeLinks(40, (i) => (i < 3 ? `2026-12-1${i + 1}T08:00:00.000Z` : '2026-12-01T00:00:00.000Z'))
    const { client, requests } = fakeClient({
      links,
      link_deletions: [
        { id: 'd1', link_id: 'gone-1', deleted_at: '2026-12-14T09:30:00.000Z' },
        { id: 'd2', link_id: 'gone-0', deleted_at: '2026-11-30T00:00:00.000Z' },
        { id: 'd3', link_id: 'gone-1', deleted_at: '2026-12-12T00:00:00.000Z' },
      ],
    })
    const delta = await createLinksRepository(client).getDelta(since)
    expect(delta).toEqual({
      supported: true,
      upserts: expect.any(Array),
      deletedIds: ['gone-1'],
      watermark: '2026-12-14T09:30:00.000Z',
    })
    if (!delta.supported) throw new Error('unreachable')
    expect(delta.upserts.map((row) => row.id)).toEqual(['id-000002', 'id-000001', 'id-000000'])
    // changed_at is asked for (the watermark comes from it) but isn't left on the link
    expect(delta.upserts.every((row) => !('changed_at' in row))).toBe(true)
    const linksRead = requests.find((r) => r.table === 'links')
    expect(linksRead?.filters).toEqual([`changed_at=gte.${since}`])
    expect(linksRead?.select.endsWith(', changed_at')).toBe(true)
    expect(requests.find((r) => r.table === 'link_deletions')?.select).toBe('link_id, deleted_at')
  })

  it('finds a link saved with a date long past (a resync’s savedAt), by when the server saw it', async () => {
    const links = makeLinks(3)
    // The extension's resync: updated_at is when it was bookmarked, years back; changed_at is now
    links[1] = { ...links[1], updated_at: '2019-03-01T00:00:00.000Z', changed_at: '2026-12-15T10:00:00.000Z' }
    const { client } = fakeClient({ links, link_deletions: [] })
    const delta = await createLinksRepository(client).getDelta(since)
    if (!delta.supported) throw new Error('expected a delta')
    expect(delta.upserts.map((row) => row.id)).toEqual(['id-000001'])
    expect(delta.upserts[0].updated_at).toBe('2019-03-01T00:00:00.000Z')
    expect(delta.watermark).toBe('2026-12-15T10:00:00.000Z')
  })

  it('reads everything instead when tombstones exist but changed_at doesn’t', async () => {
    const { client } = fakeClient({ links: makeLinks(5), link_deletions: [] }, { missingColumns: ['changed_at'] })
    expect(await createLinksRepository(client).getDelta(since)).toEqual({ supported: false, reason: 'no-tombstones' })
  })

  it('says it can’t when link_deletions doesn’t exist yet, and stops asking', async () => {
    // A database before the migration: neither the table nor the column
    const { client, requests } = fakeClient({ links: makeLinks(5) }, { missingTables: ['link_deletions'], missingColumns: ['changed_at'] })
    const repository = createLinksRepository(client)
    expect(await repository.getDelta(since)).toEqual({ supported: false, reason: 'no-tombstones' })
    const asked = requests.length
    expect(await repository.getDelta(since)).toEqual({ supported: false, reason: 'no-tombstones' })
    expect(requests.length).toBe(asked)
  })

  it('has no watermark when nothing changed', async () => {
    const { client } = fakeClient({ links: makeLinks(5), link_deletions: [] })
    expect(await createLinksRepository(client).getDelta(since)).toEqual({ supported: true, upserts: [], deletedIds: [], watermark: null })
  })
})

describe('getById', () => {
  it('reads one link with the same columns, or null', async () => {
    const links = makeLinks(5)
    const { client, requests } = fakeClient({ links })
    const repository = createLinksRepository(client)
    expect((await repository.getById(links[2].id))?.id).toBe(links[2].id)
    expect(await repository.getById('id-nope')).toBeNull()
    expect(requests[0].select).toBe(linkSelect())
  })
})
