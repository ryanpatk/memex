import { repository } from '../data/repository'
import { useRows } from './useRows'
import type { SavedView } from '@memex/core'

/** Saved Library views (decision 15A, docs/library-views.md). */
export const useSavedViews = () => useRows<SavedView>('views', repository.views.getAll)
