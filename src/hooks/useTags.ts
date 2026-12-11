import { useQuery } from '@tanstack/react-query'
import { repository } from '../data/repository'

export const tagKeys = {
  all: ['tags'] as const,
  lists: () => [...tagKeys.all, 'list'] as const,
}

/** Every tag (hidden in the app today; only filters in old links use them). */
export const useTags = () => {
  return useQuery({
    queryKey: tagKeys.lists(),
    queryFn: repository.tags.getAll,
  })
}
