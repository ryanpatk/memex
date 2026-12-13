import { describe, expect, it, vi } from 'vitest'
import { createJotsRepository } from './jots'
import { createLinksRepository } from './links'
import { createNotesRepository } from './notes'
import { createTasksRepository } from './tasks'
import type { MemexSupabaseClient } from './client'

/*
 * Creates with a client-chosen id (the phone's outbox): the id is inserted,
 * and if a retry hits the primary key (23505), the row already saved is
 * returned instead of an error. The user comes from the session already on
 * the device (no round trip per save). Offline, the auth server's own error comes
 * through (not "User not authenticated"), so the caller knows to retry.
 */

const ID = '0b4c2a8e-0000-4000-8000-000000000001'
const duplicate = { code: '23505', message: 'duplicate key value violates unique constraint "pkey"' }

const stubClient = ({
  insert,
  existing = null,
  user = { id: 'u1' },
  authError = null,
}: {
  insert: { data: unknown; error: unknown }
  existing?: unknown
  user?: { id: string } | null
  authError?: unknown
}) => {
  const inserted: unknown[] = []
  const lookedUp: [string, unknown][] = []
  const builder = {
    insert: vi.fn((row: unknown) => {
      inserted.push(row)
      return { select: () => ({ single: async () => insert }) }
    }),
    select: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(async () => ({ data: [{ order_index: 0 }], error: null })),
    eq: vi.fn((column: string, value: unknown) => {
      lookedUp.push([column, value])
      return { maybeSingle: async () => ({ data: existing, error: null }) }
    }),
  }
  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: user ? { user } : null }, error: authError })),
      getUser: vi.fn(async () => ({ data: { user }, error: authError })),
    },
    from: vi.fn(() => builder),
  } as unknown as MemexSupabaseClient
  return { client, inserted, lookedUp, builder }
}

