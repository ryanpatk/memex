import { repository } from '../data/repository'
import { useRows } from './useRows'

/** Which spaces hold which tasks. */
export const useProfileTaskMembership = () =>
  useRows<{ profile_id: string; task_id: string }>('spaceTasks', repository.spaceTasks.listMembership)
