/*
 * The backend switch (VITE_API_BACKEND, VITE_GO_API_URL), end to end but for
 * the network: the real supabase-js client signs in against a stubbed
 * Supabase Auth, and what reaches the data server is what's checked. Every
 * token and address is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isTransientError } from '@memex/core';
import { InvalidEnvError, MissingEnvError, readApiBackend } from '../config';
import { createAppRepository } from './createAppRepository';

const SUPABASE = 'https://project.supabase.test';
const GO = 'https://memexd.example.test';
const supabaseEnv = { VITE_SUPABASE_URL: SUPABASE, VITE_SUPABASE_ANON_KEY: 'anon-key' };
const goEnv = { ...supabaseEnv, VITE_API_BACKEND: 'go', VITE_GO_API_URL: `${GO}/` };

interface Call {
  method: string;
  url: URL;
  authorization: string | null;
}

/** Supabase Auth and the data servers, answering from memory. */
const network = { calls: [] as Call[], issued: 0, authDown: false };
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const fakeFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = init?.method ?? 'GET';
  network.calls.push({ method, url, authorization: new Headers(init?.headers).get('Authorization') });
  if (url.pathname === '/auth/v1/token') {
    if (network.authDown) throw new TypeError('Failed to fetch');
    const n = ++network.issued;
    return answer({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, token_type: 'bearer', expires_in: 3600, user: { id: 'user-a', email: 'a@example.test' } });
  }
  if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
  return url.origin === GO ? answer({ items: [] }) : answer([]);
};

const dataCalls = () => network.calls.filter((call) => !call.url.pathname.startsWith('/auth/'));
const credentials = { email: 'a@example.test', password: 'made-up' };

beforeEach(() => {
  // supabase-js logs a refresh it couldn't make
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(network, { calls: [], issued: 0, authDown: false });
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fakeFetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const open = (env: Record<string, string>) => {
  const { repository, configError } = createAppRepository({ fixtures: undefined, env });
  expect(configError).toBeNull();
  // The timer that refreshes in the background: off, so each test decides when
  repository.auth.setAutoRefresh(false);
  return repository;
};

/**
 * What a call comes to (its answer or its error), with the clock run on until
 * it does: supabase-js retries a refresh for up to 30 s, and one started in
 * the background goes first.
 */
const settled = async (call: Promise<unknown>): Promise<unknown> => {
  let result: { value: unknown } | undefined;
  const keep = (value: unknown) => void (result = { value });
  void call.then(keep, keep);
  for (let s = 0; s < 600 && !result; s++) await vi.advanceTimersByTimeAsync(1000);
  if (!result) throw new Error('still waiting after ten minutes');
  return result.value;
};

describe('the backend switch', () => {
  it.each([
    ['unset', {}],
    ['blank', { VITE_API_BACKEND: ' ' }],
    ['supabase', { VITE_API_BACKEND: 'supabase' }],
    ['only the address set', { VITE_GO_API_URL: GO }],
  ])('reads Supabase when %s', async (_name, extra) => {
    const repository = open({ ...supabaseEnv, ...extra });
    await repository.auth.signInWithPassword(credentials);
    await repository.notes.getAll();
    expect(dataCalls().length).toBeGreaterThan(0);
    expect(dataCalls().every((call) => call.url.origin === SUPABASE && call.url.pathname.startsWith('/rest/v1/'))).toBe(true);
  });

  it('reads memexd with the Supabase session’s token when VITE_API_BACKEND=go', async () => {
    const repository = open(goEnv);
    await repository.auth.signInWithPassword(credentials);
    await expect(repository.notes.getAll()).resolves.toEqual([]);
    expect(dataCalls().map((call) => [call.method, call.url.href, call.authorization])).toEqual([['GET', `${GO}/v1/notes`, 'Bearer access-1']]);
    // Sign-in itself stays Supabase's
    expect(network.calls[0].url.origin).toBe(SUPABASE);
  });

  it('sends the refreshed token once the first one runs out', async () => {
    const repository = open(goEnv);
    await repository.auth.signInWithPassword(credentials);
    await repository.notes.getAll();
    vi.setSystemTime(Date.now() + 3_600_000);
    await Promise.all([repository.notes.getAll(), repository.tasks.getAll()]);
    expect(dataCalls().map((call) => call.authorization)).toEqual(['Bearer access-1', 'Bearer access-2', 'Bearer access-2']);
    expect(network.issued).toBe(2);
  });

  it('fails as offline, not as signed out, when the refresh can’t reach Supabase', async () => {
    const repository = open(goEnv);
    await repository.auth.signInWithPassword(credentials);
    vi.setSystemTime(Date.now() + 3_600_000);
    network.authDown = true;
    expect(isTransientError(await settled(repository.notes.getAll()))).toBe(true);
    expect(dataCalls()).toEqual([]);
    // Back online, the same session carries on
    network.authDown = false;
    expect(await settled(repository.notes.getAll())).toEqual([]);
    expect(dataCalls().map((call) => call.authorization)).toEqual(['Bearer access-2']);
  });

  it('sends nothing once signed out, and the new session’s token after signing in again', async () => {
    const repository = open(goEnv);
    await expect(repository.notes.getAll()).rejects.toMatchObject({ status: 401 });
    await repository.auth.signInWithPassword(credentials);
    await repository.auth.signOut();
    await expect(repository.notes.getAll()).rejects.toMatchObject({ status: 401 });
    expect(dataCalls()).toEqual([]);
    await repository.auth.signInWithPassword(credentials);
    await repository.notes.getAll();
    expect(dataCalls().map((call) => call.authorization)).toEqual(['Bearer access-2']);
  });

  it('says VITE_GO_API_URL is missing instead of falling back to Supabase', () => {
    const { repository, configError } = createAppRepository({ fixtures: undefined, env: { ...supabaseEnv, VITE_API_BACKEND: 'go' } });
    expect(configError).toBeInstanceOf(MissingEnvError);
    expect(configError?.message).toBe('Missing VITE_GO_API_URL');
    expect(() => repository.links.getAll()).toThrow('Missing VITE_GO_API_URL');
    expect(network.calls).toEqual([]);
  });

  it('still needs Supabase’s settings, for sign-in', () => {
    const { configError } = createAppRepository({ fixtures: undefined, env: { VITE_API_BACKEND: 'go', VITE_GO_API_URL: GO } });
    expect(configError?.message).toBe('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY');
  });
});

describe('readApiBackend', () => {
  const go = (url: string) => readApiBackend({ VITE_API_BACKEND: 'go', VITE_GO_API_URL: url });

  it('takes https anywhere and http on this machine', () => {
    expect(go(' https://memexd.example.test/ ')).toEqual({ backend: 'go', url: GO });
    expect(go('http://localhost:8080')).toEqual({ backend: 'go', url: 'http://localhost:8080' });
    expect(go('http://127.0.0.1:8080/')).toEqual({ backend: 'go', url: 'http://127.0.0.1:8080' });
  });

  it.each(['memexd', 'http://memexd.example.test', 'ftp://memexd.example.test', 'https://memexd.example.test/v1', 'https://memexd.example.test/?a=1', 'https://user:pw@memexd.example.test'])(
    'refuses %s',
    (url) => {
      expect(() => go(url)).toThrow(InvalidEnvError);
    },
  );

  it('refuses a backend it doesn’t know', () => {
    expect(() => readApiBackend({ VITE_API_BACKEND: 'golang' })).toThrow('VITE_API_BACKEND must be “go” or “supabase”');
  });
});
