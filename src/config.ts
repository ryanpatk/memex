/*
 * The Supabase settings the real (non-fixture) app needs, read lazily: only
 * the Supabase repository asks for them, so fixture mode
 * (`VITE_MEMEX_FIXTURES=1`) runs without any env file. A missing value is
 * reported in the app (components/MissingEnv.tsx), not with a blocking alert.
 *
 * VITE_API_BACKEND=go with VITE_GO_API_URL points a staging or local build at
 * memexd, the Go backend (backend/README.md → The web app on memexd). Unset,
 * the app talks to Supabase as always.
 */

export const SUPABASE_ENV_KEYS = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'] as const;

type EnvLike = Partial<Record<string, string | boolean | undefined>>;

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export class MissingEnvError extends Error {
  readonly missing: string[];
  constructor(missing: string[]) {
    super(`Missing ${missing.join(' / ')}`);
    this.name = 'MissingEnvError';
    this.missing = missing;
  }
}

/** A setting that is there but can't be used. The message never repeats its value. */
export class InvalidEnvError extends Error {
  readonly key: string;
  constructor(key: string, problem: string) {
    super(`${key} ${problem}`);
    this.name = 'InvalidEnvError';
    this.key = key;
  }
}

const text = (value: string | boolean | undefined) => (typeof value === 'string' ? value.trim() : '');

/** The Supabase URL and anon key from `env`, or a MissingEnvError naming what's absent. */
export const readSupabaseConfig = (env: EnvLike): SupabaseConfig => {
  const missing = SUPABASE_ENV_KEYS.filter((key) => {
    const value = env[key];
    return typeof value !== 'string' || !value.trim();
  });
  if (missing.length) throw new MissingEnvError([...missing]);
  return { url: env.VITE_SUPABASE_URL as string, anonKey: env.VITE_SUPABASE_ANON_KEY as string };
};

export type ApiBackend = { backend: 'supabase' } | { backend: 'go'; url: string };

/**
 * Which backend holds the data: Supabase unless VITE_API_BACKEND=go. Anything
 * unclear is an error, never a quiet fall back to Supabase: a build meant for
 * staging must not end up writing to production.
 */
export const readApiBackend = (env: EnvLike): ApiBackend => {
  const backend = text(env.VITE_API_BACKEND);
  if (!backend || backend === 'supabase') return { backend: 'supabase' };
  if (backend !== 'go') throw new InvalidEnvError('VITE_API_BACKEND', 'must be “go” or “supabase” (or left out)');
  const given = text(env.VITE_GO_API_URL);
  if (!given) throw new MissingEnvError(['VITE_GO_API_URL']);
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new InvalidEnvError('VITE_GO_API_URL', 'is not a URL');
  }
  // Every request carries the session's token: never in the clear, except to this machine
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new InvalidEnvError('VITE_GO_API_URL', 'must start with https:// (http:// only for localhost)');
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new InvalidEnvError('VITE_GO_API_URL', 'must be only the server’s address, with no path (no /v1)');
  }
  return { backend: 'go', url: url.origin };
};
