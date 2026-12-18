import type { AgentToken, DeckShare } from '@memex/core'
import { repository } from './repository'
import { MEMEX_API_URL } from './apiUrl'

/**
 * memex-api, for what the web app asks of it with the session: creating MCP
 * agent tokens (`POST /agent-tokens`, api/src/agentTokens.ts) and deck share
 * links (`POST /deck-shares`). The Worker checks
 * the signed-in session with Supabase Auth, generates the token, stores only
 * its hash and returns the plaintext once; nothing here keeps it.
 * `VITE_MEMEX_API_URL` overrides the production URL (e.g. `wrangler dev`).
 */
export { MEMEX_API_URL }

/** The hosted MCP endpoint agents connect to (docs/mcp.md). */
export const MCP_ENDPOINT = `${MEMEX_API_URL}/mcp`

export interface NewAgentToken {
  name: string
  scope: AgentToken['scope']
  /** null: never expires. */
  expiresInDays: number | null
}

export async function createAgentToken(input: NewAgentToken): Promise<{ token: string; agentToken: AgentToken }> {
  const session = await repository.auth.getSession()
  if (!session) throw new Error('Sign in again to create a token.')
  let res: Response
  try {
    res = await fetch(`${MEMEX_API_URL}/agent-tokens`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ name: input.name, scope: input.scope, expires_in_days: input.expiresInDays }),
    })
  } catch {
    throw new Error('Couldn’t reach memex-api. Check your connection and try again.')
  }
  const json = (await res.json().catch(() => null)) as
    | { success: true; data: { token: string; agent_token: AgentToken } }
    | { success: false; error?: string }
    | null
  if (!res.ok || !json || !json.success) {
    throw new Error((json && !json.success && json.error) || 'HyperGarden couldn’t create the token.')
  }
  return { token: json.data.token, agentToken: json.data.agent_token }
}

export interface NewDeckShare {
  deckId: string
  label: string | null
  /** 7, 30 or 90; null never expires. */
  expiresInDays: number | null
}

/**
 * A private read-only share link for a deck (`POST /deck-shares`,
 * api/src/deckShares.ts, docs/decks.md → Share links). memex-api checks the
 * session, generates the token, stores only its hash and returns it once.
 */
export async function createDeckShare(input: NewDeckShare): Promise<{ token: string; share: DeckShare }> {
  const session = await repository.auth.getSession()
  if (!session) throw new Error('Sign in again to make a share link.')
  let res: Response
  try {
    res = await fetch(`${MEMEX_API_URL}/deck-shares`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ deckId: input.deckId, label: input.label, expiresInDays: input.expiresInDays }),
    })
  } catch {
    throw new Error('Couldn’t reach memex-api. Check your connection and try again.')
  }
  const json = (await res.json().catch(() => null)) as
    | { success: true; data: { token: string; share: DeckShare } }
    | { success: false; error?: string }
    | null
  if (!res.ok || !json || !json.success) {
    throw new Error((json && !json.success && json.error) || 'HyperGarden couldn’t make the share link.')
  }
  return { token: json.data.token, share: json.data.share }
}
