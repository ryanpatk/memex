import { repository } from '../data/repository'
import { useRows } from './useRows'
import type { ProfileLinkMembership } from '@memex/core'

/** Which spaces hold which links, and the pins in each. */
export const useProfileLinkMembership = () =>
  useRows<ProfileLinkMembership>('spaceLinks', repository.spaceLinks.listMembership)
