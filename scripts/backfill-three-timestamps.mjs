#!/usr/bin/env node
/*
 * Backfill the three timestamps on existing links (migration
 * 20261220120000_add_three_timestamps.sql; docs/extension-sync.md → Dates).
 * Kept out of supabase/migrations/ so it runs only when someone runs it.
 *
 *   node scripts/backfill-three-timestamps.mjs                 # dry run against production, read-only
 *   node scripts/backfill-three-timestamps.mjs --db-url URL    # dry run against another database (a local restore)
 *   node scripts/backfill-three-timestamps.mjs --apply \
 *     --backup ~/memex-backups/<stamp> --confirm <project-ref> # the real run: the owner's go-ahead only
 *   … --json                                                   # the raw counts as JSON
 *
 * What it writes, in one transaction (every rule only fills what is NULL or
 * moves what is provably wrong, so running it twice changes nothing):
 *
 *   hg_saved_at        = created_at, for every row (when it entered
 *                        HyperGarden), except a synced row (captured_by
 *                        resync) whose created_at is older than sync itself
 *                        (SYNC_START): that's a platform's date, so it gets
 *                        the time of its own sync run instead, read from the
 *                        nearest synced row (by order_index, which a run fills
 *                        in one block) that is dated at sync time.
 *   posted_at          = an X post's time, decoded from the Snowflake id in its
 *                        status URL ((id >> 22) + 1288834974657 ms), for every
 *                        X link; ids from before Snowflakes are left NULL.
 *   platform_saved_at  = created_at, for synced Pinterest pins whose
 *                        created_at is a whole second (Pinterest's own save
 *                        time; a run's fallback time carries milliseconds).
 *                        Never for X: X gives no bookmark time.
 *   created_at         = posted_at, for synced X bookmarks with no
 *                        platform_saved_at: both those dated at sync time and
 *                        those dated from X's sortIndex (an ordering key that
 *                        lags real time, not a bookmark time). Nothing else's
 *                        created_at moves; order_index is never touched.
 *
 * updated_at is left exactly as it is: the transaction turns off the trigger
 * that would set it to now (and the one that stamps the legacy projects
 * row), and turns them on again before it commits. changed_at moves on every
 * row it writes, so each device picks the change up in its next delta.
 *
 * The dry run reads only (BEGIN TRANSACTION READ ONLY), works before or after
 * the migration (it reads the new columns as NULL until they exist), and
 * prints counts only: no URL, title, id or anything else from a row.
 *
 * Needs Node and, for production, a Supabase CLI login (`npx supabase@2
 * login`); it links a throwaway workdir like scripts/backup-supabase.sh, so
 * the repo's own link state is untouched. --apply also needs the migration
 * applied, a backup folder from scripts/backup-supabase.sh made in the last
 * 6 hours whose SHA256SUMS check, and --confirm with the project ref.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF ?? 'zwgotlojioprtjvrxltc'; // memex (production)
const CLI = (process.env.SUPABASE_CLI ?? 'npx -y supabase@2').split(' ');
/** Extension sync (memex-api POST /api/capture/batch) first shipped on 2026-12-18; no synced row entered earlier. */
export const SYNC_START = '2026-12-18T00:00:00Z';
const BACKUP_MAX_AGE_MS = 6 * 60 * 60_000;

/** One status URL's post id: x.com, twitter.com, mobile., www., /i/web/status/. */
const X_STATUS_RE = String.raw`^https?://(?:www\.|mobile\.)?(?:x|twitter)\.com/(?:[^/?#]+|i/web)/status(?:es)?/([0-9]{1,20})(?:[/?#]|$)`;

/**
 * Each link with what it has and what the backfill would give it. Reads the
 * new columns through to_jsonb, so it runs before the migration too (NULL).
 */
