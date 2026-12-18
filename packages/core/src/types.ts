// Domain types for memex's primitives (links, notes, tasks, jots, spaces,
// tags) and the Supabase schema they are stored in today. Spaces are still
// called profiles here, matching the database.

export interface Project {
  id: string
  user_id: string
  name: string
  description?: string
  is_starred: boolean
  created_at: string
  updated_at: string
  last_modified: string
}

export interface ProjectWithCounts extends Project {
  links: { count: number }[]
}

export interface Tag {
  id: string
  user_id: string
  name: string
  color: string
  created_at: string
  updated_at: string
}

export interface ApiToken {
  id: string
  user_id: string
  name: string
  token_hash: string
  created_at: string
  last_used_at: string | null
}

/**
 * An MCP agent token (`agent_tokens`), as the app lists it: never the hash.
 * Created only by memex-api (`POST /agent-tokens`), which shows the plaintext once.
 */
export interface AgentToken {
  id: string
  client_name: string
  scope: 'read' | 'read_write'
  created_at: string
  expires_at: string | null
  revoked_at: string | null
  last_used_at: string | null
}

/**
 * An agent's request to change an existing item (`inbox_proposals`), shown
 * in the Inbox until the user applies or rejects it. `changes.text` is the
 * note body, task detail or link description; for `append` it is the text
 * to add at the end of the note.
 */
export interface InboxProposal {
  id: string
  user_id: string
  token_id: string | null
  client_name: string
  kind: 'file' | 'edit' | 'append'
  item_type: 'link' | 'note' | 'task'
  item_id: string
  space_id: string | null
  changes: { title?: string; text?: string; due_date?: string | null; done?: boolean }
  reason: string | null
  base_updated_at: string | null
  status: 'pending' | 'applied' | 'rejected'
  decided_at: string | null
  created_at: string
}

export interface LinkTag {
  id: string
  link_id: string
  tag_id: string
  created_at: string
}

export interface LinkTagWithTag extends LinkTag {
  tag?: Tag
}

export interface Link {
  id: string
  project_id: string
  user_id: string
  url: string
  title?: string
  description?: string
  favicon_url?: string
  preview_image_url?: string
  tag_id?: string
  /** Pinned to the top bar outside any space (a global pin). */
  is_super_favorite?: boolean
  /** The global pin's place (1 first); null when unpinned or not yet placed (migration 20261118120000). */
  pin_position?: number | null
  /**
   * Platform the link came from: 'x' · 'pinterest' · 'youtube' · 'web' (set by
   * memex-api since 2026-11-01). Older captures hold a legacy tag ('extension',
   * 'x:bookmark', 'pinterest:save'; read it with parseSourceTag); null = saved in the app.
   */
  source?: string | null
  /** The platform's own id (post / pin / video id); with source, the dedupe key. */
  source_id?: string | null
  /** Which of your lists on the source held it: 'bookmarked' · 'saved' · 'liked'. */
  lists?: string[]
  /** How it arrived: 'app' · 'extension' · 'resync' · 'share' · 'api' · 'agent'; null = before 2026-11-01. */
  captured_by?: string | null
  /** Client name, e.g. 'memex-extension/0.3.0'. */
  captured_client?: string | null
  /** Normalized URL (normalizeUrlKey), the dedupe fallback; null on older rows. */
  url_key?: string | null
  /**
   * What the link says (Milestone B1, linkContent.ts): an X post's text (up to
   * 4,000 characters) or the start of a page's readable text (1,500). Fetched
   * once in the background; null until then and on rows saved before B1.
   * Never the person's own note: that is `description`.
   */
  excerpt?: string | null
  /** Small JSON about the excerpt: author, pictures, quoted post, which source answered, tries. Read it with parseContentMeta. */
  content_meta?: unknown
  /** 'pending' · 'done' · 'failed' · 'skipped'; null = never fetched. */
  content_status?: 'pending' | 'done' | 'failed' | 'skipped' | null
  content_fetched_at?: string | null
  /**
   * When this link was added to To-Read (docs/to-read.md). NULL means it is
   * not on the list. Absent on a database that hasn't had the migration yet:
   * readers treat that the same as NULL.
   */
  to_read_at?: string | null
  /** When it was marked read. NULL means unread. Kept as history after it leaves the list. */
  read_at?: string | null
  created_at: string
  updated_at: string
  order_index: number
}

