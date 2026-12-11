// Supabase adapter (see ../repository.ts). The queries are the web app's,
// moved here unchanged from src/hooks/*.ts on 2026-11-01.
import { getErrorMessage, isUniqueViolation, withStatus } from '../errors'
import type { TasksRepository } from '../repository'
import type { CreateTaskData, Task, TaskWithTags, UpdateTaskData } from '../types'
import type { MemexSupabaseClient } from './client'
import { requireUser } from './user'
import { selectAllPages } from './paging'

const isMissingRelationError = (error: unknown, relation: string) => {
  const message = getErrorMessage(error)
  return message.includes(relation) && message.includes('does not exist')
}

export const createTasksRepository = (client: MemexSupabaseClient): TasksRepository => {
  const tasksApi = {
    getAll: async (): Promise<TaskWithTags[]> => {
      try {
        // Every row, past the API's row cap (paging.ts)
        return await selectAllPages((from, to, withCount) =>
          client
            .from('tasks')
            .select(`
            *,
            task_tags:task_tags(tag:tags(*))
          `, withCount ? { count: 'exact' } : undefined)
            .order('order_index', { ascending: true }).order('id')
            .range(from, to),
        )
      } catch (error: unknown) {
        // Graceful degradation while the tasks migration hasn't been applied
        if (isMissingRelationError(error, 'tasks')) {
          return []
        }
        if (isMissingRelationError(error, 'task_tags')) {
          // Every row, past the API's row cap (paging.ts)
          return await selectAllPages((from, to, withCount) =>
            client
              .from('tasks')
              .select('*', withCount ? { count: 'exact' } : undefined)
              .order('order_index', { ascending: true }).order('id')
              .range(from, to),
          )
        }
        throw error
      }
    },

    create: async (taskData: CreateTaskData): Promise<Task> => {
      const user = await requireUser(client)

      // Place new tasks at the top of the order stack. A caller that knows the
      // order (it has the tasks in memory) saves the round trip.
      let orderIndex = taskData.order_index
      if (orderIndex === undefined) {
        const { data: first } = await client
          .from('tasks')
          .select('order_index')
          .order('order_index', { ascending: true })
          .limit(1)
        orderIndex = (first?.[0]?.order_index ?? 1) - 1
      }

      const { data, error, status } = await client
        .from('tasks')
        .insert({
          ...taskData,
          user_id: user.id,
          order_index: orderIndex,
        })
        .select()
        .single()

      if (error) {
        // A retried save with the id it was first sent with: it's already there.
        if (taskData.id && isUniqueViolation(error)) {
          const { data: existing } = await client.from('tasks').select('*').eq('id', taskData.id).maybeSingle()
          if (existing) return existing
        }
        throw withStatus(error, status)
      }
      return data
    },

    update: async (id: string, updates: UpdateTaskData): Promise<Task> => {
      const { data, error, status } = await client
        .from('tasks')
        .update(updates)
        .eq('id', id)
        .select()
        .single()

      if (error) throw withStatus(error, status)
      return data
    },

    delete: async (id: string): Promise<void> => {
      const { error, status } = await client
        .from('tasks')
        .delete()
        .eq('id', id)

      if (error) throw withStatus(error, status)
    },
  }

  const taskTagsApi = {
    setForTask: async (taskId: string, tagIds: string[]): Promise<void> => {
      const { error: deleteError } = await client
        .from('task_tags')
        .delete()
        .eq('task_id', taskId)

      if (deleteError) throw deleteError

      if (tagIds.length > 0) {
        const inserts = tagIds.map((tagId) => ({
          task_id: taskId,
          tag_id: tagId,
        }))

        const { error: insertError } = await client
          .from('task_tags')
          .insert(inserts)

        if (insertError) throw insertError
      }
    },
  }

  return {
    getAll: tasksApi.getAll,
    create: tasksApi.create,
    update: tasksApi.update,
    delete: tasksApi.delete,
    setTags: taskTagsApi.setForTask,
  }
}