export const PLAN_SQL = `
WITH base AS (
  SELECT l.id, l.source, l.captured_by, l.order_index, l.created_at, l.updated_at,
    (to_jsonb(l) ->> 'posted_at')::timestamptz AS posted_at,
    (to_jsonb(l) ->> 'platform_saved_at')::timestamptz AS platform_saved_at,
    (to_jsonb(l) ->> 'hg_saved_at')::timestamptz AS hg_saved_at,
    COALESCE(
      CASE WHEN l.source = 'x' AND l.source_id ~ '^[0-9]{1,20}$' THEN l.source_id END,
      substring(l.url FROM '${X_STATUS_RE}')
    ) AS x_id
  FROM public.links l
),
decoded AS (
  SELECT b.*,
    COALESCE(b.captured_by = 'resync' AND b.created_at < TIMESTAMPTZ '${SYNC_START}', false) AS platform_dated,
    CASE
      WHEN b.x_id IS NULL OR b.x_id::numeric < 100000000000 OR b.x_id::numeric >= 18446744073709551616 THEN NULL
      ELSE TIMESTAMPTZ '1970-01-01T00:00:00Z' + ((floor(b.x_id::numeric / 4194304) + 1288834974657)::text || ' milliseconds')::interval
    END AS x_posted
  FROM base b
),
-- Synced rows in order_index order: each run fills one block, and the rows of
-- a run dated at sync time say when that run was.
synced AS (
  SELECT d.id, d.order_index, d.created_at, NOT d.platform_dated AS anchor
  FROM decoded d WHERE d.captured_by = 'resync' AND d.order_index IS NOT NULL AND d.created_at IS NOT NULL
),
grouped AS (
  SELECT s.*,
    count(*) FILTER (WHERE s.anchor) OVER (ORDER BY s.order_index, s.id) AS below_group,
    count(*) FILTER (WHERE s.anchor) OVER (ORDER BY s.order_index DESC, s.id DESC) AS above_group
  FROM synced s
),
nearest AS (
  SELECT g.id, g.order_index,
    max(CASE WHEN g.anchor THEN g.order_index END) OVER (PARTITION BY g.below_group) AS below_oi,
    max(CASE WHEN g.anchor THEN g.created_at END) OVER (PARTITION BY g.below_group) AS below_at,
    max(CASE WHEN g.anchor THEN g.order_index END) OVER (PARTITION BY g.above_group) AS above_oi,
    max(CASE WHEN g.anchor THEN g.created_at END) OVER (PARTITION BY g.above_group) AS above_at
  FROM grouped g
),
run_time AS (
  SELECT n.id,
    CASE
      WHEN n.below_oi IS NULL THEN n.above_at
      WHEN n.above_oi IS NULL THEN n.below_at
      WHEN n.order_index - n.below_oi <= n.above_oi - n.order_index THEN n.below_at
      ELSE n.above_at
    END AS at
  FROM nearest n
),
planned AS (
  SELECT d.*,
    COALESCE(d.posted_at, d.x_posted) AS new_posted_at,
    COALESCE(d.platform_saved_at,
      CASE WHEN d.source = 'pinterest' AND d.captured_by = 'resync'
             AND d.created_at = date_trunc('second', d.created_at) AND d.created_at >= TIMESTAMPTZ '2010-01-01T00:00:00Z'
           THEN d.created_at END) AS new_platform_saved_at,
    COALESCE(d.hg_saved_at,
      CASE WHEN d.platform_dated THEN COALESCE(r.at, TIMESTAMPTZ '${SYNC_START}') ELSE d.created_at END) AS new_hg_saved_at,
    (d.platform_dated AND d.hg_saved_at IS NULL) AS hg_from_run,
    COALESCE(d.source = 'x' AND d.captured_by = 'resync' AND d.x_id IS NOT NULL, false) AS x_synced
  FROM decoded d LEFT JOIN run_time r ON r.id = d.id
)
SELECT p.*,
  CASE WHEN p.x_synced AND p.new_platform_saved_at IS NULL AND p.new_posted_at IS NOT NULL THEN p.new_posted_at ELSE p.created_at END AS new_created_at
FROM planned p`;