/**
 * Client only, never stored: a row made here that isn't on the server yet.
 * `saving`: on its way. `retrying`: a try failed (offline) and it will be
 * tried again. `failed`: the server refused it; it needs Retry or Remove.
 */
export type SaveState = 'saving' | 'retrying' | 'failed'

export interface LinkWithTag extends Link {
  save_state?: SaveState
  tag?: Tag
  link_tags?: LinkTagWithTag[]
  tags?: Tag[]
  project?: {
    id: string
    name: string
  }
}

export interface Note {
  id: string
  user_id: string
  title?: string
  body: string
  order_index: number
  /** 'agent' when an MCP agent wrote it (with the token's client name); null = written in the app. */
  captured_by?: string | null
  captured_client?: string | null
  created_at: string
  updated_at: string
}

export interface NoteTag {
  id: string
  note_id: string
  tag_id: string
  created_at: string
}

export interface NoteTagWithTag extends NoteTag {
  tag?: Tag
}

export interface NoteWithTags extends Note {
  save_state?: SaveState
  note_tags?: NoteTagWithTag[]
  tags?: Tag[]
}

export interface Task {
  id: string
  user_id: string
  title: string
  detail?: string
  is_done: boolean
  due_date?: string
  order_index: number
  /** 'agent' when an MCP agent wrote it (with the token's client name); null = written in the app. */
  captured_by?: string | null
  captured_client?: string | null
  created_at: string
  updated_at: string
}

export interface TaskTag {
  id: string
  task_id: string
  tag_id: string
  created_at: string
}

export interface TaskTagWithTag extends TaskTag {
  tag?: Tag
}

export interface TaskWithTags extends Task {
  save_state?: SaveState
  task_tags?: TaskTagWithTag[]
  tags?: Tag[]
}

/** How many of each kind of item there are (exact, from count queries). */
export interface ItemCounts {
  links: number
  notes: number
  /** Every task, done or not. */
  tasks: number
  /** Tasks not done yet (the ones Cards shows; done ones live on Tasks). */
  openTasks: number
  /** Jots (self_messages). */
  jots: number
}

export interface Profile {
  id: string
  user_id: string
  name: string
  /**
   * A colour the user chose for the space (`#rrggbb`), or null/absent for an
   * automatic one. Additive column from migration
   * 20261116120000_add_space_color.sql; databases without it never return it.
   */
  color?: string | null
  /** The space's place in your order (1 first); null/absent sorts after, by created_at (migration 20261119120000). */
  position?: number | null
  /** Hidden from the space pill rows; still in More, Move to…, the drop tray and search. */
  hidden?: boolean
  created_at: string
  updated_at: string
}

/**
 * A saved Library view (CONTEXT.md: Saved view): a named set of filters with
 * a layout and sort. `definition` is JSON read forgivingly by
 * `parseViewDefinition` (stream/views.ts); `position` orders the tabs.
 */
export interface SavedView {
  id: string
  user_id: string
  name: string
  definition: Record<string, unknown>
  position: number
  created_at: string
  updated_at: string
}

export interface CreateSavedViewData {
  /** Chosen by the client, so a retried save returns the view already made. */
  id?: string
  name: string
  definition: Record<string, unknown>
  position?: number
}

export interface UpdateSavedViewData {
  name?: string
  definition?: Record<string, unknown>
  position?: number
}

/** What made a deck: by hand now; `session` and `smart` are reserved for later milestones. */
export type DeckKind = 'manual' | 'session' | 'smart'

/**
 * A deck (CONTEXT.md: Deck): an ordered set of links you open together as
 * tabs. Separate from spaces: `space_id` is an optional home space, and its
 * links can come from anywhere (migration 20261212120000_add_decks.sql).
 */
