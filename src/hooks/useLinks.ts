import { useCallback, useSyncExternalStore } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { repository } from '../data/repository'
import { linkSaves } from '../data/linkSaves'
import { withPendingLinks } from '../data/createLinkSaves'
import { useAppStore } from '../store'
import { LinkWithTag, UpdateLinkData } from '@memex/core'
import { shareRows } from '../utils/shareRows'
import { errorMeta, type MutationHookOptions } from '../utils/mutationErrors'

// Query keys
export const linkKeys = {
  all: ['links'] as const,
  lists: () => [...linkKeys.all, 'list'] as const,
  list: (filters: Record<string, unknown>) => [...linkKeys.lists(), { filters }] as const,
  details: () => [...linkKeys.all, 'detail'] as const,
  detail: (id: string) => [...linkKeys.details(), id] as const,
  byProject: (projectId: string) => [...linkKeys.lists(), { projectId }] as const,
}

// Links data access (the Repository). New links are saved through
// data/linkSaves.ts, which puts the card on screen before anything is sent.
export const linksApi = repository.links

const shareLinks = shareRows<LinkWithTag>((link) => link.id)

/** Links saved here that aren't on the server yet. */
export const usePendingLinks = () => useSyncExternalStore(linkSaves.subscribe, linkSaves.pending)

// Custom hooks
export const useProjectLinks = (projectId: string) => {
  return useQuery({
    queryKey: linkKeys.byProject(projectId),
    queryFn: () => linksApi.getByProject(projectId),
    enabled: !!projectId,
  })
}

/** Every link, with the ones still being saved on top (they carry `save_state`). */
export const useAllLinks = () => {
  const pending = usePendingLinks()
  return useQuery({
    queryKey: linkKeys.lists(),
    queryFn: () => linkSaves.fetchLinks(linksApi.getAll),
    select: useCallback((links: LinkWithTag[]) => withPendingLinks(links, pending), [pending]),
    structuralSharing: shareLinks,
  })
}

export const useProjectsLinks = (projectIds: string[]) => {
  return useQuery({
    queryKey: [...linkKeys.lists(), { projectIds }],
    queryFn: () => linksApi.getByProjects(projectIds),
  })
}

export const useLink = (id: string) => {
  return useQuery({
    queryKey: linkKeys.detail(id),
    queryFn: () => linksApi.getById(id),
    enabled: !!id,
  })
}

export const useUpdateLink = (options?: MutationHookOptions) => {
  const queryClient = useQueryClient()
  const updateLink = useAppStore(state => state.updateLink)

  return useMutation({
    meta: errorMeta(options),
    mutationFn: ({ id, updates }: { id: string; updates: UpdateLinkData; oldProjectId?: string }) =>
      linksApi.update(id, updates),
    onSuccess: (data, variables) => {
      linkSaves.forget(data.id)
      // Invalidate all link lists to refresh the UI
      queryClient.invalidateQueries({ queryKey: linkKeys.lists() })

      // Invalidate the new project's links
      if (data.project_id) {
        queryClient.invalidateQueries({ queryKey: linkKeys.byProject(data.project_id) })
      }

      // If project changed, also invalidate the old project's links
      if (variables.oldProjectId && variables.oldProjectId !== data.project_id) {
        queryClient.invalidateQueries({ queryKey: linkKeys.byProject(variables.oldProjectId) })
      }

      queryClient.invalidateQueries({ queryKey: linkKeys.detail(data.id) })
      updateLink(data.id, data)
    },
  })
}

export const useDeleteLink = () => {
  const queryClient = useQueryClient()
  const removeLink = useAppStore(state => state.removeLink)

  return useMutation({
    mutationFn: linksApi.delete,
    onSuccess: (_, id) => {
      linkSaves.forget(id)
      // We'll need to invalidate all project queries since we don't know which project this link belonged to
      queryClient.invalidateQueries({ queryKey: linkKeys.lists() })
      removeLink(id)
    },
  })
}

export const useReorderLinks = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: linksApi.reorder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: linkKeys.lists() })
    },
  })
}

export const useLinksByTag = (tagId: string) => {
  return useQuery({
    queryKey: [...linkKeys.lists(), { tagId }],
    queryFn: () => linksApi.getByTag(tagId),
    enabled: !!tagId,
  })
}
