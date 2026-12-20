import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { patchLinkRows, type LinkWithTag } from '@memex/core'
import { changes } from '../data/changes'
import { CACHE_KEYS } from '../data/cacheKeys'
import { fetchLinks, isLinkFill } from '../data/linkSaves'
import { syncLinksNow } from '../data/linkSync'
import { pendingPreviewCandidates, pollPendingPreviews, PENDING_PREVIEW_POLL_MS } from '../data/pendingPreviews'
import { queryClient } from '../data/queryClient'
import { repository } from '../data/repository'
import { useRows } from './useRows'

/** A link this visit is saving or changing: its own fill brings the preview (docs/instant-save.md). */
const isLocalLink = (id: string) => isLinkFill(id) || changes.stateOf('links', id) !== undefined

/** Re-reads only the waiting rows and puts them in place: never the whole list (data/pendingPreviews.ts). */
const pollPreviews = () =>
  pollPendingPreviews<LinkWithTag>({
    rows: () => queryClient.getQueryData<LinkWithTag[]>(CACHE_KEYS.links),
    isLocal: isLocalLink,
    readRows: (ids) => repository.links.getByIds(ids),
    patch: (fresh) => queryClient.setQueryData<LinkWithTag[]>(CACHE_KEYS.links, (rows) => (rows ? patchLinkRows(rows, fresh) : rows)),
  })

/**
 * Previews still `pending` from another client (Shortcut, share sheet,
 * extension) are re-read by id every few seconds, for two minutes at most.
 * Named by the rows waiting, so a new one starts the poll again; shared by
 * every component that shows links (one query).
 */
const usePendingPreviewPoll = (rows: readonly LinkWithTag[] | undefined) => {
  const waiting = useMemo(() => pendingPreviewCandidates(rows, Date.now(), isLocalLink).join(','), [rows])
  useQuery({
    queryKey: ['link-previews', 'pending', waiting],
    queryFn: pollPreviews,
    enabled: waiting !== '',
    refetchInterval: (query) => (query.state.data === 0 ? false : PENDING_PREVIEW_POLL_MS),
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
  })
}

/**
 * Every link, with the ones still being saved on top. New ones: data/linkSaves.ts.
 * Changes: data/writes.ts. Read through data/linkSync.ts: this device's copy,
 * then only what changed since.
 */
export const useAllLinks = () => {
  const query = useRows<LinkWithTag>('links', () => fetchLinks(syncLinksNow))
  usePendingPreviewPoll(query.data)
  return query
}
