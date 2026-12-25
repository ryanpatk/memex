/*
 * Parity: createHttpRepository (memexd) against createSupabaseRepository
 * (PostgREST, as in production), both reading ONE synthetic database.
 * Skipped unless backend/scripts/parity.sh started the two servers and set
 * the MEMEX_PARITY_* variables; run that script, not this file.
 *
 * Equal means deep-equal after only these normalisations, each one a place
 * where the Supabase adapter's answer is itself unordered or legacy:
 *   - embedded tag lists (link_tags, note_tags, task_tags) are compared as
 *     sets: PostgREST embeds them in no defined order;
 *   - api tokens: memexd never sends token_hash (on purpose);
 *   - getById of a missing space, tag or project: Supabase's `.single()`
 *     throws PGRST116 (against the interface's `| null`); memexd gives null;
 *   - legacy link reads (getByTag, getByProject(s), getBySpace) select `*`
 *     plus a `project` join on Supabase and LINK_COLUMNS on memexd: compared
 *     on LINK_COLUMNS, tags and order, with ties Supabase leaves to chance
 *     (equal order_index) broken by id as memexd does.
 *
 * Write flows (the second describe): the same steps through each adapter,
 * with each adapter's own new ids, on the same database. A row each returns
 * (and what a read gives back afterwards) must be equal apart from its id
 * and the server's clock; "on top of the order" is checked as the second
 * create landing one place above the first. Errors must agree in kind: a
 * unique violation is isUniqueViolation for both, a refusal rejects on both.
 */
import { createClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Repository } from '../repository'
import { createSupabaseRepository, type MemexSupabaseClient } from '../supabase'
import { LINK_COLUMNS } from '../supabase/linkColumns'
import type { AuthRepository } from '../repository'
import { isUniqueViolation } from '../errors'
import { createHttpRepository } from './index'

const env = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}) as Record<
  string,
  string | undefined
>
const enabled = Boolean(env.MEMEX_PARITY_POSTGREST_URL && env.MEMEX_PARITY_API_URL)

type Fetch = (input: unknown, init?: unknown) => Promise<unknown>
const realFetch = (globalThis as unknown as { fetch: Fetch }).fetch

const FAKE_SUPABASE = 'http://parity.invalid'

const supabaseRepo = (jwt: string, userId: string): Repository => {
  // supabase-js asks for <url>/rest/v1/…; PostgREST serves it at its root.
  const rewrite: Fetch = (input, init) =>
    realFetch(String(input).replace(`${FAKE_SUPABASE}/rest/v1`, env.MEMEX_PARITY_POSTGREST_URL as string), init)
  // The user's access token as the "key": supabase-js sends it as the bearer token.
  const client = createClient(FAKE_SUPABASE, jwt, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: rewrite as never },
  }) as unknown as MemexSupabaseClient
  // No GoTrue here: the user writes stamp user_id from is the JWT's subject.
  const user = { id: userId, aud: 'authenticated', role: 'authenticated' }
  const auth = client.auth as unknown as Record<string, unknown>
  auth.getSession = async () => ({ data: { session: { user, access_token: jwt } }, error: null })
  auth.getUser = async () => ({ data: { user }, error: null })
  return createSupabaseRepository(client)
}

const httpRepo = (token: string): Repository =>
  createHttpRepository({
    baseUrl: env.MEMEX_PARITY_API_URL as string,
    getAccessToken: () => token,
    auth: {} as AuthRepository,
    linkPageSize: 7, // small pages: every full read crosses several cursors
  })

type Row = Record<string, unknown>

const byKey = (key: (r: Row) => string) => (a: Row, b: Row) => key(a).localeCompare(key(b))
const tagIdOf = (r: Row) => String((r.tag as Row | null)?.id ?? r.tag_id ?? '')

/** Embedded tag lists as sets (PostgREST gives them in no defined order). */
const normalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normalize)
  if (value && typeof value === 'object') {
    const out: Row = {}
    for (const [k, v] of Object.entries(value as Row)) {
      out[k] = ['link_tags', 'note_tags', 'task_tags'].includes(k) && Array.isArray(v) ? [...(v as Row[])].map((x) => normalize(x) as Row).sort(byKey((r) => tagIdOf(r as Row))) : normalize(v)
    }
    return out
  }
  return value
}

