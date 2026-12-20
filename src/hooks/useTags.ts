import { useQuery } from '@tanstack/react-query'
import { repository } from '../data/repository'
import { TAG_LIST_KEY } from '../data/cacheKeys'

export const tagKeys = {
  all: ['tags'] as const,
  lists: () => TAG_LIST_KEY,
}

/** Every tag (hidden in the app today; only filters in old links use them). */
export const useTags = () => {
  return useQuery({
    queryKey: tagKeys.lists(),
    queryFn: repository.tags.getAll,
  })
}
