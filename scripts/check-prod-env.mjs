#!/usr/bin/env node
/* eslint-env node */
/*
 * Guards `npm run deploy` against building and uploading a web bundle that is
 * missing its production Supabase configuration (for example, when deploying
 * from a fresh git worktree that doesn't carry the gitignored `.env`).
 *
 *   node scripts/check-prod-env.mjs --pre    # before `npm run build`
 *   node scripts/check-prod-env.mjs --post   # after `npm run build` (checks dist/assets/*.js)
 *
 * Fixture or dev mode (`--allow-fixtures`) is exempt for non-deploy checks;
 * deploy refuses fixture mode and refuses missing or placeholder env vars.
 * Never prints any secret or env value.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER_RE = /your[-_]?project|example\.com|placeholder|changeme/i;
const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local'];
const TRACKED_KEYS = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_SCRAPER_URL', 'VITE_MEMEX_FIXTURES', 'VITE_API_BACKEND'];

function parseDotenv(source) {
  const out = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** Read Vite's production env layers plus processEnv (same precedence as `vite build`). */
export function resolveProdEnv(root, processEnv = process.env) {
  const merged = {};
  for (const name of ENV_FILES) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    Object.assign(merged, parseDotenv(readFileSync(path, 'utf8')));
  }
  for (const key of TRACKED_KEYS) {
    if (processEnv[key] !== undefined) merged[key] = processEnv[key];
  }
  return merged;
}

/** Validate production env vars. Returns a list of human-readable problems (empty = ok). */
export function validateProdEnv(env, { allowFixtures = false, mode = 'production' } = {}) {
  if (mode !== 'production') return [];
  if (env.VITE_MEMEX_FIXTURES) {
    return allowFixtures ? [] : ['VITE_MEMEX_FIXTURES is set; refusing to deploy a fixture build.'];
  }
  const problems = [];
  // The Go backend is for staging and local builds only (backend/README.md)
  if (!['', 'supabase'].includes((env.VITE_API_BACKEND ?? '').trim())) {
    problems.push('VITE_API_BACKEND is set; refusing to deploy a build that isn’t on Supabase.');
  }
  const rawUrl = (env.VITE_SUPABASE_URL ?? '').trim();
  if (!rawUrl) {
    problems.push('Missing VITE_SUPABASE_URL (check .env / .env.production in this checkout).');
  } else {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' || PLACEHOLDER_RE.test(parsed.hostname)) {
        problems.push('VITE_SUPABASE_URL must be a real https:// URL.');
      }
    } catch {
      problems.push('VITE_SUPABASE_URL is not a valid URL.');
    }
  }
  const rawKey = (env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!rawKey) {
    problems.push('Missing VITE_SUPABASE_ANON_KEY (check .env / .env.production in this checkout).');
  } else if (rawKey.length < 20 || PLACEHOLDER_RE.test(rawKey)) {
    problems.push('VITE_SUPABASE_ANON_KEY looks empty or like a placeholder.');
  }
  return problems;
}

/** Verify the built JS bundle under `distDir` actually carries the configured Supabase host. */
export function validateBuiltBundle(distDir, env) {
  const assetsDir = join(distDir, 'assets');
  if (!existsSync(assetsDir)) return [`Built assets folder not found: ${assetsDir}`];
  const jsFiles = readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
  if (!jsFiles.length) return [`No .js bundle found in ${assetsDir}`];
  const host = new URL(env.VITE_SUPABASE_URL.trim()).host;
  const bundle = jsFiles.map((file) => readFileSync(join(assetsDir, file), 'utf8')).join('\n');
  if (!bundle.includes(host)) {
    return [`Built JS bundle in ${assetsDir} does not contain the configured VITE_SUPABASE_URL host (${host}).`];
  }
  return [];
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const root = fileURLToPath(new URL('..', import.meta.url));
  const env = resolveProdEnv(root);
  const problems = validateProdEnv(env, { allowFixtures: args.has('--allow-fixtures') });
  if (!problems.length && args.has('--post')) {
    problems.push(...validateBuiltBundle(join(root, 'dist'), env));
  }
  if (problems.length) {
    console.error('Production env guard failed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  const host = env.VITE_SUPABASE_URL ? new URL(env.VITE_SUPABASE_URL.trim()).host : 'fixtures';
  console.log(`Production env ok (${args.has('--post') ? `bundle carries ${host}` : `target host ${host}`}).`);
}