/** A legacy link read on LINK_COLUMNS, its tags (as ids) and nothing else. */
const linkCore = (link: Row | null | undefined) => {
  if (!link) return link
  const out: Row = {}
  for (const c of LINK_COLUMNS) out[c] = link[c]
  out.tag = link.tag ?? null
  out.tags = ((link.link_tags as Row[] | undefined) ?? []).map(tagIdOf).sort()
  return out
}

/** Supabase's order_index order with its chance ties broken by id, as memexd does. */
const manualOrder = (rows: Row[]) =>
  [...rows].sort((a, b) => {
    const oa = a.order_index as number | null
    const ob = b.order_index as number | null
    if (oa !== ob) {
      if (oa === null) return 1
      if (ob === null) return -1
      return oa - ob
    }
    return String(a.id).localeCompare(String(b.id))
  })

const USERS = [
  { name: 'A', id: 'a0000000-0000-4000-8000-00000000000a', jwt: env.MEMEX_PARITY_JWT_A, token: env.MEMEX_PARITY_TOKEN_A },
  { name: 'B', id: 'b0000000-0000-4000-8000-00000000000b', jwt: env.MEMEX_PARITY_JWT_B, token: env.MEMEX_PARITY_TOKEN_B },
]

describe.skipIf(!enabled)('parity: createHttpRepository vs createSupabaseRepository', () => {
  for (const user of USERS) {
    describe(`user ${user.name}`, () => {
      let supa: Repository
      let http: Repository
      beforeAll(() => {
        supa = supabaseRepo(user.jwt as string, user.id)
        http = httpRepo(user.token as string)
      })

      /** Both answers, after `prep`, must be deep-equal; returns Supabase's. */
      const same = async <T>(read: (r: Repository) => Promise<T>, prep: (v: T) => unknown = (v) => v) => {
        const [a, b] = await Promise.all([read(supa), read(http)])
        expect(normalize(prep(b))).toEqual(normalize(prep(a)))
        return a
      }

      it('counts', async () => {
        const counts = await same((r) => r.counts.get())
        expect(counts.links).toBeGreaterThan(0)
      })

      it('links.getAll: rows, fields, order, progress', async () => {
        const progress: { loaded: number; total: number | null }[] = []
        const httpProgress: { loaded: number; total: number | null }[] = []
        const [a, b] = await Promise.all([
          supa.links.getAll({ onProgress: (p) => progress.push(p) }),
          http.links.getAll({ onProgress: (p) => httpProgress.push(p) }),
        ])
        expect(normalize(b)).toEqual(normalize(a))
        expect(a.length).toBe((await supa.counts.get()).links)
        expect(httpProgress.at(-1)).toEqual({ loaded: a.length, total: a.length })
        expect(progress.at(-1)?.loaded).toBe(a.length)
      })

      it('links.getById, getByIds', async () => {
        const ids = [
          'a1000000-0000-4000-8000-000000000001',
          'a1000000-0000-4000-8000-000000000007', // NULL created_at
          'a1000000-0000-4000-8000-000000000008', // tags, content_meta
          'a1000000-0000-4000-8000-000000000025', // deleted
          'b1000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000000', // nobody's
        ]
        for (const id of ids) await same((r) => r.links.getById(id))
        await same((r) => r.links.getByIds([...ids, ids[0], '']), (rows) => [...rows].sort((x, y) => x.id.localeCompare(y.id)))
      })

      it('links.getDelta', async () => {
        const full = await same((r) => r.links.getDelta('2000-01-01T00:00:00.000Z'))
        expect(full.supported).toBe(true)
        if (!full.supported) return
        // From the newest change: only the rows changed then.
        await same((r) => r.links.getDelta(full.watermark as string))
        await same((r) => r.links.getDelta('2999-01-01T00:00:00.000Z'))
      })

      it('legacy link reads: getByTag, getByProject(s)', async () => {
        const tags = await same((r) => r.tags.getAll())
        const projects = await same((r) => r.projects.getAll())
        const legacy = (rows: unknown[]) => manualOrder(rows as Row[]).map(linkCore)
        for (const tag of tags) await same((r) => r.links.getByTag(tag.id), legacy)
        for (const project of projects) await same((r) => r.links.getByProject(project.id), legacy)
        await same((r) => r.links.getByProjects(projects.map((p) => p.id)), legacy)
        await same((r) => r.links.getByProjects([]))
      })

      it('notes, tasks, jots, tags, spaces, saved views', async () => {
        await same((r) => r.notes.getAll())
        await same((r) => r.tasks.getAll())
        await same((r) => r.jots.getAll())
        const tags = await same((r) => r.tags.getAll())
        for (const tag of tags) {
          await same((r) => r.tags.getById(tag.id))
          await same((r) => r.tags.getUsageCount(tag.id))
        }
        const spaces = await same((r) => r.spaces.getAll())
        for (const space of spaces) await same((r) => r.spaces.getById(space.id))
        // A missing row: the Supabase adapter's `.single()` throws PGRST116
        // despite its `| null` type (nothing calls these); memexd keeps the
        // declared contract and gives null.
        const nobody = 'c0000000-0000-4000-8000-000000000000'
        for (const read of [(r: Repository) => r.spaces.getById(nobody), (r: Repository) => r.tags.getById(nobody), (r: Repository) => r.projects.getById(nobody)]) {
          await expect(read(supa)).rejects.toMatchObject({ code: 'PGRST116' })
          await expect(read(http)).resolves.toBeNull()
        }
        await same((r) => r.views.getAll())
      })

      it('space memberships and a space’s links', async () => {
        await same((r) => r.spaceLinks.listMembership())
        await same((r) => r.spaceNotes.listMembership())
        await same((r) => r.spaceTasks.listMembership())
        for (const space of await supa.spaces.getAll()) {
          await same(
            (r) => r.spaceLinks.getBySpace(space.id),
            (rows) => manualOrder(rows as unknown as Row[]).map((row) => ({ ...row, link: linkCore(row.link as Row) })),
          )
        }
      })

      it('decks, deck links, deck shares', async () => {
        await same((r) => r.decks.getAll())
        await same((r) => r.deckLinks.getAll())
        await same((r) => r.deckShares.getAll())
      })

      it('tokens and the Inbox (never a hash from memexd)', async () => {
        const [supaTokens, httpTokens] = await Promise.all([supa.apiTokens.getAll(), http.apiTokens.getAll()])
        expect(httpTokens.every((t) => !('token_hash' in t))).toBe(true)
        expect(httpTokens).toEqual(
          supaTokens.map((t) => {
            const rest: Row = { ...t }
            delete rest.token_hash
            return rest
          }),
        )
        await same((r) => r.agentTokens.getAll())
        await same((r) => r.proposals.getPending())
      })

      it('legacy projects', async () => {
        const projects = await same((r) => r.projects.getAll())
        for (const p of projects) await same((r) => r.projects.getById(p.id))
      })

      it('sees only its own rows', async () => {
        const other = USERS.find((u) => u !== user)!.id
        const all = JSON.stringify(
          await Promise.all([http.links.getAll(), http.notes.getAll(), http.decks.getAll(), http.spaces.getAll(), http.jots.getAll()]),
        )
        expect(all).not.toContain(other)
      })
    })
  }
})

