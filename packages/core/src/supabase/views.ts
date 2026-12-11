// Supabase adapter (see ../repository.ts): saved Library views, table
// `saved_views` (migration 20261101200000_add_saved_views.sql).
import { getErrorMessage, isUniqueViolation, withStatus } from '../errors'
import type { SavedViewsRepository } from '../repository'
import type { CreateSavedViewData, SavedView, UpdateSavedViewData } from '../types'
import type { MemexSupabaseClient } from './client'
import { requireUser } from './user'

/** The table isn't there yet (migration not applied): read as no saved views. */
const isMissingTable = (error: unknown) => {
  const message = getErrorMessage(error)
  return message.includes('saved_views') && (message.includes('does not exist') || message.includes('schema cache'))
}

export const createSavedViewsRepository = (client: MemexSupabaseClient): SavedViewsRepository => ({
  getAll: async (): Promise<SavedView[]> => {
    const { data, error } = await client
      .from('saved_views')
      .select('*')
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
    if (error) {
      if (isMissingTable(error)) return []
      throw error
    }
    return data ?? []
  },

  create: async ({ id, name, definition, position }: CreateSavedViewData): Promise<SavedView> => {
    const user = await requireUser(client)

    const { data, error, status } = await client
      .from('saved_views')
      .insert({ ...(id ? { id } : {}), user_id: user.id, name, definition, ...(position === undefined ? {} : { position }) })
      .select()
      .single()
    if (error) {
      // A retried save with the id it was first sent with: it's already there.
      if (id && isUniqueViolation(error)) {
        const { data: existing } = await client.from('saved_views').select('*').eq('id', id).maybeSingle()
        if (existing) return existing
      }
      throw withStatus(error, status)
    }
    return data
  },

  update: async (id: string, updates: UpdateSavedViewData): Promise<SavedView> => {
    const { data, error, status } = await client
      .from('saved_views')
      .update(updates)
      .eq('id', id)
      .select()
      .single()
    if (error) throw withStatus(error, status)
    return data
  },

  delete: async (id: string): Promise<void> => {
    const { error, status } = await client.from('saved_views').delete().eq('id', id)
    if (error) throw withStatus(error, status)
  },
})
