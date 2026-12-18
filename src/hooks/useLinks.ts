import type { LinkWithTag } from '@memex/core'
import { changes } from '../data/changes'
import { fetchLinks, isLinkFill } from '../data/linkSaves'
import { pendingPreviewInterval } from '../data/pendingPreviews'
import { repository } from '../data/repository'
import { useRows } from './useRows'

/**
 * Every link, with the ones still being saved on top. New ones: data/linkSaves.ts.
 * Changes: data/writes.ts. A preview still `pending` from another client
 * (Shortcut, share sheet, extension) is re-read on a short bounded interval.
 * A link this visit is filling is not: that would read the list again.
 */
export const useAllLinks = () =>
  useRows<LinkWithTag>('links', () => fetchLinks(repository.links.getAll), {
    refetchInterval: (query) =>
      pendingPreviewInterval(query.state.data as LinkWithTag[] | undefined, Date.now(), (id) => isLinkFill(id) || changes.stateOf('links', id) !== undefined),
  })
