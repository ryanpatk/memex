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
 */
import { createClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Repository } from '../repository'
import { createSupabaseRepository, type MemexSupabaseClient } from '../supabase'
import { LINK_COLUMNS } from '../supabase/linkColumns'
import type { AuthRepository } from '../repository'
import { createHttpRepository } from './index'

const env = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}) as Record<
  string,
  string | undefined
>
const enabled = Boolean(env.MEMEX_PARITY_POSTGREST_URL && env.MEMEX_PARITY_API_URL)

type Fetch = (input: unknown, init?: unknown) => Promise<unknown>
const realFetch = (globalThis as unknown as { fetch: Fetch }).fetch

const FAKE_SUPABASE = 'http://parity.invalid'

const supabaseRepo = (jwt: string): Repository => {
  // supabase-js asks for <url>/rest/v1/…; PostgREST serves it at its root.
  const rewrite: Fetch = (input, init) =>
    realFetch(String(input).replace(`${FAKE_SUPABASE}/rest/v1`, env.MEMEX_PARITY_POSTGREST_URL as string), init)
  // The user's access token as the "key": supabase-js sends it as the bearer token.
  const client = createClient(FAKE_SUPABASE, jwt, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: rewrite as never },
  }) as unknown as MemexSupabaseClient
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
        supa = supabaseRepo(user.jwt as string)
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
