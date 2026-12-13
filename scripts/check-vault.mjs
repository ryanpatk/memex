#!/usr/bin/env node
/**
 * Checks a memex vault (docs/vault-format.md) without printing any content:
 *   - vault.json and .memex/manifest.json exist and are a memex vault
 *   - every Markdown file's frontmatter parses as YAML and has the fields its type needs
 *   - every wikilink and embed ([[…]], ![[…]]) in bodies and frontmatter resolves to a file
 *   - every file the manifest lists exists with the recorded sha256; every downloaded image exists
 *   - per-type file counts match the manifest's counts (and the database's, when recorded)
 *   - every Journal jot round-trips: frontmatter refs ⇄ ^jot- list items, no duplicate ids
 *
 *   node scripts/check-vault.mjs [vault]        # default ~/memex-vault
 *
 * Prints a summary; exits 1 on any problem. YAML is parsed with js-yaml when it's
 * installed (an independent parser, from the repo's node_modules); installed copies
 * without node_modules fall back to JSON-per-value parsing of the exporter's strict
 * subset.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { parseJournalBody, splitFrontmatter } = await import(pathToFileURL(path.join(here, 'export-vault.mjs')).href);

let yamlLoad = null;
let parserName = 'built-in strict subset';
try {
  const mod = await import('js-yaml');
  yamlLoad = (text) => (mod.load ?? mod.default.load)(text, { schema: (mod.JSON_SCHEMA ?? mod.default.JSON_SCHEMA) });
  parserName = 'js-yaml';
} catch {
  yamlLoad = strictSubsetLoad;
}

/** Parser for exactly what export-vault.mjs emits: scalars are JSON, lists are `- `. */
function strictSubsetLoad(text) {
  const lines = text.split('\n').filter((l) => l.length);
  let i = 0;
  const indentOf = (l) => l.length - l.trimStart().length;
  const scalar = (raw) => JSON.parse(raw);
  function block(indent) {
    const obj = {};
    while (i < lines.length && indentOf(lines[i]) === indent && !lines[i].trimStart().startsWith('- ')) {
      const m = /^(\s*)([A-Za-z][\w]*):(?: (.*))?$/.exec(lines[i]);
      if (!m) throw new Error(`unparseable line ${i + 1}`);
      i++;
      if (m[3] !== undefined) {
        obj[m[2]] = m[3] === '[]' ? [] : scalar(m[3]);
      } else if (i < lines.length && lines[i].trimStart().startsWith('- ')) {
        obj[m[2]] = list(indentOf(lines[i]));
      } else {
        obj[m[2]] = block(indentOf(lines[i]));
      }
    }
    return obj;
  }
  function list(indent) {
    const arr = [];
    while (i < lines.length && indentOf(lines[i]) === indent && lines[i].trimStart().startsWith('- ')) {
      const rest = lines[i].trimStart().slice(2);
      if (/^[A-Za-z]\w*:( |$)/.test(rest)) {
        lines[i] = `${' '.repeat(indent + 2)}${rest}`;
        arr.push(block(indent + 2));
      } else {
        arr.push(scalar(rest));
        i++;
      }
    }
    return arr;
  }
  const result = block(0);
  if (i !== lines.length) throw new Error(`unparseable line ${i + 1}`);
  return result;
}

const vault = path.resolve((process.argv[2] ?? path.join(os.homedir(), 'memex-vault')).replace(/^~(?=$|\/)/, os.homedir()));
const problems = [];
const problem = (msg) => problems.push(msg);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function walk(dir, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue; // .memex, .obsidian, .DS_Store
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walk(path.join(dir, entry.name), r));
    else out.push(r);
  }
  return out;
}

if (!fs.existsSync(path.join(vault, 'vault.json'))) {
  console.error(`CHECK FAILED: ${vault} has no vault.json`);
  process.exit(1);
}
const vaultJson = JSON.parse(fs.readFileSync(path.join(vault, 'vault.json'), 'utf8'));
if (vaultJson.format !== 'memex-vault' || vaultJson.schema !== 1) problem('vault.json: not a schema-1 memex vault');
const manifest = JSON.parse(fs.readFileSync(path.join(vault, '.memex', 'manifest.json'), 'utf8'));

const files = walk(vault);
const fileSet = new Set(files);
const REQUIRED = {
  link: ['schema', 'type', 'id', 'url', 'source', 'capturedBy', 'created', 'updated', 'spaces', 'tags'],
  note: ['schema', 'type', 'id', 'created', 'updated', 'spaces', 'tags'],
  task: ['schema', 'type', 'id', 'title', 'done', 'created', 'updated', 'spaces', 'tags'],
  'journal-day': ['schema', 'type', 'date', 'timezone', 'jots'],
  space: ['schema', 'type', 'id', 'name', 'created', 'updated'],
};
// What a link's contentMeta may hold (@memex/core linkContent.ts): no likes, reposts or views.
const CONTENT_META_KEYS = ['kind', 'source', 'author', 'media', 'quoted', 'thread', 'lang', 'truncated', 'created_at', 'fetched_by', 'attempts'];
const counts = { links: 0, notes: 0, tasks: 0, jots: 0, spaces: 0, journalDays: 0, decks: 0 };
const linkIds = new Set();
const seenIds = new Map();
let links = 0;
let embeds = 0;