export interface Deck {
  save_state?: SaveState
  id: string
  user_id: string
  name: string
  /** Home space, or null (deleting the space clears it; the deck stays). */
  space_id: string | null
  /** Derived from `query` when written (a rule → `smart`); nothing reads it to decide behaviour. */
  kind: DeckKind
  /** The deck's rule (core `query.ts` → `serializeQuery`), or null for a hand-picked deck. */
  query?: unknown
  /** Its colour (`#rrggbb`, as `profiles.color`), or null: the space it came from, else neutral. */
  color?: string | null
  /** `{ density?, sort? }`, read forgivingly by `parseDeckLayout` (decks.ts). */
  layout: Record<string, unknown>
  /** Its place among your decks (1 first); null sorts after, by created_at. */
  position: number | null
  /** When its tabs were last opened. Setting it doesn't count as editing. */
  last_opened_at: string | null
  created_at: string
  updated_at: string
}

export interface CreateDeckData {
  /** Chosen by the client, so a retried save returns the deck already made. */
  id?: string
  name: string
  space_id?: string | null
  position?: number | null
  layout?: Record<string, unknown>
  query?: Record<string, unknown> | null
  color?: string | null
  created_at?: string
}

export interface UpdateDeckData {
  name?: string
  space_id?: string | null
  layout?: Record<string, unknown>
  /** The rule; null makes it a hand-picked deck. `kind` follows it. */
  query?: Record<string, unknown> | null
  kind?: DeckKind
  color?: string | null
  position?: number | null
  last_opened_at?: string | null
}

/** One link in one deck, at its place in the deck's order (1…n). */
export interface DeckLink {
  save_state?: SaveState
  id: string
  user_id: string
  deck_id: string
  link_id: string
  position: number
  /** A link the deck's rule matches that this deck leaves out. A hidden row is never shown, opened or shared. */
  hidden?: boolean
  /** Unused for now. */
  section?: string | null
  created_at: string
}

/**
 * A private read-only share link for a deck, as the app lists it. The token
 * is shown once when memex-api makes it; only its hash is stored, and the
 * app never reads the hash.
 */
export interface DeckShare {
  id: string
  user_id: string
  deck_id: string
  label: string | null
  created_at: string
  expires_at: string | null
  revoked_at: string | null
  last_viewed_at: string | null
}

/** One "Notes to Self" message. profile_id null = the Home (general) feed. */
export interface SelfMessage {
  save_state?: SaveState
  id: string
  user_id: string
  profile_id: string | null
  body: string
  legacy_id?: string | null
  /** 'agent' when an MCP agent wrote it (with the token's client name); null = written in the app. */
  captured_by?: string | null
  captured_client?: string | null
  created_at: string
  updated_at: string
}

export interface CreateSelfMessageData {
  /** A row id chosen by the client (a UUID). Saving again with the same id returns the row already saved, so a retried save never makes a second one. */
  id?: string
  /** When it was written, if earlier than when it reaches the server (a save that waited offline). ISO time; default now. */
  created_at?: string
  body: string
  profile_id: string | null
}

/** What can change on a jot: its text (edit in place) and where it lives (null = the Journal, unfiled). */
export interface UpdateSelfMessageData {
  body?: string
  profile_id?: string | null
}

export interface ProfileLink {
  id: string
  profile_id: string
  link_id: string
  order_index: number
  /** Pinned to the top bar while standing in this space (per-space super favorite). */
  is_super_favorite?: boolean
  /** That pin's place among the space's pins (1 first); null when unpinned or not yet placed. */
  pin_position?: number | null
  created_at: string
}

/** Lightweight profile ↔ link membership row used for filtering and counts. */
export interface ProfileLinkMembership {
  profile_id: string
  link_id: string
  is_super_favorite?: boolean
  pin_position?: number | null
}

export interface ProfileLinkWithLink extends ProfileLink {
  link?: LinkWithTag
}

export interface ProfileTask {
  id: string
  profile_id: string
  task_id: string
  order_index: number
  created_at: string
}

