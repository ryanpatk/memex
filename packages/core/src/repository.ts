import type {
  ItemCounts,
  AgentToken,
  ApiToken,
  CreateLinkData,
  CreateNoteData,
  CreateProfileData,
  CreateProjectData,
  CreateSavedViewData,
  CreateSelfMessageData,
  CreateTagData,
  CreateTaskData,
  CreateDeckData,
  Deck,
  DeckLink,
  DeckShare,
  InboxProposal,
  Link,
  LinkWithTag,
  Note,
  NoteWithTags,
  Profile,
  ProfileLinkMembership,
  ProfileLinkWithLink,
  Project,
  ProjectWithCounts,
  SavedView,
  SelfMessage,
  Tag,
  Task,
  TaskWithTags,
  UpdateLinkData,
  UpdateNoteData,
  UpdateProfileData,
  UpdateSelfMessageData,
  UpdateProjectData,
  UpdateSavedViewData,
  UpdateTagData,
  UpdateTaskData,
  UpdateDeckData,
} from './types';

/*
 * The Repository: everything a memex client reads and writes, as one
 * interface (ROADMAP.md §3.1, Phase 2). Clients code against this, never
 * against a database client, so the backend can change underneath them.
 *
 * v1 has one adapter, `createSupabaseRepository` (`@memex/core/supabase`),
 * used by the web app and, per decision 20 (2026-11-01), by the Expo app
 * too: both talk to Supabase directly and rely on RLS for per-user access.
 * v2's vault backend (Phase 4) becomes a second adapter behind the same
 * interface.
 *
 * Every user-scoped read returns only the signed-in user's rows; creates
 * stamp the current user. Spaces are stored as `profiles` and jots as
 * `self_messages` today; the interface uses the domain words (CONTEXT.md).
 * Methods throw on failure unless noted.
 */

/** The signed-in user, as much of it as memex reads. */
export interface AuthUser {
  id: string;
  email?: string;
  user_metadata: {
    full_name?: string;
    name?: string;
    avatar_url?: string;
    [key: string]: unknown;
  };
}

export interface AuthSession {
  user: AuthUser;
  access_token: string;
  expires_at?: number;
}

/** Auth calls report failure as a message instead of throwing, so forms can show it. */
export type AuthResult = { error: { message: string } | null };

export type OAuthProvider = 'github';

/** Starting OAuth: on native, `url` is the provider page to open in an auth browser session. */
export type OAuthStartResult = AuthResult & { url?: string };

export interface AuthRepository {
  /** The stored session, or null when signed out. */
  getSession(): Promise<AuthSession | null>;
  /** Calls `listener` on every sign-in, sign-out and token refresh. Returns an unsubscribe function. */
  onAuthStateChange(listener: (session: AuthSession | null) => void): () => void;
  signInWithPassword(credentials: { email: string; password: string }): Promise<AuthResult>;
  signUp(credentials: { email: string; password: string }): Promise<AuthResult>;
  /**
   * Starts an OAuth redirect; on web the page navigates away. Native apps pass
   * `skipBrowserRedirect: true`, open the returned `url` in an auth browser
   * session, then hand the `code` from the redirect to `exchangeCodeForSession`
   * (needs a client created with `flowType: 'pkce'`).
   */
  signInWithOAuth(
    provider: OAuthProvider,
    options: { redirectTo: string; skipBrowserRedirect?: boolean },
  ): Promise<OAuthStartResult>;
  /** Finishes a PKCE OAuth sign-in with the `code` from the redirect URL. */
  exchangeCodeForSession(code: string): Promise<AuthResult>;
  /**
   * Native apps pause token refresh while backgrounded and resume it in the
   * foreground (browsers handle this themselves). No-op where unsupported.
   */
  setAutoRefresh(active: boolean): void;
  signOut(): Promise<AuthResult>;
}

