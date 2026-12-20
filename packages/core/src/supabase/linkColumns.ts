// The columns a link is read with: an explicit wire contract instead of
// `select('*')`. Every field of `Link` (types.ts) is here, because something
// reads each one: cards and search (title, description, url, excerpt,
// content_meta for a post's author and quoted post), To-Read (to_read_at,
// read_at), pins (is_super_favorite, pin_position), provenance and dedupe
// (source, source_id, lists, captured_by, captured_client, url_key), deck
// rules (all of the above through the shared matcher), saves (order_index).
//
// Left out: the `project:projects(id, name)` join the old select carried on
// every row. Nothing reads it; at 23,000 links it was over a megabyte a load.
import { getErrorMessage } from '../errors'

export const LINK_COLUMNS = [
  'id',
  'project_id',
  'user_id',
  'url',
  'title',
  'description',
  'favicon_url',
  'preview_image_url',
  'tag_id',
  'is_super_favorite',
  'pin_position',
  'source',
  'source_id',
  'lists',
  'captured_by',
  'captured_client',
  'url_key',
  'excerpt',
  'content_meta',
  'content_status',
  'content_fetched_at',
  'to_read_at',
  'read_at',
  'created_at',
  'updated_at',
  'order_index',
] as const

export type LinkColumn = (typeof LINK_COLUMNS)[number]

/**
 * Columns a database may not have yet, each added by a migration after the
 * first schema. Asked for by name, a missing one fails the whole read, where
 * `*` used to just leave it out; so when the server says one doesn't exist it
 * is dropped from the select and the read is tried again (`to_read_at` and
 * `read_at` are not applied to production as of 2026-12-19).
 */
export const OPTIONAL_LINK_COLUMNS: readonly LinkColumn[] = [
  'tag_id',
  'is_super_favorite',
  'pin_position',
  'source',
  'source_id',
  'lists',
  'captured_by',
  'captured_client',
  'url_key',
  'excerpt',
  'content_meta',
  'content_status',
  'content_fetched_at',
  'to_read_at',
  'read_at',
]

/**
 * The select for link rows: the columns this database has, the legacy single
 * tag (when `tag_id` exists) and the tags through `link_tags` (when that
 * table exists). Tags stay `*`: a handful of small rows, and the `tags`
 * table predates the migrations in this repo, so its columns aren't pinned
 * down here (naming one it lacks would fail every read).
 */
export const linkSelect = (missing: ReadonlySet<string> = new Set(), withLinkTags = true): string => {
  const parts: string[] = LINK_COLUMNS.filter((column) => !missing.has(column))
  if (!missing.has('tag_id')) parts.push('tag:tags(*)')
  if (withLinkTags) parts.push('link_tags:link_tags(*, tag:tags(*))')
  return parts.join(', ')
}

/**
 * The optional columns an error says don't exist. Postgres says `column
 * links.to_read_at does not exist` (42703); PostgREST's schema cache says
 * `Could not find the 'to_read_at' column of 'links'`. Anything else: none.
 */
export const missingLinkColumns = (error: unknown): LinkColumn[] => {
  const message = getErrorMessage(error)
  if (!/does not exist|could not find/i.test(message)) return []
  return OPTIONAL_LINK_COLUMNS.filter((column) => new RegExp(`(^|[^a-z_])${column}([^a-z_]|$)`).test(message))
}

/** A table (or a relationship to it) this database doesn't have yet. */
export const isMissingTable = (error: unknown, table: string): boolean => {
  const message = getErrorMessage(error)
  if (!message.includes(table)) return false
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  return /does not exist|could not find|schema cache/i.test(message) || code === '42P01' || code === 'PGRST205' || code === 'PGRST200'
}