/** Counts only, over the plan: what would change, and what X's years would look like after. */
export const SUMMARY_SQL = `
WITH plan AS (${PLAN_SQL}),
x_links AS (SELECT * FROM plan WHERE x_id IS NOT NULL),
moved AS (SELECT * FROM plan WHERE new_created_at IS DISTINCT FROM created_at)
SELECT jsonb_build_object(
  'links', (SELECT count(*) FROM plan),
  'columns_exist', (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'links'
                     AND column_name IN ('posted_at', 'platform_saved_at', 'hg_saved_at')),
  'rows_written', (SELECT count(*) FROM plan WHERE new_hg_saved_at IS DISTINCT FROM hg_saved_at OR new_posted_at IS DISTINCT FROM posted_at
                     OR new_platform_saved_at IS DISTINCT FROM platform_saved_at OR new_created_at IS DISTINCT FROM created_at),
  'hg_saved_at', jsonb_build_object(
    'already_set', (SELECT count(*) FROM plan WHERE hg_saved_at IS NOT NULL),
    'set_from_created_at', (SELECT count(*) FROM plan WHERE hg_saved_at IS NULL AND NOT hg_from_run AND new_hg_saved_at IS NOT NULL),
    'set_from_sync_run', (SELECT count(*) FROM plan WHERE hg_from_run),
    'sync_run_days', (SELECT COALESCE(jsonb_object_agg(day, n), '{}') FROM (SELECT to_char(new_hg_saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS n FROM plan WHERE hg_from_run GROUP BY 1) t),
    'left_null', (SELECT count(*) FROM plan WHERE new_hg_saved_at IS NULL)
  ),
  'posted_at', jsonb_build_object(
    'already_set', (SELECT count(*) FROM plan WHERE posted_at IS NOT NULL),
    'set', (SELECT count(*) FROM plan WHERE posted_at IS NULL AND new_posted_at IS NOT NULL),
    'set_synced_x', (SELECT count(*) FROM plan WHERE posted_at IS NULL AND new_posted_at IS NOT NULL AND x_synced),
    'set_other_x', (SELECT count(*) FROM plan WHERE posted_at IS NULL AND new_posted_at IS NOT NULL AND NOT x_synced),
    'x_links', (SELECT count(*) FROM x_links),
    'x_links_without_snowflake', (SELECT count(*) FROM x_links WHERE new_posted_at IS NULL)
  ),
  'platform_saved_at', jsonb_build_object(
    'already_set', (SELECT count(*) FROM plan WHERE platform_saved_at IS NOT NULL),
    'set_pinterest', (SELECT count(*) FROM plan WHERE platform_saved_at IS NULL AND new_platform_saved_at IS NOT NULL),
    'pinterest_synced', (SELECT count(*) FROM plan WHERE source = 'pinterest' AND captured_by = 'resync'),
    'pinterest_synced_left_null', (SELECT count(*) FROM plan WHERE source = 'pinterest' AND captured_by = 'resync' AND new_platform_saved_at IS NULL),
    'set_on_x', (SELECT count(*) FROM plan WHERE x_id IS NOT NULL AND new_platform_saved_at IS NOT NULL)
  ),
  'created_at', jsonb_build_object(
    'x_synced', (SELECT count(*) FROM plan WHERE x_synced),
    'moved', (SELECT count(*) FROM moved),
    'moved_from_sync_time', (SELECT count(*) FROM moved WHERE created_at >= TIMESTAMPTZ '${SYNC_START}'),
    'moved_from_sync_time_days', (SELECT COALESCE(jsonb_object_agg(day, n), '{}') FROM (SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS n FROM moved WHERE created_at >= TIMESTAMPTZ '${SYNC_START}' GROUP BY 1) t),
    'moved_from_sortindex', (SELECT count(*) FROM moved WHERE created_at < TIMESTAMPTZ '${SYNC_START}'),
    'moved_from_sortindex_years', (SELECT COALESCE(jsonb_object_agg(yr, n), '{}') FROM (SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY') AS yr, count(*) AS n FROM moved WHERE created_at < TIMESTAMPTZ '${SYNC_START}' GROUP BY 1) t),
    'x_synced_kept_no_posted_at', (SELECT count(*) FROM plan WHERE x_synced AND new_posted_at IS NULL),
    'x_not_synced_kept', (SELECT count(*) FROM x_links WHERE NOT x_synced),
    'moved_later', (SELECT count(*) FROM moved WHERE new_created_at > created_at),
    'moved_not_x', (SELECT count(*) FROM moved WHERE NOT x_synced),
    'null_after', (SELECT count(*) FROM plan WHERE new_created_at IS NULL),
    'null_before', (SELECT count(*) FROM plan WHERE created_at IS NULL),
    'x_out_of_range_after', (SELECT count(*) FROM x_links WHERE new_created_at < TIMESTAMPTZ '2006-03-21T00:00:00Z' OR new_created_at > now() + interval '5 minutes'),
    'moved_keep_updated_at_equal_to_old_created_at', (SELECT count(*) FROM moved WHERE updated_at = created_at)
  ),
  'x_years_before', (SELECT COALESCE(jsonb_object_agg(yr, n), '{}') FROM (SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY') AS yr, count(*) AS n FROM x_links GROUP BY 1) t),
  'x_years_after', (SELECT COALESCE(jsonb_object_agg(yr, n), '{}') FROM (SELECT to_char(new_created_at AT TIME ZONE 'UTC', 'YYYY') AS yr, count(*) AS n FROM x_links GROUP BY 1) t),
  'x_synced_years_after', (SELECT COALESCE(jsonb_object_agg(yr, n), '{}') FROM (SELECT to_char(new_created_at AT TIME ZONE 'UTC', 'YYYY') AS yr, count(*) AS n FROM x_links WHERE x_synced GROUP BY 1) t),
  'not_x_created_at_changed', (SELECT count(*) FROM plan WHERE x_id IS NULL AND new_created_at IS DISTINCT FROM created_at)
) AS summary`;