/** How far a long read has got (supabase/paging.ts): rows in, and the total once known. */
export interface LinkReadProgress {
  loaded: number;
  total: number | null;
}

export interface LinkReadOptions {
  /** Called as pages arrive, for an honest “Loading 6,000 of 23,694…”. */
  onProgress?: (progress: LinkReadProgress) => void;
}

/**
 * What changed in the links since a moment (linkSync.ts). `watermark` is the
 * newest server time seen in the answer (a row's `updated_at` or a
 * tombstone's `deleted_at`), the next `since`; null when nothing came back.
 * `supported: false` means this database can't say what was deleted
 * (migration 20261219120000 not applied yet): read everything instead.
 */
export type LinkDelta =
  | { supported: true; upserts: LinkWithTag[]; deletedIds: string[]; watermark: string | null }
  | { supported: false; reason: 'no-tombstones' };

export interface LinksRepository {
  /** Every link, newest first (created_at, then id), with tags. Pages in parallel past the row cap. */
  getAll(options?: LinkReadOptions): Promise<LinkWithTag[]>;
  getById(id: string): Promise<LinkWithTag | null>;
  /** These links (any order; missing ids are left out), for re-reading a few rows without the whole list. */
  getByIds(ids: readonly string[]): Promise<LinkWithTag[]>;
  /**
   * Links changed (`changed_at >= since`: the server's time on every insert and
   * update, never a client's updated_at) and deleted (`deleted_at >= since`)
   * since an ISO time. Unsupported until migration 20261219120000.
   */
  getDelta(since: string, options?: LinkReadOptions): Promise<LinkDelta>;
  /** Links carrying the legacy single tag, in manual order. */
  getByTag(tagId: string): Promise<LinkWithTag[]>;
  /** Legacy (pre-spaces) project views, in manual order. */
  getByProject(projectId: string): Promise<LinkWithTag[]>;
  /** Legacy: links in any of these projects; every link when the list is empty. */
  getByProjects(projectIds: string[]): Promise<LinkWithTag[]>;
  /** Saves a link at the top of its project's order (the hidden "Library" project by default). */
  create(data: CreateLinkData): Promise<Link>;
  /**
   * Saves many links at once (an import): every row carries its own `id`, so
   * sending a batch again saves nothing twice. Not for ordinary saves, which
   * go one at a time through the change log.
   */
  createMany(rows: (CreateLinkData & { id: string })[]): Promise<void>;
  update(id: string, updates: UpdateLinkData): Promise<Link>;
  delete(id: string): Promise<void>;
  reorder(links: { id: string; order_index: number }[]): Promise<void>;
  /** Replaces the link's tags; the first also becomes its legacy single tag. */
  setTags(linkId: string, tagIds: string[]): Promise<void>;
}

export interface NotesRepository {
  /** Every note, most recently edited first. Empty if notes aren't migrated yet. */
  getAll(): Promise<NoteWithTags[]>;
  create(data: CreateNoteData): Promise<Note>;
  update(id: string, updates: UpdateNoteData): Promise<Note>;
  delete(id: string): Promise<void>;
  setTags(noteId: string, tagIds: string[]): Promise<void>;
}

export interface TasksRepository {
  /** Every task in manual order. Empty if tasks aren't migrated yet. */
  getAll(): Promise<TaskWithTags[]>;
  /** Saves a task at the top of the order. */
  create(data: CreateTaskData): Promise<Task>;
  update(id: string, updates: UpdateTaskData): Promise<Task>;
  delete(id: string): Promise<void>;
  setTags(taskId: string, tagIds: string[]): Promise<void>;
}

export interface TagsRepository {
  /** Every tag by name. */
  getAll(): Promise<Tag[]>;
  getById(id: string): Promise<Tag | null>;
  create(data: CreateTagData): Promise<Tag>;
  update(id: string, updates: UpdateTagData): Promise<Tag>;
  /** Deletes the tag after detaching it from every link. */
  delete(id: string): Promise<void>;
  /** How many links carry it as their legacy single tag. */
  getUsageCount(tagId: string): Promise<number>;
}

