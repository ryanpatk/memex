import { repository } from '../data/repository'
import { useRows } from './useRows'
import type { TaskWithTags } from '@memex/core'

export const useAllTasks = () => useRows<TaskWithTags>('tasks', repository.tasks.getAll)
