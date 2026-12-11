import { useMemo } from 'react'
import { repository } from '../data/repository'
import { useRows } from './useRows'
import type { SelfMessage } from '@memex/core'

/** Every jot, oldest first. */
export const useAllSelfMessages = () => useRows<SelfMessage>('jots', repository.jots.getAll)

/** Jots in one place: a space id, or null for the Journal (unfiled). */
export const useSelfMessages = (profileId: string | null) => {
  const query = useAllSelfMessages()
  const messages = useMemo(
    () => (query.data ?? []).filter((m) => (m.profile_id ?? null) === profileId),
    [profileId, query.data],
  )
  return { ...query, messages }
}
