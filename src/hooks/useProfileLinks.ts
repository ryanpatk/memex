import { useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { repository } from '../data/repository'
import { linkSaves } from '../data/linkSaves'
import { withPendingMembership } from '../data/createLinkSaves'
import { usePendingLinks } from './useLinks'
import { shareRows } from '../utils/shareRows'
import { ProfileLinkMembership } from '@memex/core'
import { errorMeta, type MutationHookOptions } from '../utils/mutationErrors'

export const profileLinkKeys = {
  all: ['profile-links'] as const,
  lists: () => [...profileLinkKeys.all, 'list'] as const,
  list: (filters: Record<string, unknown>) => [...profileLinkKeys.lists(), { filters }] as const,
  byProfile: (profileId: string) => [...profileLinkKeys.lists(), { profileId }] as const,
  membership: () => [...profileLinkKeys.lists(), 'membership'] as const,
}

export const profileLinksApi = repository.spaceLinks

export const useProfileLinks = (profileId: string) => {
  return useQuery({
    queryKey: profileLinkKeys.byProfile(profileId),
    queryFn: () => profileLinksApi.getBySpace(profileId),
    enabled: !!profileId,
  })
}

const shareMembership = shareRows<ProfileLinkMembership>((row) => `${row.profile_id} ${row.link_id}`)

/** Which spaces hold which links, counting links still being saved. */
export const useProfileLinkMembership = () => {
  const pending = usePendingLinks()
  return useQuery({
    queryKey: profileLinkKeys.membership(),
    queryFn: () => linkSaves.fetchMembership(() => profileLinksApi.listMembership()),
    select: useCallback((rows: ProfileLinkMembership[]) => withPendingMembership(rows, pending), [pending]),
    structuralSharing: shareMembership,
  })
}

export const useAddLinksToProfile = (options?: MutationHookOptions) => {
  const queryClient = useQueryClient()

  return useMutation({
    meta: errorMeta(options),
    mutationFn: ({ profileId, linkIds }: { profileId: string; linkIds: string[] }) =>
      profileLinksApi.addLinks(profileId, linkIds),
    // Settled: a failed add refetches too (see useAddTasksToProfile)
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: profileLinkKeys.byProfile(variables.profileId) })
      queryClient.invalidateQueries({ queryKey: profileLinkKeys.membership() })
    },
  })
}

export const useSetProfileLinkSuperFavorite = (options?: MutationHookOptions) => {
  const queryClient = useQueryClient()

  return useMutation({
    meta: errorMeta(options),
    mutationFn: ({
      profileId,
      linkId,
      isSuperFavorite,
      pinPosition,
    }: {
      profileId: string
      linkId: string
      isSuperFavorite: boolean
      /** The pin's place among the space's pins; left out, unchanged. */
      pinPosition?: number | null
    }) => profileLinksApi.setSuperFavorite(profileId, linkId, isSuperFavorite, pinPosition),
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: profileLinkKeys.membership() })
      const previous = queryClient.getQueryData<ProfileLinkMembership[]>(
        profileLinkKeys.membership(),
      )
      queryClient.setQueryData<ProfileLinkMembership[]>(
        profileLinkKeys.membership(),
        (rows) =>
          (rows ?? []).map((row) =>
            row.profile_id === variables.profileId && row.link_id === variables.linkId
              ? {
                  ...row,
                  is_super_favorite: variables.isSuperFavorite,
                  ...(variables.pinPosition !== undefined ? { pin_position: variables.pinPosition } : {}),
                }
              : row,
          ),
      )
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(profileLinkKeys.membership(), context.previous)
      }
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: profileLinkKeys.byProfile(variables.profileId) })
      queryClient.invalidateQueries({ queryKey: profileLinkKeys.membership() })
    },
  })
}

export const useRemoveLinkFromProfile = (options?: MutationHookOptions) => {
  const queryClient = useQueryClient()

  return useMutation({
    meta: errorMeta(options),
    mutationFn: ({ profileId, linkId }: { profileId: string; linkId: string }) =>
      profileLinksApi.removeLink(profileId, linkId),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: profileLinkKeys.byProfile(variables.profileId) })
      queryClient.invalidateQueries({ queryKey: profileLinkKeys.membership() })
    },
  })
}