describe('Supabase creates with a client id', () => {
  it('jots: inserts the id; a retry returns the saved row', async () => {
    const saved = { id: ID, body: 'Tea', profile_id: null }
    const first = stubClient({ insert: { data: saved, error: null } })
    expect(await createJotsRepository(first.client).create({ id: ID, profile_id: null, body: 'Tea' })).toBe(saved)
    expect(first.inserted[0]).toMatchObject({ id: ID, user_id: 'u1', body: 'Tea' })

    const retry = stubClient({ insert: { data: null, error: duplicate }, existing: saved })
    expect(await createJotsRepository(retry.client).create({ id: ID, profile_id: null, body: 'Tea' })).toBe(saved)
    expect(retry.lookedUp).toEqual([['id', ID]])
  })

  it('without an id, nothing changes: no id is sent and a conflict is an error', async () => {
    const plain = stubClient({ insert: { data: null, error: duplicate } })
    await expect(createJotsRepository(plain.client).create({ profile_id: null, body: 'Tea' })).rejects.toMatchObject(duplicate)
    expect(plain.inserted[0]).not.toHaveProperty('id')
    expect(plain.lookedUp).toEqual([])
  })

  it('notes and tasks do the same', async () => {
    const note = { id: ID, title: 'N', body: '' }
    const notes = stubClient({ insert: { data: null, error: duplicate }, existing: note })
    expect(await createNotesRepository(notes.client).create({ id: ID, title: 'N' })).toBe(note)
    expect(notes.inserted[0]).toMatchObject({ id: ID })

    const task = { id: ID, title: 'T' }
    const tasks = stubClient({ insert: { data: null, error: duplicate }, existing: task })
    expect(await createTasksRepository(tasks.client).create({ id: ID, title: 'T' })).toBe(task)
    expect(tasks.inserted[0]).toMatchObject({ id: ID, user_id: 'u1' })
  })

  it('keeps the time a save was written, when given', async () => {
    const at = '2026-11-01T08:15:00.000Z'
    const jots = stubClient({ insert: { data: { id: ID }, error: null } })
    await createJotsRepository(jots.client).create({ id: ID, profile_id: null, body: 'On the train', created_at: at })
    expect(jots.inserted[0]).toMatchObject({ created_at: at })
    const notes = stubClient({ insert: { data: { id: ID }, error: null } })
    await createNotesRepository(notes.client).create({ title: 'N', created_at: at })
    expect(notes.inserted[0]).toMatchObject({ created_at: at })
    const tasks = stubClient({ insert: { data: { id: ID }, error: null } })
    await createTasksRepository(tasks.client).create({ title: 'T', created_at: at })
    expect(tasks.inserted[0]).toMatchObject({ created_at: at })
    const plain = stubClient({ insert: { data: { id: ID }, error: null } })
    await createJotsRepository(plain.client).create({ profile_id: null, body: 'now' })
    expect(plain.inserted[0]).not.toHaveProperty('created_at')
  })

  it('offline, the auth error comes through instead of “not authenticated”', async () => {
    const offline = { name: 'AuthRetryableFetchError', message: 'Network request failed', status: 0 }
    const { client } = stubClient({ insert: { data: null, error: null }, user: null, authError: offline })
    await expect(createJotsRepository(client).create({ profile_id: null, body: 'x' })).rejects.toBe(offline)
    const signedOut = stubClient({ insert: { data: null, error: null }, user: null })
    await expect(createJotsRepository(signedOut.client).create({ profile_id: null, body: 'x' })).rejects.toThrow('User not authenticated')
  })

  it('asks the auth server who you are only when there is no session on the device', async () => {
    const held = stubClient({ insert: { data: { id: ID }, error: null } })
    await createJotsRepository(held.client).create({ profile_id: null, body: 'x' })
    expect(held.client.auth.getUser).not.toHaveBeenCalled()
  })

  it('links: one round trip when the project and order are known; a retry returns the saved row', async () => {
    const saved = { id: ID, url: 'https://a.test/' }
    const first = stubClient({ insert: { data: saved, error: null } })
    const input = { id: ID, url: 'https://a.test/', project_id: 'p', order_index: -3, created_at: '2026-11-01T08:15:00.000Z' }
    expect(await createLinksRepository(first.client).create(input)).toBe(saved)
    expect(first.inserted).toEqual([{ ...input, user_id: 'u1' }])
    expect(first.builder.select).not.toHaveBeenCalled()

    const retry = stubClient({ insert: { data: null, error: duplicate }, existing: saved })
    expect(await createLinksRepository(retry.client).create(input)).toBe(saved)
    const plain = stubClient({ insert: { data: null, error: duplicate } })
    await expect(createLinksRepository(plain.client).create({ ...input, id: undefined })).rejects.toMatchObject(duplicate)
  })

  it('links: the content columns go to the insert and the update as given', async () => {
    const content = {
      excerpt: 'Line one\nline two',
      content_meta: { kind: 'x-post', source: 'extension', author: { handle: 'lee_sample' }, attempts: 1 },
      content_status: 'done' as const,
      content_fetched_at: '2026-12-13T10:00:00.000Z',
    }
    const input = { id: ID, url: 'https://x.com/lee_sample/status/42', project_id: 'p', order_index: 0, ...content }
    const saved = { ...input, user_id: 'u1' }
    const first = stubClient({ insert: { data: saved, error: null } })
    expect(await createLinksRepository(first.client).create(input)).toBe(saved)
    expect(first.inserted).toEqual([saved])

    const updated: unknown[] = []
    const client = {
      from: () => ({
        update: (values: unknown) => {
          updated.push(values)
          return { eq: () => ({ select: () => ({ single: async () => ({ data: saved, error: null }) }) }) }
        },
      }),
    } as unknown as MemexSupabaseClient
    expect(await createLinksRepository(client).update(ID, content)).toBe(saved)
    expect(updated).toEqual([content])
  })
})