const resolveLink = (target) => {
  const t = target.split('#')[0].split('^')[0];
  return fileSet.has(t) || fileSet.has(`${t}.md`);
};

function checkLinks(text, where) {
  for (const m of text.matchAll(/(!?)\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
    if (m[1]) embeds++;
    else links++;
    if (!resolveLink(m[2])) problem(`${where}: unresolved ${m[1] ? 'embed' : 'link'} → ${m[2]}`);
  }
}

for (const rel of files.filter((f) => f.endsWith('.md'))) {
  const text = fs.readFileSync(path.join(vault, rel), 'utf8');
  if (rel === 'README.md') {
    checkLinks(text, rel);
    continue;
  }
  const { yaml, body } = splitFrontmatter(text);
  if (yaml === null) {
    if (manifest.files[rel]) problem(`${rel}: no frontmatter`);
    continue;
  }
  let fm;
  try {
    fm = yamlLoad(yaml);
  } catch (error) {
    problem(`${rel}: frontmatter doesn't parse (${String(error.message).split('\n')[0]})`);
    continue;
  }
  if (!fm || typeof fm !== 'object') {
    problem(`${rel}: empty frontmatter`);
    continue;
  }
  for (const key of REQUIRED[fm.type] ?? []) if (!(key in fm)) problem(`${rel}: missing ${key}`);
  if (fm.schema !== 1) problem(`${rel}: schema isn't 1`);
  checkLinks(body, rel);
  // A link's fetched text (excerpt, contentMeta) is somebody else's words: it
  // may hold "[[" and isn't a place the vault links from, so it's left out of
  // the link check and checked for shape below.
  const { excerpt: fetchedText, contentMeta, ...linking } = fm;
  checkLinks(JSON.stringify(linking).replace(/\\"/g, ''), `${rel} (frontmatter)`);
  if (fm.type === 'link') {
    if (fetchedText !== undefined && (typeof fetchedText !== 'string' || !fetchedText)) problem(`${rel}: excerpt isn't text`);
    if (typeof fetchedText === 'string' && fetchedText.length > 4000) problem(`${rel}: excerpt is over 4,000 characters`);
    if (fm.contentStatus !== undefined && !['pending', 'done', 'failed', 'skipped'].includes(fm.contentStatus)) problem(`${rel}: unknown contentStatus ${fm.contentStatus}`);
    if (contentMeta !== undefined) {
      if (!contentMeta || typeof contentMeta !== 'object' || Array.isArray(contentMeta)) problem(`${rel}: contentMeta isn't an object`);
      else {
        const unknown = Object.keys(contentMeta).filter((key) => !CONTENT_META_KEYS.includes(key));
        if (unknown.length) problem(`${rel}: contentMeta holds ${unknown.join(', ')}`);
        if (contentMeta.media !== undefined && (!Array.isArray(contentMeta.media) || contentMeta.media.length > 4)) problem(`${rel}: contentMeta.media isn't a list of up to 4`);
      }
    }
  }
  for (const key of ['image', 'favicon']) if (fm[key] && !fileSet.has(fm[key])) problem(`${rel}: ${key} file missing`);
  if (fm.id) {
    if (seenIds.has(fm.id)) problem(`${rel}: duplicate id (also ${seenIds.get(fm.id)})`);
    seenIds.set(fm.id, rel);
  }
  if (manifest.files[rel] && manifest.files[rel].id !== (fm.type === 'journal-day' ? fm.date : fm.id)) problem(`${rel}: id differs from manifest`);

  switch (fm.type) {
    case 'link': counts.links++; linkIds.add(fm.id); break;
    case 'note': counts.notes++; break;
    case 'task': counts.tasks++; break;
    case 'space': counts.spaces++; break;
    case 'journal-day': {
      counts.journalDays++;
      const parsed = parseJournalBody(body);
      const refs = new Set();
      for (const jot of fm.jots ?? []) {
        counts.jots++;
        const key = String(jot.ref ?? '').replace(/^jot-/, '');
        refs.add(key);
        if (seenIds.has(jot.id)) problem(`${rel}: duplicate jot id`);
        seenIds.set(jot.id, rel);
        if (!parsed.has(key) && typeof jot.text !== 'string') problem(`${rel}: jot ${jot.ref} has no list item`);
      }
      for (const key of parsed.keys()) if (!refs.has(key)) problem(`${rel}: list item ^jot-${key} has no frontmatter entry`);
      break;
    }
    default: problem(`${rel}: unknown type ${fm.type}`);
  }
}

// Decks: JSON files with their fields, links and hidden links that point at
// link files (never the same link in both), a rule that is null or an object,
// a colour that is null or #rrggbb, and nothing from share links (no token, no
// hash) anywhere in them.
const DECK_FIELDS = ['schema', 'type', 'id', 'name', 'kind', 'space', 'position', 'color', 'query', 'layout', 'links', 'hidden', 'lastOpened', 'created', 'updated'];
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
// A field named like share-link data, at any depth. (Names and rules are the
// user's words: a deck that follows “hash browns” is fine.)
const shareKey = (value) => {
  if (Array.isArray(value)) return value.map(shareKey).find(Boolean) ?? null;
  if (!isPlainObject(value)) return null;
  for (const [key, inner] of Object.entries(value)) {
    if (/token|hash|share/i.test(key)) return key;
    const found = shareKey(inner);
    if (found) return found;
  }
  return null;
};
for (const rel of files.filter((f) => f.startsWith('decks/') && f.endsWith('.json'))) {
  const text = fs.readFileSync(path.join(vault, rel), 'utf8');
  let deck;
  try {
    deck = JSON.parse(text);
  } catch {
    problem(`${rel}: not JSON`);
    continue;
  }
  counts.decks++;
  for (const key of DECK_FIELDS) if (!(key in deck)) problem(`${rel}: missing ${key}`);
  if (deck.type !== 'deck' || deck.schema !== 1) problem(`${rel}: not a schema-1 deck`);
  if (rel !== `decks/${deck.id}.json`) problem(`${rel}: named differently from its id`);
  if (!Array.isArray(deck.links)) problem(`${rel}: links isn't a list`);
  else {
    for (const id of deck.links) if (!linkIds.has(id)) problem(`${rel}: link ${id} has no file`);
    if (new Set(deck.links).size !== deck.links.length) problem(`${rel}: a link is listed twice`);
  }
  if (!Array.isArray(deck.hidden)) problem(`${rel}: hidden isn't a list`);
  else {
    const shown = new Set(Array.isArray(deck.links) ? deck.links : []);
    for (const id of deck.hidden) {
      if (!linkIds.has(id)) problem(`${rel}: hidden link ${id} has no file`);
      if (shown.has(id)) problem(`${rel}: link ${id} is both in links and hidden`);
    }
    if (new Set(deck.hidden).size !== deck.hidden.length) problem(`${rel}: a hidden link is listed twice`);
  }
  if (deck.query !== null && !isPlainObject(deck.query)) problem(`${rel}: query is neither null nor an object`);
  if (deck.color !== null && !(typeof deck.color === 'string' && /^#[0-9a-f]{6}$/.test(deck.color))) problem(`${rel}: color is neither null nor #rrggbb`);
  if (!['manual', 'smart', 'session'].includes(deck.kind)) problem(`${rel}: unknown kind ${deck.kind}`);
  if (/mxd_/.test(text) || shareKey(deck)) problem(`${rel}: holds share-link data`);
  if (manifest.files?.[rel] && manifest.files[rel].id !== deck.id) problem(`${rel}: id differs from manifest`);
}

for (const [rel, entry] of Object.entries(manifest.files ?? {})) {
  const abs = path.join(vault, rel);
  if (!fs.existsSync(abs)) problem(`manifest lists missing file ${rel}`);
  else if (sha256(fs.readFileSync(abs, 'utf8')) !== entry.sha256) problem(`${rel}: changed since export (sha256)`);
}
const assets = manifest.assets ?? [];
for (const asset of assets.filter((a) => a.status === 'ok')) {
  const abs = path.join(vault, asset.file);
  if (!fs.existsSync(abs)) problem(`image missing: ${asset.file}`);
  else if (fs.statSync(abs).size !== asset.bytes) problem(`image size differs: ${asset.file}`);
}

for (const key of Object.keys(counts)) {
  if (manifest.counts?.[key] !== counts[key]) problem(`count ${key}: files ${counts[key]}, manifest ${manifest.counts?.[key]}`);
}
if (manifest.databaseCounts) {
  for (const [key, value] of Object.entries(manifest.databaseCounts)) {
    const have = key in counts ? counts[key] : manifest.counts?.[key];
    if (Number(value) !== have) problem(`count ${key}: database ${value}, vault ${have}`);
  }
}

const imageCounts = { ok: 0, failed: 0, skipped: 0 };
for (const a of assets) imageCounts[a.status] = (imageCounts[a.status] ?? 0) + 1;
console.log(`vault ${vault} (exported ${manifest.exportedAt}, YAML via ${parserName})`);
console.log(`  ${counts.links} links · ${counts.notes} notes · ${counts.tasks} tasks · ${counts.jots} jots in ${counts.journalDays} days · ${counts.spaces} spaces · ${counts.decks} decks`);
if (manifest.databaseCounts) console.log(`  database: ${Object.entries(manifest.databaseCounts).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
console.log(`  ${links} wikilinks + ${embeds} embeds checked · images ${imageCounts.ok} ok, ${imageCounts.failed} failed, ${imageCounts.skipped} skipped`);
if (problems.length) {
  console.error(`CHECK FAILED: ${problems.length} problem(s)`);
  for (const p of problems.slice(0, 50)) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('check ok');
