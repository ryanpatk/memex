#!/usr/bin/env node
/**
 * What does the readable-text pass cost, and what does its cap lose?
 * Local only: not part of CI, and the pages it reads are never committed.
 *
 *   node scraper/scripts/measure-extract.mjs fetch <dir>        # save the corpus (public pages) as HTML into <dir>
 *   node scraper/scripts/measure-extract.mjs run <dir> [--cap 20000] [--scan 500000] [--compare 200000] [--n 40]
 *
 * <dir> must be OUTSIDE the repository (a temp folder): third-party pages
 * don't belong in git, and the script refuses a folder inside the repo.
 *
 * How it measures. The scraper's real page read (src/page.ts) runs inside
 * a tiny Worker (scripts/measure-worker.ts) under `wrangler dev`, which is
 * workerd, the Workers runtime, on this machine. Each page's HTML is posted once and
 * parsed `n` times from memory in 16 KB chunks. CPU is the workerd
 * PROCESS's CPU time (user + system, from `ps`) across those `n` reads,
 * minus the same request with no reads, divided by `n`. That is the whole
 * process (parser, JS, GC, the runtime's own threads), so it leans high, and
 * a laptop core is not Cloudflare's: read it as a guide, and trust
 * `wrangler tail`'s cpuTime on the deployed Worker for the real number.
 * Wall time is the same loop timed from outside; it has no network in it.
 *
 * Needs `npm ci` in scraper/ (for wrangler).
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
// wrangler: `npm ci` in scraper/.
const require = createRequire(join(repo, 'scraper/package.json'));

/** Public pages of different shapes. [name, shape, url] */
const CORPUS = [
  ['long-novel', 'long article (one 800 KB page)', 'https://www.gutenberg.org/files/1342/1342-h/1342-h.htm'],
  ['essay-table-layout', 'blog (old table layout, `<br>` not `<p>`)', 'https://paulgraham.com/greatwork.html'],
  ['blog-plain', 'blog (plain HTML)', 'https://danluu.com/web-bloat/'],
  ['blog-long', 'blog (long, modern)', 'https://overreacted.io/a-complete-guide-to-useeffect/'],
  ['blog-company', 'blog (company)', 'https://blog.cloudflare.com/workers-ai/'],
  ['wiki-short', 'wiki', 'https://en.wikipedia.org/wiki/Lime_plaster'],
  ['wiki-huge', 'wiki (very long)', 'https://en.wikipedia.org/wiki/World_War_II'],
  ['docs-mdn', 'docs page', 'https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement'],
  ['docs-python', 'docs page (long)', 'https://docs.python.org/3/library/asyncio-task.html'],
  ['docs-react', 'docs page', 'https://react.dev/learn'],
  ['docs-rust-book', 'docs page', 'https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html'],
  ['spec-css', 'spec (500 KB)', 'https://www.w3.org/TR/css-flexbox-1/'],
  ['spec-html-1.5mb', 'a page over 1.5 MB (cut at the byte limit)', 'https://html.spec.whatwg.org/'],
  ['spec-ecma-1.5mb', 'a page over 1.5 MB (cut at the byte limit)', 'https://262.ecma-international.org/15.0/'],
  ['news-front-bbc', 'news front page', 'https://www.bbc.com/news'],
  ['news-front-guardian', 'news front page', 'https://www.theguardian.com/international'],
  ['news-front-ap', 'news front page', 'https://apnews.com/'],
  ['news-tech', 'news front page', 'https://arstechnica.com/'],
  ['github-readme', 'GitHub README', 'https://github.com/cloudflare/workerd'],
  ['github-readme-2', 'GitHub README', 'https://github.com/facebook/react'],
  ['forum-hn', 'forum thread (table layout)', 'https://news.ycombinator.com/item?id=8863'],
  ['forum-stackoverflow', 'forum thread (Q&A)', 'https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array'],
  ['forum-discourse', 'forum thread', 'https://users.rust-lang.org/t/rust-2024-all-hands/117619'],
  ['product-ikea', 'product page', 'https://www.ikea.com/us/en/p/billy-bookcase-white-00263850/'],
  ['product-npm', 'product page (package)', 'https://www.npmjs.com/package/react'],
  ['product-apple', 'product / marketing page', 'https://www.apple.com/iphone/'],
  ['marketing-stripe', 'marketing page', 'https://stripe.com/'],
  ['marketing-linear', 'marketing page', 'https://linear.app/'],
  ['marketing-cloudflare', 'marketing page', 'https://www.cloudflare.com/'],
  ['marketing-rust', 'marketing page', 'https://www.rust-lang.org/'],
  ['shell-excalidraw', 'JS-only app shell', 'https://excalidraw.com/'],
  ['shell-diagrams', 'JS-only app shell', 'https://app.diagrams.net/'],
  ['shell-x', 'JS-only app shell', 'https://x.com/'],
  ['video-youtube', 'JS-heavy page (video)', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'],
];

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const MAX_SAVE = 3_000_000;

const outsideRepo = (dir) => {
  const rel = relative(repo, resolve(dir));
  if (!rel.startsWith('..')) {
    console.error(`Refusing ${dir}: the corpus must live outside the repository.`);
    process.exit(1);
  }
};

async function fetchCorpus(dir) {
  outsideRepo(dir);
  mkdirSync(dir, { recursive: true });
  const manifest = [];
  for (const [name, shape, url] of CORPUS) {
    const started = performance.now();
    try {
      const response = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      const type = response.headers.get('content-type') ?? '';
      const bytes = new Uint8Array(await response.arrayBuffer()).subarray(0, MAX_SAVE);
      const ms = Math.round(performance.now() - started);
      if (response.status !== 200 || !type.includes('html')) {
        console.log(`skip  ${name}: ${response.status} ${type}`);
        continue;
      }
      writeFileSync(join(dir, `${name}.html`), bytes);
      manifest.push({ name, shape, url, bytes: bytes.length, fetchMs: ms });
      console.log(`saved ${name}: ${bytes.length} bytes in ${ms} ms`);
    } catch (error) {
      console.log(`skip  ${name}: ${error.message}`);
    }
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\n${manifest.length} pages in ${dir}`);
}

const cpuMs = (pid) => {
  // macOS and Linux: cumulative CPU time of the process, [[dd-]hh:]mm:ss[.cc]
  const raw = execFileSync('ps', ['-o', 'time=', '-p', String(pid)], { encoding: 'utf8' }).trim();
  const [rest, days] = raw.includes('-') ? raw.split('-').reverse() : [raw, '0'];
  const parts = rest.split(':').map(Number);
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + part;
  return (seconds + Number(days) * 86400) * 1000;
};

const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
};
const fmt = (n) => (n < 10 ? n.toFixed(1) : String(Math.round(n)));

async function run(dir, options) {
  outsideRepo(dir);
  const manifest = existsSync(join(dir, 'manifest.json'))
    ? JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    : readdirSync(dir).filter((file) => file.endsWith('.html')).map((file) => ({ name: file.replace(/\.html$/, ''), shape: '', url: '' }));
  if (!manifest.length) throw new Error(`No pages in ${dir}: run "fetch" first.`);

  // The measurement Worker under `wrangler dev`: real workerd, on this machine.
  const port = 8900 + (process.pid % 90);
  const wrangler = spawn(process.execPath, [join(dirname(require.resolve('wrangler/package.json')), 'bin/wrangler.js'), 'dev', join(here, 'measure-worker.ts'), '--port', String(port), '--ip', '127.0.0.1', '--show-interactive-dev-session=false'], {
    cwd: resolve(here, '..'), stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
  });
  let log = '';
  wrangler.stdout.on('data', (chunk) => { log += chunk; });
  wrangler.stderr.on('data', (chunk) => { log += chunk; });
  const stop = () => { try { wrangler.kill('SIGTERM'); } catch { /* gone */ } };
  process.on('exit', stop);
  const base = `http://127.0.0.1:${port}`;
  for (let tries = 0; ; tries += 1) {
    try {
      const ok = await fetch(`${base}/?mode=noop`, { method: 'POST', body: 'x' });
      if (ok.ok) break;
    } catch { /* not up yet */ }
    if (tries > 120 || wrangler.exitCode !== null) throw new Error(`wrangler dev did not start:\n${log}`);
    await new Promise((done) => setTimeout(done, 250));
  }
  // Every workerd process under it (wrangler runs its dev proxy in workerd too; the no-op request takes that share back out).
  const table = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' }).trim().split('\n').map((row) => {
    const [, pid, ppid, command] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(row) ?? [];
    return { pid: Number(pid), ppid: Number(ppid), command: command ?? '' };
  });
  const under = new Set([wrangler.pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const row of table) if (under.has(row.ppid) && !under.has(row.pid)) { under.add(row.pid); grew = true; }
  }
  const pids = table.filter((row) => under.has(row.pid) && /workerd/.test(row.command)).map((row) => row.pid);
  if (!pids.length) throw new Error('Could not find the workerd process');
  const cpuNow = () => pids.reduce((sum, pid) => sum + cpuMs(pid), 0);

  const post = async (bytes, query) => {
    const cpu0 = cpuNow();
    const wall0 = performance.now();
    const response = await fetch(`${base}/?${query}`, { method: 'POST', body: bytes });
    const body = await response.json();
    return { body, wall: performance.now() - wall0, cpu: cpuNow() - cpu0 };
  };

  const measure = async (bytes, query, n) => {
    // Warm up (JIT), then: n reads, minus one request's worth of nothing.
    await post(bytes, `${query}&n=2`);
    const noop = await post(bytes, 'mode=noop');
    const work = await post(bytes, `${query}&n=${n}`);
    return { ...work.body, cpu: Math.max(0, work.cpu - noop.cpu) / n, wall: Math.max(0, work.wall - noop.wall) / n };
  };

  const shipped = `cap=${options.cap}&scan=${options.scan}`;
  // "Uncapped": 200,000 characters from the whole 1.5 MB.
  const open = `cap=${options.compare}&scan=1500000`;
  const rows = [];
  for (const page of manifest) {
    const bytes = readFileSync(join(dir, `${page.name}.html`));
    const metaOnly = await measure(bytes, 'cap=0', options.n);
    const capped = await measure(bytes, shipped, options.n);
    const uncapped = await measure(bytes, open, Math.max(2, Math.round(options.n / 10)));
    const lost = !capped.excerpt ? (uncapped.excerpt ? 'yes (empty)' : capped.hasDescription ? 'no text (description used)' : 'no text at all') : capped.excerpt.length < uncapped.excerpt.length / 2 ? 'yes (under half)' : 'no';
    rows.push({ ...page, bytes: bytes.length, metaOnly, capped, open: uncapped, lost, same: capped.excerpt === uncapped.excerpt });
    console.error(`${page.name}: ${fmt(capped.cpu)} ms CPU (${capped.chars} chars from ${capped.textFrom}), ${fmt(uncapped.cpu)} ms uncapped, ${fmt(metaOnly.cpu)} ms metadata only`);
  }
  stop();

  const line = (cells) => `| ${cells.join(' | ')} |`;
  const out = [];
  out.push(line(['Page', 'Shape', 'HTML', 'Scanned', 'Chars', 'From', 'Excerpt', 'CPU ms', 'Wall ms', 'CPU ms uncapped', 'Excerpt uncapped', 'CPU ms metadata only', 'Lost to the caps']));
  out.push(line(Array(13).fill('---')));
  for (const row of rows) {
    out.push(line([
      row.name, row.shape, `${Math.round(row.bytes / 1024)} KB`, `${Math.round(row.capped.textBytes / 1024)} KB`, row.capped.chars, row.capped.textFrom ?? '–',
      row.capped.excerpt.length, fmt(row.capped.cpu), fmt(row.capped.wall), fmt(row.open.cpu), row.open.excerpt.length, fmt(row.metaOnly.cpu), row.lost + (row.lost === 'no' && !row.same ? ' (differs)' : ''),
    ]));
  }
  const stat = (pick) => {
    const values = rows.map(pick);
    return `median ${fmt(quantile(values, 0.5))} · p95 ${fmt(quantile(values, 0.95))} · worst ${fmt(Math.max(...values))}`;
  };
  out.push('');
  out.push(`CPU ms per page as shipped (${options.cap} chars from the first ${options.scan} bytes): ${stat((row) => row.capped.cpu)}`);
  out.push(`Wall ms per page as shipped (parse only, no network): ${stat((row) => row.capped.wall)}`);
  out.push(`CPU ms per page uncapped (${options.compare} chars from the whole 1.5 MB): ${stat((row) => row.open.cpu)}`);
  out.push(`CPU ms per page, metadata only (the scraper before B1): ${stat((row) => row.metaOnly.cpu)}`);
  if (manifest[0].fetchMs !== undefined) out.push(`Download ms when the corpus was saved (from this machine): ${stat((row) => row.fetchMs)}`);
  out.push(`Pages: ${rows.length} · character cap hit: ${rows.filter((row) => row.capped.capTripped).length} · longer than the scan limit: ${rows.filter((row) => row.bytes > options.scan).length} · lost to the caps: ${rows.filter((row) => row.lost.startsWith('yes')).length} · no readable text: ${rows.filter((row) => row.lost.startsWith('no text')).map((row) => row.name).join(', ') || 'none'}`);
  console.log(out.join('\n'));
}

const [command, dir, ...rest] = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = rest.indexOf(`--${name}`);
  return at === -1 ? fallback : Number(rest[at + 1]);
};
if (command === 'fetch' && dir) await fetchCorpus(dir);
else if (command === 'run' && dir) await run(dir, { cap: flag('cap', 20_000), scan: flag('scan', 500_000), compare: flag('compare', 200_000), n: flag('n', 40) });
else {
  console.error('usage: measure-extract.mjs fetch <dir outside the repo> | run <dir> [--cap 20000] [--scan 500000] [--compare 200000] [--n 40]');
  process.exit(1);
}
