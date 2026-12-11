import { isTransientError } from '../errors'
import type { MemexSupabaseClient } from './client'

/**
 * The signed-in user, for writes that stamp `user_id`. Read from the session
 * this device already holds, so a save costs no extra round trip (row-level
 * security still checks every write); the auth server is asked only when
 * there's no session. When it can't be reached (offline), its own error is
 * thrown, so a caller can tell "try again later" from "signed out".
 */
export const requireUser = async (client: MemexSupabaseClient) => {
  const { data: held } = await client.auth.getSession()
  if (held.session?.user) return held.session.user
  const { data, error } = await client.auth.getUser()
  if (data?.user) return data.user
  if (error && isTransientError(error)) throw error
  throw new Error('User not authenticated')
}