export const DRY_RUN_SQL = `BEGIN TRANSACTION READ ONLY;
${SUMMARY_SQL};
ROLLBACK;
`;

/**
 * The real run. One transaction: the updated_at and project triggers off,
 * one UPDATE from the plan, checks that abort it all, the triggers back on.
 */
export const APPLY_SQL = `BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '300s';
DO $$ BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'links'
      AND column_name IN ('posted_at', 'platform_saved_at', 'hg_saved_at')) <> 3 THEN
    RAISE EXCEPTION 'migration 20261220120000 is not applied: links lacks the three timestamp columns';
  END IF;
END $$;
ALTER TABLE public.links DISABLE TRIGGER update_links_updated_at;
ALTER TABLE public.links DISABLE TRIGGER update_project_last_modified_on_links_change;
CREATE TEMP TABLE backfill_plan ON COMMIT DROP AS ${PLAN_SQL};
CREATE TEMP TABLE backfill_before ON COMMIT DROP AS
  SELECT count(*) AS links, count(*) FILTER (WHERE x_id IS NULL) AS not_x,
         count(*) FILTER (WHERE source IN ('pinterest', 'youtube')) AS pin_yt FROM backfill_plan;
UPDATE public.links l SET
  hg_saved_at = p.new_hg_saved_at,
  posted_at = p.new_posted_at,
  platform_saved_at = p.new_platform_saved_at,
  created_at = p.new_created_at
FROM backfill_plan p
WHERE l.id = p.id
  AND (l.hg_saved_at IS DISTINCT FROM p.new_hg_saved_at OR l.posted_at IS DISTINCT FROM p.new_posted_at
       OR l.platform_saved_at IS DISTINCT FROM p.new_platform_saved_at OR l.created_at IS DISTINCT FROM p.new_created_at);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.links l JOIN backfill_plan p ON p.id = l.id
             WHERE p.x_id IS NULL AND l.created_at IS DISTINCT FROM p.created_at) THEN
    RAISE EXCEPTION 'a link that is not an X post would change created_at';
  END IF;
  IF EXISTS (SELECT 1 FROM public.links l JOIN backfill_plan p ON p.id = l.id
             WHERE l.updated_at IS DISTINCT FROM p.updated_at OR l.order_index IS DISTINCT FROM p.order_index) THEN
    RAISE EXCEPTION 'updated_at or order_index would change';
  END IF;
  IF EXISTS (SELECT 1 FROM public.links l JOIN backfill_plan p ON p.id = l.id
             WHERE p.created_at IS NOT NULL AND l.created_at IS NULL) THEN
    RAISE EXCEPTION 'a created_at would become NULL';
  END IF;
  IF (SELECT count(*) FROM public.links) <> (SELECT links FROM backfill_before) THEN
    RAISE EXCEPTION 'the number of links changed';
  END IF;
END $$;
ALTER TABLE public.links ENABLE TRIGGER update_links_updated_at;
ALTER TABLE public.links ENABLE TRIGGER update_project_last_modified_on_links_change;
COMMIT;
`;