export interface ProfileNote {
  id: string
  profile_id: string
  note_id: string
  order_index: number
  created_at: string
}

// Form types for creating/updating entities
export interface CreateProjectData {
  name: string
  description?: string
  is_starred?: boolean
}

export interface UpdateProjectData {
  name?: string
  description?: string
  is_starred?: boolean
}

export interface CreateTagData {
  name: string
  color: string
}

export interface UpdateTagData {
  name?: string
  color?: string
}

export interface CreateProfileData {
  /** Chosen by the client, so a retried save returns the space already made. */
  id?: string
  name: string
  /** `#rrggbb`; omitted = automatic. Needs the `profiles.color` column. */
  color?: string | null
}

export interface UpdateProfileData {
  name?: string
  /** `#rrggbb`, or null to go back to automatic. Needs the `profiles.color` column. */
  color?: string | null
  /** Place in your order. Needs `profiles.position` (migration 20261119120000). */
  position?: number | null
  /** Hidden from the pill rows. Needs `profiles.hidden`. */
  hidden?: boolean
}

export interface CreateLinkData {
  /** Chosen by the client, so a retried save returns the row already saved instead of making a second one. */
  id?: string
  /** When it was saved; left out, the server's clock. A save that waited (offline) keeps its own time. */
  created_at?: string
  project_id?: string
  url: string
  source?: string | null
  source_id?: string | null
  lists?: string[]
  captured_by?: string | null
  captured_client?: string | null
  url_key?: string | null
  title?: string
  description?: string
  favicon_url?: string
  preview_image_url?: string
  tag_id?: string
  order_index?: number
  excerpt?: string | null
  content_meta?: unknown
  content_status?: 'pending' | 'done' | 'failed' | 'skipped' | null
  content_fetched_at?: string | null
  to_read_at?: string | null
  read_at?: string | null
}

export interface UpdateLinkData {
  project_id?: string
  url?: string
  /** Lists on the source that held it ('bookmarked' · 'saved' · 'liked'); capture merges new ones in. */
  lists?: string[]
  title?: string
  description?: string
  favicon_url?: string
  preview_image_url?: string
  tag_id?: string
  order_index?: number
  is_super_favorite?: boolean
  pin_position?: number | null
  excerpt?: string | null
  content_meta?: unknown
  content_status?: 'pending' | 'done' | 'failed' | 'skipped' | null
  content_fetched_at?: string | null
  /** ISO time, or null to take it off To-Read. Needs `links.to_read_at` (migration 20261217120000). */
  to_read_at?: string | null
  /** ISO time, or null to mark it unread again. Needs `links.read_at`. */
  read_at?: string | null
}

export interface CreateNoteData {
  /** A row id chosen by the client (a UUID). Saving again with the same id returns the row already saved, so a retried save never makes a second one. */
  id?: string
  /** When it was written, if earlier than when it reaches the server (a save that waited offline). ISO time; default now. */
  created_at?: string
  title?: string
  body?: string
  order_index?: number
}

export interface UpdateNoteData {
  title?: string | null
  body?: string
  order_index?: number
}

export interface CreateTaskData {
  /** A row id chosen by the client (a UUID). Saving again with the same id returns the row already saved, so a retried save never makes a second one. */
  id?: string
  /** When it was written, if earlier than when it reaches the server (a save that waited offline). ISO time; default now. */
  created_at?: string
  title: string
  detail?: string
  due_date?: string
  order_index?: number
}

export interface UpdateTaskData {
  title?: string
  detail?: string
  is_done?: boolean
  due_date?: string | null
  order_index?: number
}

