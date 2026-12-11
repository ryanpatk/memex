import { repository } from '../data/repository'
import { useRows } from './useRows'

/** Which spaces hold which notes. */
export const useProfileNoteMembership = () =>
  useRows<{ profile_id: string; note_id: string }>('spaceNotes', repository.spaceNotes.listMembership)
