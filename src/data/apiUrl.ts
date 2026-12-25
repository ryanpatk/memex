const text = (value: string | boolean | undefined) => (typeof value === 'string' ? value.trim() : '')

/**
 * memex-api's address. Its own module, with no imports, so the public share
 * page (/d/:token) can reach memex-api without loading the signed-in app's
 * repository or session. `VITE_MEMEX_API_URL` overrides it (e.g. `wrangler
 * dev`). A build on the Go backend (VITE_API_BACKEND=go) asks memexd, which
 * serves the same routes, so a staging preview never makes tokens or share
 * links in production.
 */
export const memexApiUrl = (env: Partial<Record<string, string | boolean>>): string =>
  (
    text(env.VITE_MEMEX_API_URL) ||
    (text(env.VITE_API_BACKEND) === 'go' && text(env.VITE_GO_API_URL)) ||
    'https://memex-api.joyfulsystems.workers.dev'
  ).replace(/\/$/, '')

export const MEMEX_API_URL = memexApiUrl(import.meta.env)

/**
 * A shared deck as anyone with its link sees it (`GET /share/decks/<token>`,
 * docs/decks.md → Share links): the JSON, or null when it isn't available
 * (every failure looks the same). No cookies, no referrer, nothing cached.
 */
export async function fetchPublicDeck(token: string, signal?: AbortSignal): Promise<unknown | null> {
  const res = await fetch(`${MEMEX_API_URL}/share/decks/${encodeURIComponent(token)}`, {
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (!res.ok) return null
  return res.json().catch(() => null)
}
