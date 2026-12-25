import type { Repository } from '@memex/core';
import { createHttpRepository } from '@memex/core/http';
import { createAccessTokenReader, createMemexClient, createSupabaseRepository } from '@memex/core/supabase';
import { bulkCountFor, createDemoData, createEmptyData, createMemoryRepository, createOneData, createWorstData, withBulkItems, withManyDecks } from '@memex/core/memory';
import { InvalidEnvError, MissingEnvError, readApiBackend, readSupabaseConfig } from '../config';

type EnvLike = Partial<Record<string, string | boolean | undefined>>;

export type AppRepositoryResult =
  | { repository: Repository; configError: null }
  | { repository: Repository; configError: MissingEnvError | InvalidEnvError };

/**
 * The app's Repository for a mode and an env (src/data/repository.ts passes
 * `import.meta.env`). Fixture mode never reads the Supabase settings. Real
 * mode reads Supabase, or memexd when VITE_API_BACKEND=go (sign-in stays
 * Supabase's either way). Real mode with settings missing or unusable returns `configError` and a repository whose
 * every call throws it; main.tsx shows the error instead of the app.
 */
export const createAppRepository = ({ fixtures, env }: { fixtures: string | undefined; env: EnvLike }): AppRepositoryResult => {
  if (fixtures) {
    // `large` / `large:<n>` pads the demo data with generated items for performance checks;
    // `worst`, `one` and `empty` are the break-it data (src/dev/)
    const bulk = bulkCountFor(fixtures);
    const data =
      fixtures === 'worst' ? createWorstData()
      : fixtures === 'one' ? createOneData()
      : fixtures === 'empty' ? createEmptyData()
      : fixtures === 'many-decks' ? withManyDecks(createDemoData(), 29)
      : bulk > 0 ? withBulkItems(createDemoData(), bulk)
      : createDemoData();
    // VITE_MEMEX_FIXTURE_PAGE_MS: links read in slow pages, to see a first load's progress (docs/scale-20k.md)
    const linkPageDelayMs = Number(env.VITE_MEMEX_FIXTURE_PAGE_MS) || 0;
    return { repository: createMemoryRepository(data, { signedOut: fixtures === 'signed-out', linkPageDelayMs }), configError: null };
  }
  try {
    const api = readApiBackend(env);
    const { url, anonKey } = readSupabaseConfig(env);
    const client = createMemexClient({ url, anonKey });
    const supabase = createSupabaseRepository(client);
    if (api.backend === 'supabase') return { repository: supabase, configError: null };
    return {
      repository: createHttpRepository({ baseUrl: api.url, auth: supabase.auth, getAccessToken: createAccessTokenReader(client) }),
      configError: null,
    };
  } catch (error) {
    if (!(error instanceof MissingEnvError || error instanceof InvalidEnvError)) throw error;
    // Hooks alias areas at import (`repository.links`), so only a call throws
    const unavailable: unknown = new Proxy(() => undefined, {
      get: () => unavailable,
      apply: () => {
        throw error;
      },
    });
    return { repository: unavailable as Repository, configError: error };
  }
};
