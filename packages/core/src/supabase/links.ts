// Supabase adapter (see ../repository.ts). The queries are the web app's,
// moved here unchanged from src/hooks/*.ts on 2026-11-01.
import { getErrorMessage, isUniqueViolation, withStatus } from '../errors'
import type { LinkDelta, LinkReadOptions, LinksRepository } from '../repository'
import type { CreateLinkData, Link, LinkWithTag, UpdateLinkData } from '../types'
import type { MemexSupabaseClient } from './client'
import { requireUser } from './user'
import { selectAllPages } from './paging'
import { isMissingTable, linkSelect, missingLinkColumns } from './linkColumns'

/** A page of link rows: the select string is built at run time, so supabase-js can't infer the row type. */
type Page<Row> = PromiseLike<{ data: Row[] | null; error: unknown; count?: number | null }>
type LinkPage = Page<LinkWithTag>
/** A link as a delta reads it: with the server's change time (migration 20261219120000). */
type ChangedLink = LinkWithTag & { changed_at?: string | null }

/** The link alone: changed_at is the sync's business, not a field of the link. */
const withoutChangedAt = (row: ChangedLink): LinkWithTag => {
  const link: ChangedLink = { ...row }
  delete link.changed_at
  return link
}

/** Ids per `in.(…)` request: about 3.7 KB of address, well inside any proxy's limit. */
const ID_BATCH = 100

/** One row per id, the first kept (a page boundary can shift while rows are added). */
const uniqueById = <Row extends { id: string }>(rows: Row[]): Row[] => {
  const seen = new Set<string>()
  const out: Row[] = []
  for (const row of rows) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    out.push(row)
  }
  return out.length === rows.length ? rows : out
}