export interface SpacesRepository {
  /** Every space, oldest first. */
  getAll(): Promise<Profile[]>;
  getById(id: string): Promise<Profile | null>;
  create(data: CreateProfileData): Promise<Profile>;
  update(id: string, updates: UpdateProfileData): Promise<Profile>;
  delete(id: string): Promise<void>;
}

export interface JotsRepository {
  /** Every jot, oldest first. Scope (Home or a space) is applied by the caller. */
  getAll(): Promise<SelfMessage[]>;
  create(data: CreateSelfMessageData): Promise<SelfMessage>;
  /**
   * Edit a jot's text or move it: `profile_id` set to a space files it there,
   * null takes it out to the Journal. Fields left out stay as they are.
   * Resolves to the updated row.
   */
  update(id: string, updates: UpdateSelfMessageData): Promise<SelfMessage>;
  delete(id: string): Promise<void>;
}

/** Which links are filed in which spaces, plus per-space pins. */
export interface SpaceLinksRepository {
  listMembership(): Promise<ProfileLinkMembership[]>;
  /**
   * Pin or unpin a link in one space's top bar. `pinPosition` sets its place
   * among the space's pins (null clears it); left out, the place is unchanged.
   * Reordering a space's pins calls this with `isSuperFavorite` true.
   */
  setSuperFavorite(spaceId: string, linkId: string, isSuperFavorite: boolean, pinPosition?: number | null): Promise<void>;
  /** One space's links with their link rows, in the space's order. */
  getBySpace(spaceId: string): Promise<ProfileLinkWithLink[]>;
  /** Files links in a space, after its existing ones; already-filed ids are skipped. */
  addLinks(spaceId: string, linkIds: string[]): Promise<void>;
  removeLink(spaceId: string, linkId: string): Promise<void>;
}

export interface SpaceNotesRepository {
  listMembership(): Promise<{ profile_id: string; note_id: string }[]>;
  addNotes(spaceId: string, noteIds: string[]): Promise<void>;
  removeNote(spaceId: string, noteId: string): Promise<void>;
}

export interface SpaceTasksRepository {
  listMembership(): Promise<{ profile_id: string; task_id: string }[]>;
  addTasks(spaceId: string, taskIds: string[]): Promise<void>;
  removeTask(spaceId: string, taskId: string): Promise<void>;
}

/** Access tokens for memex-api (extension, MCP). Only the hash is ever stored. */
export interface ApiTokensRepository {
  /** Newest first. */
  getAll(): Promise<ApiToken[]>;
  create(data: { name: string; token_hash: string }): Promise<ApiToken>;
  delete(id: string): Promise<void>;
}

/**
 * MCP agent tokens (`agent_tokens`, docs/mcp.md). The app lists and revokes
 * them; creating one goes through memex-api (`POST /agent-tokens`), which
 * generates the token server-side and shows it once. Extension tokens
 * (`apiTokens`) are separate and untouched by anything here.
 */
export interface AgentTokensRepository {
  /** Every agent token, newest first, never the hash. Empty if the table isn't there yet. */
  getAll(): Promise<AgentToken[]>;
  /** Revoke one token; memex-api refuses it on its next request. */
  revoke(id: string): Promise<void>;
  /** The kill switch: revoke every agent token that isn't revoked yet. Returns how many. */
  revokeAll(): Promise<number>;
}

/**
 * Inbox proposals from agents (`inbox_proposals`): changes to existing items
 * waiting for the user. Applying one is `applyProposal` (@memex/core/agent),
 * which writes through the other Repository areas and then calls `decide`.
 */
export interface ProposalsRepository {
  /** Pending proposals, oldest first. Empty if the table isn't there yet. */
  getPending(): Promise<InboxProposal[]>;
  /** Record the decision on a pending proposal; the row stays. */
  decide(id: string, status: 'applied' | 'rejected'): Promise<void>;
}