// ── running SQL ─────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const out = { apply: false, json: false, dbUrl: process.env.BACKFILL_DB_URL ?? null, backup: null, confirm: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--dry-run') out.apply = false;
    else if (a === '--json') out.json = true;
    else if (a === '--db-url') out.dbUrl = argv[++i];
    else if (a === '--backup') out.backup = argv[++i];
    else if (a === '--confirm') out.confirm = argv[++i];
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node scripts/backfill-three-timestamps.mjs [--db-url URL] [--json] [--apply --backup DIR --confirm PROJECT_REF]');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return out;
}

/**
 * Runs SQL and returns the `summary` it selected, if any; never prints a
 * connection string. Production goes through `supabase db query --linked`
 * (the Management API, which takes several statements at once); --db-url
 * through psql.
 */
function makeRunner(dbUrl) {
  let workdir = null;
  const linked = () => {
    if (!workdir) {
      workdir = mkdtempSync(join(tmpdir(), 'memex-backfill-'));
      mkdirSync(join(workdir, 'supabase'));
      copyFileSync(join(REPO_ROOT, 'supabase/config.toml'), join(workdir, 'supabase/config.toml'));
      execFileSync(CLI[0], [...CLI.slice(1), 'link', '--workdir', workdir, '--project-ref', PROJECT_REF], { stdio: ['ignore', 'ignore', 'pipe'] });
    }
    return ['--workdir', workdir, '--linked'];
  };
  const clean = (text) => text.replace(/postgres(?:ql)?:\/\/\S+/g, '<db-url>');
  return {
    run(sql) {
      const dir = mkdtempSync(join(tmpdir(), 'memex-backfill-sql-'));
      const file = join(dir, 'query.sql');
      writeFileSync(file, sql);
      try {
        if (dbUrl) {
          const stdout = execFileSync('psql', ['--no-psqlrc', '--quiet', '--tuples-only', '--no-align', '--set', 'ON_ERROR_STOP=1', '--file', file, '--dbname', dbUrl], {
            stdio: ['ignore', 'pipe', 'pipe'],
            maxBuffer: 16 * 1024 * 1024,
            env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' },
          });
          const line = stdout.toString().split('\n').reverse().find((l) => l.startsWith('{'));
          return line ? JSON.parse(line) : null;
        }
        const stdout = execFileSync(CLI[0], [...CLI.slice(1), 'db', 'query', ...linked(), '--output-format', 'json', '-f', file], {
          stdio: ['ignore', 'pipe', 'pipe'],
          maxBuffer: 16 * 1024 * 1024,
        });
        const text = stdout.toString();
        const json = JSON.parse(text.slice(text.indexOf('{')));
        if (json._tag === 'Error' || json.error) throw Object.assign(new Error('query failed'), { stdout: text });
        return json.rows?.[0]?.summary ?? null;
      } catch (err) {
        // The CLI answers an error as JSON on stdout; psql on stderr. Keep the message, never a connection string.
        const out = `${err.stdout ?? ''}\n${err.stderr ?? ''}`;
        let detail = out.trim().split('\n').slice(-3).join(' ') || String(err.message ?? err);
        try {
          const json = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
          detail = json.error?.message ?? json.message ?? detail;
        } catch {
          // not JSON: the last lines will do
        }
        throw new Error(`query failed: ${clean(detail)}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    close() {
      if (workdir) rmSync(workdir, { recursive: true, force: true });
    },
  };
}

function checkBackup(folder) {
  if (!folder) throw new Error('--apply needs --backup <folder from scripts/backup-supabase.sh>');
  const dir = resolve(folder.replace(/^~(?=\/)/, process.env.HOME ?? '~'));
  for (const f of ['schema.sql', 'data.sql', 'SHA256SUMS', 'row-counts.txt']) {
    if (!existsSync(join(dir, f))) throw new Error(`backup folder has no ${f}`);
  }
  if (Date.now() - statSync(join(dir, 'data.sql')).mtimeMs > BACKUP_MAX_AGE_MS) throw new Error('the backup is more than 6 hours old: take a new one');
  execFileSync('shasum', ['-a', '256', '-c', 'SHA256SUMS'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

// ── the report ──────────────────────────────────────────────────────────────

const n = (v) => Number(v ?? 0).toLocaleString('en-US');
const years = (obj) =>
  Object.entries(obj ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([y, c]) => `${y} ${n(c)}`)
    .join(' · ');

function report(s, { title }) {
  const c = s.created_at;
  const lines = [
    title,
    `  links: ${n(s.links)}; the migration's columns ${s.columns_exist === 3 ? 'exist' : 'do not exist yet (read as NULL)'}`,
    `  rows written: ${n(s.rows_written)} (each moves its changed_at, so devices re-read them in their next delta)`,
    '',
    `  hg_saved_at   set ${n(Number(s.hg_saved_at.set_from_created_at) + Number(s.hg_saved_at.set_from_sync_run))}: ${n(s.hg_saved_at.set_from_created_at)} from created_at,` +
      ` ${n(s.hg_saved_at.set_from_sync_run)} synced rows dated by a platform from their sync run (${Object.entries(s.hg_saved_at.sync_run_days ?? {}).map(([d, v]) => `${d} ${n(v)}`).join(', ') || 'none'});` +
      ` already set ${n(s.hg_saved_at.already_set)}; left NULL ${n(s.hg_saved_at.left_null)}`,
    `  posted_at     set ${n(s.posted_at.set)} (${n(s.posted_at.set_synced_x)} synced X bookmarks, ${n(s.posted_at.set_other_x)} other X links); already set ${n(s.posted_at.already_set)};` +
      ` X links ${n(s.posted_at.x_links)}, of which ${n(s.posted_at.x_links_without_snowflake)} have no Snowflake id (left NULL)`,
    `  platform_saved_at  set ${n(s.platform_saved_at.set_pinterest)} (synced Pinterest pins: ${n(s.platform_saved_at.pinterest_synced)}, left NULL ${n(s.platform_saved_at.pinterest_synced_left_null)});` +
      ` already set ${n(s.platform_saved_at.already_set)}; on X ${n(s.platform_saved_at.set_on_x)}`,
    '',
    `  created_at → posted_at on ${n(c.moved)} of ${n(c.x_synced)} synced X bookmarks:`,
    `    ${n(c.moved_from_sync_time)} dated at sync time (${Object.entries(c.moved_from_sync_time_days ?? {}).map(([d, v]) => `${d} ${n(v)}`).join(', ') || 'none'})`,
    `    ${n(c.moved_from_sortindex)} dated from X's sortIndex (${years(c.moved_from_sortindex_years) || 'none'})`,
    `    kept: ${n(c.x_synced_kept_no_posted_at)} synced with no Snowflake id; ${n(c.x_not_synced_kept)} X links saved live (their created_at is when they were saved)`,
    `    checks: ${n(c.moved_later)} moved later, ${n(c.moved_not_x)} not X, ${n(s.not_x_created_at_changed)} non-X links changed, ${n(c.null_after)} NULL after (${n(c.null_before)} before),` +
      ` ${n(c.x_out_of_range_after)} X dates outside 2006-03-21..now`,
    `    updated_at untouched: ${n(c.moved_keep_updated_at_equal_to_old_created_at)} of the moved rows have updated_at = their old created_at and keep it`,
    '',
    `  X links by year, before: ${years(s.x_years_before)}`,
    `  X links by year, after:  ${years(s.x_years_after)}`,
    `  synced X bookmarks, after: ${years(s.x_synced_years_after)}`,
  ];
  console.log(lines.join('\n'));
}

// ── main ────────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const target = args.dbUrl ? 'the database at --db-url' : `production (${PROJECT_REF})`;
  const runner = makeRunner(args.dbUrl);
  try {
    if (!args.apply) {
      const summary = runner.run(DRY_RUN_SQL);
      if (!summary) throw new Error('no summary came back');
      if (args.json) console.log(JSON.stringify(summary, null, 2));
      else report(summary, { title: `Dry run against ${target}: read-only, nothing written.` });
      return;
    }
    if (args.confirm !== (args.dbUrl ? 'local' : PROJECT_REF)) {
      throw new Error(`--apply needs --confirm ${args.dbUrl ? 'local' : PROJECT_REF}, and the owner's go-ahead`);
    }
    checkBackup(args.backup);
    report(runner.run(DRY_RUN_SQL), { title: `Before, ${target}:` });
    runner.run(APPLY_SQL);
    report(runner.run(DRY_RUN_SQL), { title: `\nApplied. Run again (it should find nothing left to write), ${target}:` });
  } finally {
    runner.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err.message ?? err);
    process.exit(1);
  });
}