export const createLinksRepository = (client: MemexSupabaseClient): LinksRepository => {
  /** The hidden Library project's id, per user: looked up once, not on every save. */
  const libraryIds = new Map<string, string>()
  /** Optional columns this database turned out not to have (linkColumns.ts), for the rest of the session. */
  const missingColumns = new Set<string>()
  /** link_tags isn't there (a very old database): tags come from the single tag only. */
  let linkTagsMissing = false
  /** link_deletions isn't there yet (migration 20261219120000): no deltas this session. */
  let tombstonesMissing = false

  /**
   * Reads link rows with the explicit select, dropping what this database
   * doesn't have yet and trying again: an optional column it says doesn't
   * exist, or the link_tags join.
   */
  const readLinks = async <T>(run: (select: string) => PromiseLike<T>): Promise<T> => {
    for (;;) {
      try {
        return await run(linkSelect(missingColumns, !linkTagsMissing))
      } catch (error: unknown) {
        if (!linkTagsMissing && linksApi.isMissingRelationError(error, 'link_tags')) {
          linkTagsMissing = true
          continue
        }
        const gone = missingLinkColumns(error).filter((column) => !missingColumns.has(column))
        if (gone.length === 0) throw error
        gone.forEach((column) => missingColumns.add(column))
      }
    }
  }

  const linksApi = {
    isMissingRelationError: (error: unknown, relation: string) => {
      const message = getErrorMessage(error)
      return message.includes(relation) && message.includes('does not exist')
    },
    getDefaultProjectId: async (): Promise<string> => {
      const user = await requireUser(client)
      const known = libraryIds.get(user.id)
      if (known) return known
      const id = await linksApi.findDefaultProjectId(user)
      libraryIds.set(user.id, id)
      return id
    },
    findDefaultProjectId: async (user: { id: string }): Promise<string> => {
      const { data: existing, error: existingError } = await client
        .from('projects')
        .select('id')
        .eq('user_id', user.id)
        .eq('name', 'Library')
        .limit(1)

      if (existingError) throw existingError
      if (existing && existing.length > 0) return existing[0].id

      const { data: created, error: createError } = await client
        .from('projects')
        .insert({
          user_id: user.id,
          name: 'Library',
          description: 'Default link library (hidden)',
          is_starred: false,
        })
        .select('id')
        .single()

      if (createError) throw createError
      return created.id
    },
    getByProject: async (projectId: string): Promise<LinkWithTag[]> => {
      try {
        const { data, error, status } = await client
          .from('links')
          .select(`
            *,
            tag:tags(*),
            link_tags:link_tags(tag:tags(*)),
            project:projects(id, name)
          `)
          .eq('project_id', projectId)
          .order('order_index', { ascending: true })

        if (error) throw withStatus(error, status)
        return data || []
      } catch (error: unknown) {
        if (linksApi.isMissingRelationError(error, 'link_tags')) {
          const { data, error: fallbackError } = await client
            .from('links')
            .select(`
              *,
              tag:tags(*),
              project:projects(id, name)
            `)
            .eq('project_id', projectId)
            .order('order_index', { ascending: true })

          if (fallbackError) throw fallbackError
          return data || []
        }
        throw error
      }
    },

    getAll: async (options: LinkReadOptions = {}): Promise<LinkWithTag[]> =>
      // Every row, past the API's row cap, pages in parallel (paging.ts)
      uniqueById(
        await readLinks((select) =>
          selectAllPages<LinkWithTag>(
            (from, to, withCount) =>
              client
                .from('links')
                .select(select, withCount ? { count: 'exact' } : undefined)
                .order('created_at', { ascending: false })
                .order('id')
                .range(from, to) as unknown as LinkPage,
            { onProgress: options.onProgress },
          ),
        ),
      ),

    getByIds: async (ids: readonly string[]): Promise<LinkWithTag[]> => {
      const wanted = [...new Set(ids)].filter(Boolean)
      if (wanted.length === 0) return []
      const batches: string[][] = []
      for (let i = 0; i < wanted.length; i += ID_BATCH) batches.push(wanted.slice(i, i + ID_BATCH))
      const answers = await Promise.all(
        batches.map((batch) =>
          readLinks(async (select) => {
            const { data, error, status } = await client.from('links').select(select).in('id', batch)
            if (error) throw withStatus(error, status)
            return (data ?? []) as unknown as LinkWithTag[]
          }),
        ),
      )
      return answers.flat()
    },

    getDelta: async (since: string, options: LinkReadOptions = {}): Promise<LinkDelta> => {
      if (tombstonesMissing) return { supported: false, reason: 'no-tombstones' }
      // By changed_at, the server's own time (migration 20261219120000), never
      // updated_at: a capture with savedAt inserts rows whose updated_at is
      // years back (or minutes ahead), which a delta by updated_at would miss
      const changed = readLinks((select) =>
        selectAllPages<ChangedLink>(
          (from, to, withCount) =>
            client
              .from('links')
              .select(`${select}, changed_at`, withCount ? { count: 'exact' } : undefined)
              .gte('changed_at', since)
              .order('changed_at', { ascending: false })
              .order('id')
              .range(from, to) as unknown as Page<ChangedLink>,
          { onProgress: options.onProgress },
        ),
      ).catch((error: unknown) => {
        // link_deletions without changed_at can't happen with one migration; if it does, read everything
        if (/changed_at/.test(getErrorMessage(error)) && /does not exist|could not find/i.test(getErrorMessage(error))) return null
        throw error
      })
      const deleted = selectAllPages<{ link_id: string; deleted_at: string }>((from, to, withCount) =>
        client
          .from('link_deletions')
          .select('link_id, deleted_at', withCount ? { count: 'exact' } : undefined)
          .gte('deleted_at', since)
          .order('deleted_at', { ascending: false })
          .order('id')
          .range(from, to),
      ).then(
        (rows) => rows,
        (error: unknown) => {
          if (isMissingTable(error, 'link_deletions')) return null
          throw error
        },
      )
      const [upserts, tombstones] = await Promise.all([changed, deleted])
      if (tombstones === null || upserts === null) {
        // Until migration 20261219120000 is applied: the caller reads everything
        tombstonesMissing = true
        return { supported: false, reason: 'no-tombstones' }
      }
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

    getByProjects: async (projectIds: string[]): Promise<LinkWithTag[]> => {
      if (projectIds.length === 0) {
        return linksApi.getAll()
      }

      try {
        const { data, error, status } = await client
          .from('links')
          .select(`
            *,
            tag:tags(*),
            link_tags:link_tags(tag:tags(*)),
            project:projects(id, name)
          `)
          .in('project_id', projectIds)
          .order('order_index', { ascending: true })

        if (error) throw withStatus(error, status)
        return data || []
      } catch (error: unknown) {
        if (linksApi.isMissingRelationError(error, 'link_tags')) {
          const { data, error: fallbackError } = await client
            .from('links')
            .select(`
              *,
              tag:tags(*),
              project:projects(id, name)
            `)
            .in('project_id', projectIds)
            .order('order_index', { ascending: true })

          if (fallbackError) throw fallbackError
          return data || []
        }
        throw error
      }
    },

    getById: async (id: string): Promise<LinkWithTag | null> =>
      readLinks(async (select) => {
        const { data, error, status } = await client.from('links').select(select).eq('id', id).maybeSingle()
        if (error) throw withStatus(error, status)
        return (data ?? null) as unknown as LinkWithTag | null
      }),

    // Get links by tag across all projects
    getByTag: async (tagId: string): Promise<LinkWithTag[]> => {
      try {
        const { data, error, status } = await client
          .from('links')
          .select(`
            *,
            tag:tags(*),
            link_tags:link_tags(tag:tags(*)),
            project:projects(name)
          `)
          .eq('tag_id', tagId)
          .order('order_index', { ascending: true })

        if (error) throw withStatus(error, status)
        return data || []
      } catch (error: unknown) {
        if (linksApi.isMissingRelationError(error, 'link_tags')) {
          const { data, error: fallbackError } = await client
            .from('links')
            .select(`
              *,
              tag:tags(*),
              project:projects(name)
            `)
            .eq('tag_id', tagId)
            .order('order_index', { ascending: true })

          if (fallbackError) throw fallbackError
          return data || []
        }
        throw error
      }
    },

    create: async (linkData: CreateLinkData): Promise<Link> => {
      const user = await requireUser(client)

      const projectId = linkData.project_id || await linksApi.getDefaultProjectId()

      // Place new links at the top of the project's order stack. A caller
      // that knows the order (it has the links in memory) saves the round trip.
      let orderIndex = linkData.order_index
      if (orderIndex === undefined) {
        const { data: existingLinks } = await client
          .from('links')
          .select('order_index')
          .eq('project_id', projectId)
          .order('order_index', { ascending: true })
          .limit(1)
        orderIndex = (existingLinks?.[0]?.order_index ?? 1) - 1
      }

      const { data, error, status } = await client
        .from('links')
        .insert({
          ...linkData,
          user_id: user.id,
          project_id: projectId,
          order_index: orderIndex,
        })
        .select()
        .single()

      if (error) {
        // A retried save with the id it was first sent with: it's already there.
        if (linkData.id && isUniqueViolation(error)) {
          const { data: existing } = await client.from('links').select('*').eq('id', linkData.id).maybeSingle()
          if (existing) return existing
        }
        // The remembered Library may be gone: look it up again next time
        libraryIds.delete(user.id)
        throw withStatus(error, status)
      }
      return data
    },

    createMany: async (rows: (CreateLinkData & { id: string })[]): Promise<void> => {
      if (rows.length === 0) return
      const user = await requireUser(client)
      const projectId = await linksApi.getDefaultProjectId()
      const { error, status } = await client
        .from('links')
        .upsert(
          rows.map((row) => ({ ...row, user_id: user.id, project_id: row.project_id || projectId, order_index: row.order_index ?? 0 })),
          // Sent before (a retried batch): left as it is
          { onConflict: 'id', ignoreDuplicates: true },
        )
      if (error) throw withStatus(error, status)
    },

    update: async (id: string, updates: UpdateLinkData): Promise<Link> => {
      const run = (values: UpdateLinkData) => client.from('links').update(values).eq('id', id).select().single()
      // Columns a database may not have yet. Writing the rest keeps every
      // other save working before that migration is applied.
      const OPTIONAL = ['pin_position', 'to_read_at', 'read_at'] as const
      let values = updates
      for (let attempt = 0; attempt < OPTIONAL.length; attempt++) {
        const { data, error } = await run(values)
        if (!error) return data
        const message = getErrorMessage(error)
        const missing = OPTIONAL.filter((column) => column in values && message.includes(column))
        if (!missing.length) throw error
        const rest: UpdateLinkData = { ...values }
        missing.forEach((column) => delete rest[column])
        // The write was only those columns, and this database doesn't have
        // them yet. Nothing else to send; the optimistic row keeps the fields.
        if (Object.keys(rest).length === 0) {
          const current = await client.from('links').select('*').eq('id', id).single()
          if (current.error) throw current.error
          return current.data
        }
        values = rest
      }
      const last = await run(values)
      if (last.error) throw last.error
      return last.data
    },

    delete: async (id: string): Promise<void> => {
      const { error, status } = await client
        .from('links')
        .delete()
        .eq('id', id)

      if (error) throw withStatus(error, status)
    },

    reorder: async (links: { id: string; order_index: number }[]): Promise<void> => {
      const updates = links.map(({ id, order_index }) =>
        client
          .from('links')
          .update({ order_index })
          .eq('id', id)
      )

      const results = await Promise.allSettled(updates)
      const errors = results.filter(r => r.status === 'rejected')

      if (errors.length > 0) {
        throw new Error('Failed to reorder some links')
      }
    },

  }

  const linkTagsApi = {
    setForLink: async (linkId: string, tagIds: string[]): Promise<void> => {
      try {
        const { error: deleteError } = await client
          .from('link_tags')
          .delete()
          .eq('link_id', linkId)

        if (deleteError) throw deleteError

        if (tagIds.length > 0) {
          const inserts = tagIds.map((tagId) => ({
            link_id: linkId,
            tag_id: tagId,
          }))

          const { error: insertError } = await client
            .from('link_tags')
            .insert(inserts)

          if (insertError) throw insertError
        }
      } catch (error: unknown) {
        const message = getErrorMessage(error)
        if (!message.includes('link_tags') || !message.includes('does not exist')) {
          throw error
        }
      }

      const { error: linkUpdateError } = await client
        .from('links')
        .update({ tag_id: tagIds[0] ?? null })
        .eq('id', linkId)

      if (linkUpdateError) throw linkUpdateError
    },
  }

  return {
    getAll: linksApi.getAll,
    getById: linksApi.getById,
    getByIds: linksApi.getByIds,
    getDelta: linksApi.getDelta,
    getByTag: linksApi.getByTag,
    getByProject: linksApi.getByProject,
    getByProjects: linksApi.getByProjects,
    create: linksApi.create,
    createMany: linksApi.createMany,
    update: linksApi.update,
    delete: linksApi.delete,
    reorder: linksApi.reorder,
    setTags: linkTagsApi.setForLink,
  }
}
