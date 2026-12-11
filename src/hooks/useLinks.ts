import { repository } from '../data/repository'
import { fetchLinks } from '../data/linkSaves'
import { useRows } from './useRows'
import type { LinkWithTag } from '@memex/core'

/** Every link, with the ones still being saved on top. New ones: data/linkSaves.ts. Changes: data/writes.ts. */
export const useAllLinks = () => useRows<LinkWithTag>('links', () => fetchLinks(repository.links.getAll))
