import type { Link } from './types'

const marker = 'to-read'
type Membership = Pick<Link, 'lists'>

export const isToRead = ({ lists }: Membership) => lists?.includes(marker) ?? false

/** Preserve capture provenance, including labels from newer clients. */
export function readingLists({ lists = [] }: Membership, queued: boolean) {
  const other = lists.filter(name => name !== marker)
  return queued ? [...other, marker] : other
}
