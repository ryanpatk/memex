// Supabase adapter (see ../repository.ts). The queries are the web app's,
// moved here unchanged from src/hooks/*.ts on 2026-11-01.
import { getErrorMessage, isUniqueViolation, withStatus } from '../errors'
import type { LinksRepository } from '../repository'
import type { CreateLinkData, Link, LinkWithTag, UpdateLinkData } from '../types'
import type { MemexSupabaseClient } from './client'
import { requireUser } from './user'
import { selectAllPages } from './paging'


export const createLinksRepository = (client: MemexSupabaseClient): LinksRepository => {
  /** The hidden Library project's id, per user: looked up once, not on every save. */
  const libraryIds = new Map<string, string>()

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

    getAll: async (): Promise<LinkWithTag[]> => {
      try {
        // Every row, past the API's row cap (paging.ts)
        return await selectAllPages((from, to, withCount) =>
          client
            .from('links')
            .select(`
            *,
            tag:tags(*),
            link_tags:link_tags(tag:tags(*)),
            project:projects(id, name)
          `, withCount ? { count: 'exact' } : undefined)
            .order('created_at', { ascending: false }).order('id')
            .range(from, to),
        )
      } catch (error: unknown) {
        if (linksApi.isMissingRelationError(error, 'link_tags')) {
          // Every row, past the API's row cap (paging.ts)
          return await selectAllPages((from, to, withCount) =>
            client
              .from('links')
              .select(`
              *,
              tag:tags(*),
              project:projects(id, name)
            `, withCount ? { count: 'exact' } : undefined)
              .order('created_at', { ascending: false }).order('id')
              .range(from, to),
          )
        }
        throw error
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

    getById: async (id: string): Promise<LinkWithTag | null> => {
      try {
        const { data, error, status } = await client
          .from('links')
          .select(`
            *,
            tag:tags(*),
            link_tags:link_tags(tag:tags(*)),
            project:projects(id, name)
          `)
          .eq('id', id)
          .single()

        if (error) throw withStatus(error, status)
        return data
      } catch (error: unknown) {
        if (linksApi.isMissingRelationError(error, 'link_tags')) {
          const { data, error: fallbackError } = await client
            .from('links')
            .select(`
              *,
              tag:tags(*),
              project:projects(id, name)
            `)
            .eq('id', id)
            .single()

          if (fallbackError) throw fallbackError
          return data
        }
        throw error
      }
    },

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
