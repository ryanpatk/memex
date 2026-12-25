// Supabase adapter (see ../repository.ts): Supabase Auth behind AuthRepository.
// Same calls the web app made directly before 2026-11-01.
import { isTransientError } from '../errors'
import type { AuthRepository, AuthResult } from '../repository'
import type { MemexSupabaseClient } from './client'

/**
 * The signed-in user's access token for a backend that takes Supabase's
 * (createHttpRepository's `getAccessToken`), read on every call and never
 * kept: supabase-js hands back a refreshed one when it is about to expire,
 * and null once signed out. When the refresh can't reach Supabase the person
 * is still signed in, so that rejects with the passing error
 * (isTransientError) instead of answering null.
 */
export const createAccessTokenReader = (client: MemexSupabaseClient) => async (): Promise<string | null> => {
  const { data, error } = await client.auth.getSession()
  if (error && isTransientError(error)) throw error
  return data.session?.access_token ?? null
}

const result = (error: { message: string } | null): AuthResult => ({ error })

export const createAuthRepository = (client: MemexSupabaseClient): AuthRepository => ({
  getSession: async () => {
    const {
      data: { session },
    } = await client.auth.getSession()
    return session
  },

  onAuthStateChange: (listener) => {
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      listener(session)
    })
    return () => data.subscription.unsubscribe()
  },

  signInWithPassword: async ({ email, password }) => {
    const { error } = await client.auth.signInWithPassword({ email, password })
    return result(error)
  },

  signUp: async ({ email, password }) => {
    const { error } = await client.auth.signUp({ email, password })
    return result(error)
  },

  signInWithOAuth: async (provider, { redirectTo, skipBrowserRedirect }) => {
    const { data, error } = await client.auth.signInWithOAuth({
      provider,
      options: skipBrowserRedirect ? { redirectTo, skipBrowserRedirect } : { redirectTo },
    })
    return data?.url ? { error, url: data.url } : result(error)
  },

  exchangeCodeForSession: async (code) => {
    const { error } = await client.auth.exchangeCodeForSession(code)
    return result(error)
  },

  setAutoRefresh: (active) => {
    void (active ? client.auth.startAutoRefresh() : client.auth.stopAutoRefresh())
  },

  signOut: async () => {
    const { error } = await client.auth.signOut()
    return result(error)
  },
})