/** A row without what differs between two creates: its id and the server's clock. */
const VOLATILE = ['id', 'created_at', 'updated_at', 'changed_at', 'hg_saved_at', 'decided_at', 'revoked_at', 'last_opened_at', 'last_modified']
const strip = (row: unknown, extra: string[] = []): unknown => {
  if (!row || typeof row !== 'object') return row
  const out: Row = {}
  for (const [k, v] of Object.entries(row as Row)) if (![...VOLATILE, ...extra].includes(k)) out[k] = v
  return normalize(out)
}

/** Fresh synthetic ids: d1… through Supabase, d2… through memexd. */
const newId = (side: 1 | 2, n: number) => `d${side}000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const S = (n: number) => newId(1, n)
const H = (n: number) => newId(2, n)

const A_ID = USERS[0].id
const A_LINKS = ['a1000000-0000-4000-8000-000000000009', 'a1000000-0000-4000-8000-000000000010', 'a1000000-0000-4000-8000-000000000011']
const A_TAGS = ['a3000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000002']
const A_NOTE = 'a6000000-0000-4000-8000-000000000002'
const A_TASK = 'a8000000-0000-4000-8000-000000000002'
const B_LINK = 'b1000000-0000-4000-8000-000000000003'
const B_DECK = 'be000000-0000-4000-8000-000000000001'

describe.skipIf(!enabled)('parity: write flows (user A)', () => {
  let supa: Repository
  let http: Repository
  beforeAll(() => {
    supa = supabaseRepo(USERS[0].jwt as string, A_ID)
    http = httpRepo(USERS[0].token as string)
  })

  /** Run `step` through Supabase then memexd, each with its own ids; the two answers. */
  const both = async <T>(step: (r: Repository, id: (n: number) => string) => Promise<T>): Promise<[T, T]> => {
    const a = await step(supa, S)
    const b = await step(http, H)
    return [a, b]
  }
  const sameRows = async <T>(step: (r: Repository, id: (n: number) => string) => Promise<T>, extra: string[] = []) => {
    const [a, b] = await both(step)
    expect(strip(b, extra)).toEqual(strip(a, extra))
    return [a, b] as const
  }
  const bothReject = async (step: (r: Repository, id: (n: number) => string) => Promise<unknown>) => {
    const a = await step(supa, S).then(() => 'resolved', (e: unknown) => e)
    const b = await step(http, H).then(() => 'resolved', (e: unknown) => e)
    expect(a).not.toBe('resolved')
    expect(b).not.toBe('resolved')
    return [a, b] as const
  }

  it('links: create on top, retry, update, tags, reorder, batch, delete with a tombstone', async () => {
    const [a, b] = await sameRows(
      (r, id) => r.links.create({ id: id(1), url: 'https://example.com/[test]-parity', title: '[test] parity', lists: ['saved'], content_meta: { k: 1 }, content_status: 'done', source: 'web' }),
      ['order_index'],
    )
    expect(b.order_index).toBe(a.order_index - 1)
    expect(a.project_id).toBeTruthy()
    // Given order and project, and a client time.
    await sameRows((r, id) => r.links.create({ id: id(2), url: 'https://example.com/[test]-2', order_index: 5, project_id: a.project_id, created_at: '2026-06-01T12:00:00.123Z' }), ['changed_at'])
    expect((await supa.links.getById(S(2)))?.created_at).toBe((await http.links.getById(H(2)))?.created_at)
    // A retried create returns the row already saved, unchanged.
    const [ra, rb] = await both((r, id) => r.links.create({ id: id(1), url: 'https://example.com/other', title: '[test] retry' }))
    expect(ra.title).toBe('[test] parity')
    expect(rb.title).toBe('[test] parity')
    // Another user's id: a unique violation on both, and their row untouched.
    const supaB = supabaseRepo(USERS[1].jwt as string, USERS[1].id)
    const httpB = httpRepo(USERS[1].token as string)
    for (const [r, id] of [[supaB, S(1)], [httpB, H(1)]] as const) {
      const error = await r.links.create({ id, url: 'https://example.com/[test]-b' }).catch((e: unknown) => e)
      expect(isUniqueViolation(error)).toBe(true)
      await expect(r.links.getById(id)).resolves.toBeNull()
    }
    // Another user's row can't be changed: Supabase's `.single()` finds no row, memexd 404s.
    await expect(supaB.links.update(S(1), { title: '[test] hijack' })).rejects.toBeTruthy()
    await expect(httpB.links.update(H(1), { title: '[test] hijack' })).rejects.toMatchObject({ status: 404 })
    await supaB.links.delete(S(1))
    await httpB.links.delete(H(1))
    expect((await supa.links.getById(S(1)))?.title).toBe('[test] parity')
    expect((await http.links.getById(H(1)))?.title).toBe('[test] parity')
    await sameRows((r, id) => r.links.update(id(1), { title: '[test] renamed', description: 'd', to_read_at: '2026-12-01T00:00:00.000Z', content_meta: null }), ['order_index'])
    await bothReject((r, id) => r.links.update(id(99), { title: 'missing' }))
    await both((r, id) => r.links.setTags(id(1), [A_TAGS[1], A_TAGS[0]]))
    await sameRows((r, id) => r.links.getById(id(1)), ['order_index', 'link_tags'])
    const [ta, tb] = await both((r, id) => r.links.getById(id(1)))
    expect(ta?.tag_id).toBe(A_TAGS[1])
    expect(tb?.tag_id).toBe(A_TAGS[1])
    expect((ta?.link_tags ?? []).length).toBe(2)
    expect((tb?.link_tags ?? []).length).toBe(2)
    await both((r, id) => r.links.setTags(id(1), []))
    await sameRows((r, id) => r.links.getById(id(1)), ['order_index'])
    await both((r, id) => r.links.reorder([{ id: id(1), order_index: id(1) === S(1) ? 70 : 71 }]))
    expect((await supa.links.getById(S(1)))?.order_index).toBe(70)
    expect((await http.links.getById(H(1)))?.order_index).toBe(71)
    await both((r, id) => r.links.createMany([
      { id: id(3), url: 'https://example.com/[test]-b3', title: '[test] b3' },
      { id: id(4), url: 'https://example.com/[test]-b4', order_index: 3, source: 'x', source_id: `[test]-${id(4)}` },
      { id: id(1), url: 'https://example.com/ignored' },
    ]))
    const [ma, mb] = await both((r, id) => r.links.getByIds([id(3), id(4), id(1)]))
    const byUrl = (rows: Row[]) => [...rows].sort(byKey((x) => String(x.url))).map((x) => strip(x, ['source_id', 'order_index']))
    expect(byUrl(mb as unknown as Row[])).toEqual(byUrl(ma as unknown as Row[]))
    // createMany: order_index 0 unless given, and the retried row left alone (70/71 from the reorder).
    const orders = (rows: Row[]) => [...rows].sort(byKey((x) => String(x.url))).map((x) => x.order_index)
    expect(orders(ma as unknown as Row[])).toEqual([0, 3, 70])
    expect(orders(mb as unknown as Row[])).toEqual([0, 3, 71])
    // The (user, source, source_id) key: a unique violation on both.
    const [da, db] = await bothReject((r, id) => r.links.create({ url: 'https://example.com/dup', source: 'x', source_id: `[test]-${id(4)}` }))
    expect(isUniqueViolation(da)).toBe(true)
    expect(isUniqueViolation(db)).toBe(true)
    // Delete: gone, a tombstone in the delta, and deleting again is fine.
    const since = new Date(Date.now() - 60_000).toISOString()
    await both((r, id) => r.links.delete(id(3)))
    await both((r, id) => r.links.delete(id(3)))
    const [ga, gb] = await both((r, id) => r.links.getById(id(3)))
    expect(ga).toBeNull()
    expect(gb).toBeNull()
    const delta = await http.links.getDelta(since)
    expect(delta.supported && delta.deletedIds).toEqual(expect.arrayContaining([S(3), H(3)]))
    await same2((r) => r.links.getDelta(since))
  })

  /** Both adapters read the same thing now. */
  const same2 = async <T>(read: (r: Repository) => Promise<T>) => {
    const [a, b] = await Promise.all([read(supa), read(http)])
    expect(normalize(b)).toEqual(normalize(a))
    return a
  }

  it('notes and tasks: create, retry, update, tags, delete', async () => {
    await sameRows((r, id) => r.notes.create({ id: id(10), title: '[test] note', created_at: '2026-06-02T00:00:00Z' }))
    await sameRows((r, id) => r.notes.create({ id: id(10), title: '[test] again' }))
    await sameRows((r, id) => r.notes.update(id(10), { title: null, body: '[test] body' }))
    await bothReject((r, id) => r.notes.update(id(98), { body: 'x' }))
    await both((r, id) => r.notes.setTags(id(10), [A_TAGS[0]]))
    const notes = await same2((r) => r.notes.getAll())
    const tagged = (id: string) => (notes.find((n) => n.id === id)?.note_tags ?? []).length
    expect(tagged(S(10))).toBe(1)
    expect(tagged(H(10))).toBe(1)
    await both((r, id) => r.notes.delete(id(10)))
    await same2((r) => r.notes.getAll())

    const [ta, tb] = await sameRows((r, id) => r.tasks.create({ id: id(11), title: '[test] task', due_date: '2026-12-31' }), ['order_index'])
    expect(tb.order_index).toBe(ta.order_index - 1)
    await sameRows((r, id) => r.tasks.create({ id: id(12), title: '[test] placed', order_index: 4, detail: 'x' }))
    await sameRows((r, id) => r.tasks.update(id(11), { is_done: true, due_date: null }), ['order_index'])
    await both((r, id) => r.tasks.setTags(id(11), [A_TAGS[0], A_TAGS[1]]))
    await same2((r) => r.tasks.getAll())
    await both((r, id) => r.tasks.delete(id(11)))
    await same2((r) => r.tasks.getAll())
    // An existing note and task, edited the same way by both (last write wins, equal).
    await sameRows((r) => r.notes.update(A_NOTE, { order_index: 1 }))
    await sameRows((r) => r.tasks.update(A_TASK, { detail: '[test] detail' }))
  })

  it('tags: create, update, delete detaches from links', async () => {
    const [a, b] = await sameRows((r) => r.tags.create({ name: '[test] tag', color: '#123456' }))
    await sameRows((r) => r.tags.update(r === supa ? a.id : b.id, { color: '#654321' }))
    await both((r, id) => r.links.create({ id: id(20), url: 'https://example.com/[test]-tagged' }))
    await both((r, id) => r.links.setTags(id(20), [r === supa ? a.id : b.id]))
    await both((r) => r.tags.delete(r === supa ? a.id : b.id))
    await sameRows((r, id) => r.links.getById(id(20)), ['order_index'])
    expect((await http.links.getById(H(20)))?.tag_id).toBeNull()
    await same2((r) => r.tags.getAll())
  })

  it('spaces and their links, notes, tasks', async () => {
    await sameRows((r, id) => r.spaces.create({ id: id(30), name: '[test] space', color: '#abcdef' }))
    await sameRows((r, id) => r.spaces.create({ id: id(30), name: '[test] retry' }))
    await sameRows((r, id) => r.spaces.update(id(30), { hidden: true, position: 9, color: null }))
    await both((r, id) => r.spaceLinks.addLinks(id(30), [A_LINKS[0], A_LINKS[1]]))
    await both((r, id) => r.spaceLinks.addLinks(id(30), [A_LINKS[1], A_LINKS[2]]))
    await both((r, id) => r.spaceLinks.setSuperFavorite(id(30), A_LINKS[2], true, 1))
    await both((r, id) => r.spaceLinks.setSuperFavorite(id(30), A_LINKS[2], false))
    await both((r, id) => r.spaceLinks.removeLink(id(30), A_LINKS[0]))
    const membership = await same2((r) => r.spaceLinks.listMembership())
    const of = (space: string) => (membership as unknown as Row[]).filter((m) => m.profile_id === space).sort(byKey((m) => String(m.link_id))).map((m) => strip({ ...m, profile_id: undefined }))
    expect(of(H(30))).toEqual(of(S(30)))
    expect(of(S(30))).toHaveLength(2)
    const [la, lb] = await both((r, id) => r.spaceLinks.getBySpace(id(30)))
    const order = (rows: Row[]) => manualOrder(rows).map((row) => [row.link_id, row.order_index, row.is_super_favorite, row.pin_position])
    expect(order(lb as unknown as Row[])).toEqual(order(la as unknown as Row[]))
    await both((r, id) => r.spaceNotes.addNotes(id(30), [A_NOTE]))
    await both((r, id) => r.spaceTasks.addTasks(id(30), [A_TASK]))
    await same2((r) => r.spaceNotes.listMembership())
    await both((r, id) => r.spaceNotes.removeNote(id(30), A_NOTE))
    await both((r, id) => r.spaceTasks.removeTask(id(30), A_TASK))
    await same2((r) => r.spaceTasks.listMembership())
    await both((r, id) => r.spaces.delete(id(30)))
    await same2((r) => r.spaces.getAll())
  })

  it('jots, saved views, projects', async () => {
    await sameRows((r, id) => r.jots.create({ id: id(40), body: '[test] jot', profile_id: null, created_at: '2026-06-03T00:00:00.5Z' }))
    await sameRows((r, id) => r.jots.update(id(40), { body: '[test] edited' }))
    await both((r, id) => r.jots.delete(id(40)))
    await same2((r) => r.jots.getAll())
    await sameRows((r, id) => r.views.create({ id: id(41), name: '[test] view', definition: { layout: 'grid' } }))
    await sameRows((r, id) => r.views.update(id(41), { position: 2, definition: { layout: 'list' } }))
    await both((r, id) => r.views.delete(id(41)))
    await same2((r) => r.views.getAll())
    const [pa, pb] = await sameRows((r) => r.projects.create({ name: '[test] project', description: 'p' }))
    await sameRows((r) => r.projects.update(r === supa ? pa.id : pb.id, { is_starred: true }))
    await both((r) => r.projects.delete(r === supa ? pa.id : pb.id))
    await same2((r) => r.projects.getAll())
  })

  it('decks: kind from the rule, links added, reordered, removed; a foreign link refused', async () => {
    await sameRows((r, id) => r.decks.create({ id: id(50), name: '[test] deck', created_at: '2026-06-04T00:00:00Z', color: '#aa3355' }), [])
    await sameRows((r, id) => r.decks.create({ id: id(50), name: '[test] retry' }))
    await sameRows((r, id) => r.decks.create({ id: id(51), name: '[test] smart', query: { words: ['ramen'] } }))
    await sameRows((r, id) => r.decks.update(id(50), { query: { sites: ['example.com'] }, kind: 'manual' }))
    await sameRows((r, id) => r.decks.update(id(50), { last_opened_at: '2026-06-05T00:00:00Z' }))
    await sameRows((r, id) => r.decks.update(id(50), { query: null, layout: { density: 'compact' } }))
    await bothReject((r, id) => r.decks.update(id(97), { name: 'missing' }))
    await both((r, id) => r.deckLinks.add(id(50), [{ link_id: A_LINKS[0], position: 1 }, { link_id: A_LINKS[1], position: 2, hidden: true }]))
    await both((r, id) => r.deckLinks.add(id(50), [{ link_id: A_LINKS[0], position: 9 }]))
    await both((r, id) => r.deckLinks.reorder(id(50), [{ link_id: A_LINKS[0], position: 3 }, { link_id: A_LINKS[1], position: 1, hidden: false }]))
    await both((r, id) => r.deckLinks.remove(id(50), A_LINKS[1]))
    const rows = await same2((r) => r.deckLinks.getAll())
    const deckRows = (deck: string) => rows.filter((d) => d.deck_id === deck).map((d) => strip({ ...d, deck_id: undefined }))
    expect(deckRows(H(50))).toEqual(deckRows(S(50)))
    expect(deckRows(S(50))).toEqual([expect.objectContaining({ link_id: A_LINKS[0], position: 3, hidden: false })])
    // B's link in A's deck: the same-owner trigger, on both.
    await bothReject((r, id) => r.deckLinks.add(id(50), [{ link_id: B_LINK, position: 4 }]))
    // A's link into B's deck: nothing to see (RLS) on Supabase, 404 on memexd; neither adds it.
    const viaSupa = await supa.deckLinks.add(B_DECK, [{ link_id: A_LINKS[0], position: 1 }]).then(() => 'ok', () => 'refused')
    const viaHttp = await http.deckLinks.add(B_DECK, [{ link_id: A_LINKS[0], position: 1 }]).then(() => 'ok', () => 'refused')
    expect(viaSupa).toBe('refused')
    expect(viaHttp).toBe('refused')
    await both((r, id) => r.decks.delete(id(50)))
    await same2((r) => r.decks.getAll())
    await same2((r) => r.deckLinks.getAll())
  })

  it('tokens, shares and proposals', async () => {
    const [ta, tb] = await sameRows((r, id) => r.apiTokens.create({ name: '[test] token', token_hash: `${id(60).replace(/-/g, '')}${'0'.repeat(32)}` }), ['token_hash'])
    expect(ta.token_hash).not.toBe(tb.token_hash)
    await both((r) => r.apiTokens.delete(r === supa ? ta.id : tb.id))
    await same2((r) => r.agentTokens.getAll())
    await supa.agentTokens.revoke('a0400000-0000-4000-8000-000000000001')
    await http.agentTokens.revoke('a0400000-0000-4000-8000-000000000001')
    expect(await supa.agentTokens.revokeAll()).toBe(0)
    expect(await http.agentTokens.revokeAll()).toBe(0)
    await same2((r) => r.agentTokens.getAll())
    await supa.deckShares.revoke('a0100000-0000-4000-8000-000000000001')
    const once = (await supa.deckShares.getAll()).find((x) => x.id === 'a0100000-0000-4000-8000-000000000001')?.revoked_at
    await http.deckShares.revoke('a0100000-0000-4000-8000-000000000001')
    expect(once).toBeTruthy()
    expect((await same2((r) => r.deckShares.getAll())).find((x) => x.id === 'a0100000-0000-4000-8000-000000000001')?.revoked_at).toBe(once)
    // Decide once; a second decision is refused with the same words.
    await supa.proposals.decide('a0500000-0000-4000-8000-000000000001', 'rejected')
    await expect(http.proposals.decide('a0500000-0000-4000-8000-000000000001', 'applied')).rejects.toThrow('This proposal was already decided')
    await http.proposals.decide('a0500000-0000-4000-8000-000000000002', 'applied')
    await expect(supa.proposals.decide('a0500000-0000-4000-8000-000000000002', 'rejected')).rejects.toThrow('This proposal was already decided')
    await same2((r) => r.proposals.getPending())
  })
})
