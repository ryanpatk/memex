// Supabase adapter (see ../repository.ts): decks, their links and their share
// links (migration 20261212120000_add_decks.sql, docs/decks.md). RLS limits
// every query to the signed-in user's rows; the same-owner triggers refuse a
// deck link to someone else's deck or link.
import { getErrorMessage, isUniqueViolation, withStatus } from '../errors'
import type { DeckLinksRepository, DeckSharesRepository, DecksRepository } from '../repository'
import { deckKindFor } from '../deckRules'
import type { CreateDeckData, Deck, DeckLink, DeckShare, UpdateDeckData } from '../types'
import type { MemexSupabaseClient } from './client'
import { selectAllPages } from './paging'
import { requireUser } from './user'

/** The table isn't there yet (migration not applied): read as no decks. */
const isMissing = (error: unknown, relation: string) => {
  const message = getErrorMessage(error)
  return message.includes(relation) && (message.includes('does not exist') || message.includes('schema cache'))
}

const DECK_COLUMNS = 'id,user_id,name,space_id,kind,query,color,layout,position,last_opened_at,created_at,updated_at'
const DECK_LINK_COLUMNS = 'id,user_id,deck_id,link_id,position,hidden,section,created_at'
/** Never token_hash. */
const SHARE_COLUMNS = 'id,user_id,deck_id,label,created_at,expires_at,revoked_at,last_viewed_at'

export const createDecksRepository = (client: MemexSupabaseClient): DecksRepository => ({
  getAll: async (): Promise<Deck[]> => {
    try {
      return await selectAllPages((from, to, withCount) =>
        client
          .from('decks')
          .select(DECK_COLUMNS, withCount ? { count: 'exact' } : undefined)
          .order('id')
          .range(from, to),
      ) as Deck[]
    } catch (error) {
      if (isMissing(error, 'decks')) return []
      throw error
    }
  },

  create: async ({ id, name, space_id = null, position = null, layout = {}, query = null, color = null, created_at }: CreateDeckData): Promise<Deck> => {
    const user = await requireUser(client)
    const { data, error, status } = await client
      .from('decks')
      .insert({
        ...(id ? { id } : {}),
        ...(created_at ? { created_at, updated_at: created_at } : {}),
        user_id: user.id,
        name,
        space_id,
        position,
        layout,
        query,
        kind: deckKindFor(query),
        color,
      })
      .select(DECK_COLUMNS)
      .single()
    if (error) {
      // A retried save with the id it was first sent with: it's already there.
      if (id && isUniqueViolation(error)) {
        const { data: existing } = await client.from('decks').select(DECK_COLUMNS).eq('id', id).maybeSingle()
        if (existing) return existing as Deck
      }
      throw withStatus(error, status)
    }
    return data as Deck
  },

  update: async (id: string, updates: UpdateDeckData): Promise<Deck> => {
    // `kind` is derived: a rule makes it smart, no rule manual
    const values = updates.query === undefined ? updates : { ...updates, kind: deckKindFor(updates.query) }
    const { data, error, status } = await client.from('decks').update(values).eq('id', id).select(DECK_COLUMNS).single()
    if (error) throw withStatus(error, status)
    return data as Deck
  },

  delete: async (id: string): Promise<void> => {
    const { error, status } = await client.from('decks').delete().eq('id', id)
    if (error) throw withStatus(error, status)
  },
})

export const createDeckLinksRepository = (client: MemexSupabaseClient): DeckLinksRepository => ({
  getAll: async (): Promise<DeckLink[]> => {
    try {
      return await selectAllPages((from, to, withCount) =>
        client
          .from('deck_links')
          .select(DECK_LINK_COLUMNS, withCount ? { count: 'exact' } : undefined)
          .order('id')
          .range(from, to),
      ) as DeckLink[]
    } catch (error) {
      if (isMissing(error, 'deck_links')) return []
      throw error
    }
  },

  add: async (deckId, rows): Promise<void> => {
    if (!rows.length) return
    const user = await requireUser(client)
    const { error, status } = await client.from('deck_links').upsert(
      rows.map((row) => ({ ...(row.id ? { id: row.id } : {}), user_id: user.id, deck_id: deckId, link_id: row.link_id, position: row.position, hidden: row.hidden === true })),
      // Already in the deck: left as it is (a retried add changes nothing)
      { onConflict: 'deck_id,link_id', ignoreDuplicates: true },
    )
    if (error) throw withStatus(error, status)
  },

  remove: async (deckId, linkId): Promise<void> => {
    const { error, status } = await client.from('deck_links').delete().eq('deck_id', deckId).eq('link_id', linkId)
    if (error) throw withStatus(error, status)
  },

  reorder: async (deckId, moves): Promise<void> => {
    for (const move of moves) {
      const { error, status } = await client
        .from('deck_links')
        .update({ position: move.position, ...(move.hidden === undefined ? {} : { hidden: move.hidden }) })
        .eq('deck_id', deckId)
        .eq('link_id', move.link_id)
      if (error) throw withStatus(error, status)
    }
  },
})

export const createDeckSharesRepository = (client: MemexSupabaseClient): DeckSharesRepository => ({
  getAll: async (): Promise<DeckShare[]> => {
    const { data, error } = await client.from('deck_shares').select(SHARE_COLUMNS).order('created_at', { ascending: false })
    if (error) {
      if (isMissing(error, 'deck_shares')) return []
      throw error
    }
    return (data ?? []) as DeckShare[]
  },

  revoke: async (id: string): Promise<void> => {
    const { error, status } = await client
      .from('deck_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id)
      .is('revoked_at', null)
    if (error) throw withStatus(error, status)
  },
})
