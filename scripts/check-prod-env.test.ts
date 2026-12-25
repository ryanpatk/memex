import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveProdEnv, validateBuiltBundle, validateProdEnv } from './check-prod-env.mjs';

const VALID_ENV = {
  VITE_SUPABASE_URL: 'https://example-proj.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example-anon-key',
};

const temps: string[] = [];
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('check-prod-env', () => {
  it('passes when production Supabase URL and anon key are valid', () => {
    expect(validateProdEnv(VALID_ENV)).toEqual([]);
  });

  it('refuses to deploy a build on the Go backend', () => {
    expect(validateProdEnv({ ...VALID_ENV, VITE_API_BACKEND: 'go' })).toEqual([expect.stringContaining('VITE_API_BACKEND')]);
    expect(validateProdEnv({ ...VALID_ENV, VITE_API_BACKEND: 'supabase' })).toEqual([]);
  });

  it('fails loudly when VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is missing', () => {
    expect(validateProdEnv({})).toHaveLength(2);
    expect(validateProdEnv({ VITE_SUPABASE_URL: VALID_ENV.VITE_SUPABASE_URL })).toEqual([
      expect.stringContaining('VITE_SUPABASE_ANON_KEY'),
    ]);
    expect(validateProdEnv({ VITE_SUPABASE_ANON_KEY: VALID_ENV.VITE_SUPABASE_ANON_KEY })).toEqual([
      expect.stringContaining('VITE_SUPABASE_URL'),
    ]);
  });

  it('rejects non-https or placeholder values', () => {
    expect(validateProdEnv({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_ANON_KEY: VALID_ENV.VITE_SUPABASE_ANON_KEY })).toHaveLength(1);
    expect(validateProdEnv({ VITE_SUPABASE_URL: 'https://your-project.supabase.co', VITE_SUPABASE_ANON_KEY: VALID_ENV.VITE_SUPABASE_ANON_KEY })).toHaveLength(1);
    expect(validateProdEnv({ VITE_SUPABASE_URL: VALID_ENV.VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY: 'short' })).toHaveLength(1);
  });

  it('exempts dev mode and fixture mode when explicitly allowed, but refuses fixtures on deploy', () => {
    expect(validateProdEnv({}, { mode: 'development' })).toEqual([]);
    expect(validateProdEnv({ VITE_MEMEX_FIXTURES: '1' }, { allowFixtures: true })).toEqual([]);
    expect(validateProdEnv({ VITE_MEMEX_FIXTURES: '1' })).toEqual([
      expect.stringContaining('VITE_MEMEX_FIXTURES'),
    ]);
  });

  it('loads .env and .env.production with process.env override', () => {
    const dir = mkdtempSync(join(tmpdir(), 'memex-env-'));
    temps.push(dir);
    writeFileSync(join(dir, '.env'), 'VITE_SUPABASE_URL=https://from-dotenv.supabase.co\nVITE_SUPABASE_ANON_KEY=aaaaaaaaaaaaaaaaaaaaaaaa\n');
    writeFileSync(join(dir, '.env.production'), 'VITE_SCRAPER_URL=https://scraper.example.test\n');
    const loaded = resolveProdEnv(dir, {});
    expect(loaded.VITE_SUPABASE_URL).toBe('https://from-dotenv.supabase.co');
    expect(loaded.VITE_SUPABASE_ANON_KEY).toBe('aaaaaaaaaaaaaaaaaaaaaaaa');
    expect(loaded.VITE_SCRAPER_URL).toBe('https://scraper.example.test');
    const overridden = resolveProdEnv(dir, { VITE_SUPABASE_URL: 'https://override.supabase.co' });
    expect(overridden.VITE_SUPABASE_URL).toBe('https://override.supabase.co');
  });

  it('checks that the built JS bundle contains the configured Supabase host', () => {
    const dir = mkdtempSync(join(tmpdir(), 'memex-dist-'));
    temps.push(dir);
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log("no url here");');
    expect(validateBuiltBundle(dir, VALID_ENV)).toEqual([
      expect.stringContaining('example-proj.supabase.co'),
    ]);
    writeFileSync(join(dir, 'assets', 'index-abc.js'), 'const u = "https://example-proj.supabase.co";');
    expect(validateBuiltBundle(dir, VALID_ENV)).toEqual([]);
  });
});