/**
 * Saved Library views (decision 15A): named filters with a layout and sort.
 * The built-in tabs (Everything, Unfiled, From X…) live in code, not here.
 */
export interface SavedViewsRepository {
  /** Every saved view, in tab order (position, then oldest first). Empty if the table isn't there yet. */
  getAll(): Promise<SavedView[]>;
  create(data: CreateSavedViewData): Promise<SavedView>;
  update(id: string, updates: UpdateSavedViewData): Promise<SavedView>;
  delete(id: string): Promise<void>;
}

/**
 * Decks (docs/decks.md): ordered sets of links opened together as tabs.
 * Writes go through the change log like everything else; ids are chosen by
 * the client, so a retried create returns the deck already made.
 */
export interface DecksRepository {
  /** Every deck, in your order (position, then oldest first). Empty if the table isn't there yet. */
  getAll(): Promise<Deck[]>;
  create(data: CreateDeckData): Promise<Deck>;
  /** Rename, re-home, change the rule, colour, layout or place; `last_opened_at` alone doesn't count as an edit. */
  update(id: string, updates: UpdateDeckData): Promise<Deck>;
  /** Its links and shares go with it; the links themselves stay. */
  delete(id: string): Promise<void>;
}

/** The links in each deck, at their places (1…n per deck). */
export interface DeckLinksRepository {
  /** Every deck link of yours, by deck then place. Empty if the table isn't there yet. */
  getAll(): Promise<DeckLink[]>;
  /** Put links in a deck at the given places (or, with `hidden`, leave a rule's match out of it); a row already there is left as it is. */
  add(deckId: string, rows: { id?: string; link_id: string; position: number; hidden?: boolean }[]): Promise<void>;
  remove(deckId: string, linkId: string): Promise<void>;
  /** Move links to new places (only the rows that changed); `hidden` set changes that too. */
  reorder(deckId: string, moves: { link_id: string; position: number; hidden?: boolean }[]): Promise<void>;
}

/**
 * Private read-only share links. Making one goes through memex-api
 * (`POST /deck-shares`), which generates the token and shows it once; the app
 * lists and revokes them here through RLS, so revoking works even when
 * memex-api is down. The hash is never read.
 */
export interface DeckSharesRepository {
  /** Every share of yours, newest first, never the hash. Empty if the table isn't there yet. */
  getAll(): Promise<DeckShare[]>;
  /** Stop a share working; the row stays (revoked_at is set). */
  revoke(id: string): Promise<void>;
}

/** Legacy pre-spaces projects (original PRD); slated for retirement. */
export interface ProjectsRepository {
  getAll(): Promise<ProjectWithCounts[]>;
  getById(id: string): Promise<Project | null>;
  create(data: CreateProjectData): Promise<Project>;
  update(id: string, updates: UpdateProjectData): Promise<Project>;
  delete(id: string): Promise<void>;
}

/**
 * Exact totals from the database (count queries, no rows), so a total is
 * right however many rows a list managed to load (stream/cardsCount.ts).
 */
export interface CountsRepository {
  get(): Promise<ItemCounts>;
}

export interface Repository {
  auth: AuthRepository;
  counts: CountsRepository;
  links: LinksRepository;
  notes: NotesRepository;
  tasks: TasksRepository;
  tags: TagsRepository;
  spaces: SpacesRepository;
  jots: JotsRepository;
  spaceLinks: SpaceLinksRepository;
  spaceNotes: SpaceNotesRepository;
  spaceTasks: SpaceTasksRepository;
  apiTokens: ApiTokensRepository;
  agentTokens: AgentTokensRepository;
  proposals: ProposalsRepository;
  views: SavedViewsRepository;
  decks: DecksRepository;
  deckLinks: DeckLinksRepository;
  deckShares: DeckSharesRepository;
  projects: ProjectsRepository;
}
