import { repository } from '../data/repository'
import { useRows } from './useRows'
import type { Profile } from '@memex/core'

/** Every space, in your order. */
export const useProfiles = () => useRows<Profile>('spaces', repository.spaces.getAll)