// Supabase database schema type
export interface Database {
  public: {
    Tables: {
      projects: {
        Row: Project
        Insert: Omit<Project, 'id' | 'created_at' | 'updated_at' | 'last_modified'> & {
          id?: string
          created_at?: string
          updated_at?: string
          last_modified?: string
        }
        Update: Partial<Omit<Project, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'last_modified'>>
      }
      tags: {
        Row: Tag
        Insert: Omit<Tag, 'id' | 'created_at' | 'updated_at'> & {
          id?: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<Tag, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
      }
      link_tags: {
        Row: LinkTag
        Insert: Omit<LinkTag, 'id' | 'created_at'> & {
          id?: string
          created_at?: string
        }
        Update: Partial<Omit<LinkTag, 'id' | 'created_at'>>
      }
      links: {
        Row: Link
        Insert: Omit<Link, 'id' | 'created_at' | 'updated_at'> & {
          id?: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<Link, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
      }
      profiles: {
        Row: Profile
        Insert: Omit<Profile, 'id' | 'created_at' | 'updated_at'> & {
          id?: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<Profile, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
      }
      profile_links: {
        Row: ProfileLink
        Insert: Omit<ProfileLink, 'id' | 'created_at'> & {
          id?: string
          created_at?: string
        }
        Update: Partial<Omit<ProfileLink, 'id' | 'created_at'>>
      }
      notes: {
        Row: Note
        Insert: Omit<Note, 'id' | 'created_at' | 'updated_at'> & {
          id?: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<Note, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
      }
      note_tags: {
        Row: NoteTag
        Insert: Omit<NoteTag, 'id' | 'created_at'> & {
          id?: string
          created_at?: string
        }
        Update: Partial<Omit<NoteTag, 'id' | 'created_at'>>
      }
      profile_notes: {
        Row: ProfileNote
        Insert: Omit<ProfileNote, 'id' | 'created_at'> & {
          id?: string
          created_at?: string
        }
        Update: Partial<Omit<ProfileNote, 'id' | 'created_at'>>
      }
      tasks: {
        Row: Task
        Insert: Omit<Task, 'id' | 'created_at' | 'updated_at'> & {
          id?: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<Task, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
      }
      task_tags: {
        Row: TaskTag
        Insert: Omit<TaskTag, 'id' | 'created_at'> & {
          id?: string
          created_at?: string
        }
        Update: Partial<Omit<TaskTag, 'id' | 'created_at'>>
      }
      profile_tasks: {
        Row: ProfileTask
        Insert: Omit<ProfileTask, 'id' | 'created_at'> & {
          id?: string
          created_at?: string
        }
        Update: Partial<Omit<ProfileTask, 'id' | 'created_at'>>
      }
      self_messages: {
        Row: SelfMessage
        Insert: Omit<SelfMessage, 'id' | 'created_at' | 'updated_at'> & {
          id?: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<SelfMessage, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
      }
      api_tokens: {
        Row: ApiToken
        Insert: Omit<ApiToken, 'id' | 'created_at' | 'last_used_at'> & {
          id?: string
          created_at?: string
          last_used_at?: string | null
        }
        Update: Partial<Omit<ApiToken, 'id' | 'user_id' | 'created_at'>>
      }
      decks: {
        Row: Omit<Deck, 'save_state'>
        Insert: Omit<Deck, 'id' | 'created_at' | 'updated_at' | 'save_state' | 'kind' | 'layout' | 'position' | 'last_opened_at' | 'space_id' | 'query'> & {
          id?: string
          space_id?: string | null
          kind?: DeckKind
          layout?: Record<string, unknown>
          position?: number | null
          last_opened_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<Deck, 'id' | 'user_id' | 'created_at' | 'save_state'>>
      }
      deck_links: {
        Row: Omit<DeckLink, 'save_state'>
        Insert: Omit<DeckLink, 'id' | 'created_at' | 'save_state'> & { id?: string; created_at?: string }
        Update: Partial<Pick<DeckLink, 'position' | 'section'>>
      }
      deck_shares: {
        Row: DeckShare & { token_hash: string }
        Insert: Pick<DeckShare, 'user_id' | 'deck_id'> & { token_hash: string; label?: string | null; expires_at?: string | null }
        Update: Partial<Pick<DeckShare, 'revoked_at' | 'last_viewed_at' | 'label'>>
      }
      saved_views: {
        Row: SavedView
        Insert: Omit<SavedView, 'id' | 'created_at' | 'updated_at' | 'position'> & {
          id?: string
          position?: number
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Omit<SavedView, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
      }
    }
  }
}
