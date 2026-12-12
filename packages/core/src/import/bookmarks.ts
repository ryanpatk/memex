/*
 * Importing bookmarks (ROADMAP Milestone 3, docs/import.md): read a file
 * another tool exported and plan what to save.
 *
 *   - Netscape bookmark HTML: what Chrome, Safari, Firefox, Edge, Arc,
 *     Raindrop and Pocket export. Folders nest.
 *   - Pinboard JSON (`href`, `description`, `extended`, `time`, `tags`), and
 *     any JSON array of objects with a `url`.
 *   - CSV with a header row: a `url` column, and optionally title,
 *     description/note, folder, created.
 *
 * `parseBookmarks` reads the text; `planImport` decides, against what's
 * already saved, which links are new and which decks the folders become.
 * Pure TS: no DOM (the HTML is read with a small scanner, not a parser), so
 * the phone and the API can use it too. Tests: bookmarks.test.ts.
 */
import { normalizeUrlKey } from '../capture/urlKey';

export type BookmarkFormat = 'netscape' | 'json' | 'csv';

export interface ImportedBookmark {
  url: string;
  title?: string;
  description?: string;
  /** When it was bookmarked (ISO), if the file says. */
  addedAt?: string;
  /** The folders it sat in, outermost first; empty at the top level. */
  folder: string[];
}

export interface ParsedBookmarks {
  format: BookmarkFormat;
  bookmarks: ImportedBookmark[];
  /** Entries left out: not an http(s) address (`javascript:`, `place:`, `chrome://`…). */
  skipped: number;
}

/** The most one import takes; a bigger file is cut here and says so. */
export const IMPORT_LIMIT = 5000;
/** The biggest file read (characters). */
export const IMPORT_MAX_CHARS = 20_000_000;
/** Deck names are at most this long (the app's limit). */
const DECK_NAME_MAX = 80;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });

const clean = (text: string | undefined | null): string | undefined => {
  const out = decodeEntities(String(text ?? '').replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
  return out || undefined;
};

const httpUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
};

/** Seconds, milliseconds or microseconds since 1970, or a date string → ISO. Nothing sensible → undefined. */
const toIso = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  let ms: number;
  if (typeof value === 'number' || /^\d+$/.test(String(value).trim())) {
    const n = Number(value);
    ms = n > 1e14 ? n / 1000 : n > 1e11 ? n : n * 1000;
  } else {
    ms = Date.parse(String(value));
  }
  if (!Number.isFinite(ms) || ms <= 0 || ms > Date.now() + 86_400_000) return undefined;
  return new Date(ms).toISOString();
};

const attr = (tag: string, name: string): string | undefined => {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? '') : undefined;
};

/* ---------- Netscape bookmark HTML ---------- */

const parseNetscape = (html: string): ParsedBookmarks => {
  const bookmarks: ImportedBookmark[] = [];
  let skipped = 0;
  const stack: string[] = [];
  /** A folder's name, waiting for the <DL> that opens it. */
  let pending: string | null = null;
  let last: ImportedBookmark | null = null;
  const token = /<h3\b[^>]*>([\s\S]*?)<\/h3>|<dl\b[^>]*>|<\/dl\s*>|<a\b([^>]*)>([\s\S]*?)<\/a>|<dd\b[^>]*>([^<]*)/gi;
  for (let m = token.exec(html); m; m = token.exec(html)) {
    const tag = m[0].slice(0, 4).toLowerCase();
    if (tag.startsWith('<h3')) {
      pending = clean(m[1]) ?? 'Untitled folder';
      last = null;
    } else if (tag.startsWith('<dl')) {
      // The outermost list has no folder of its own
      if (pending !== null) stack.push(pending);
      else stack.push('');
      pending = null;
    } else if (tag.startsWith('</dl')) {
      stack.pop();
      last = null;
    } else if (tag.startsWith('<a')) {
      const url = httpUrl(attr(` ${m[2]}`, 'href'));
      if (!url) {
        skipped += 1;
        last = null;
        continue;
      }
      last = { url, title: clean(m[3]), addedAt: toIso(attr(` ${m[2]}`, 'add_date')), folder: stack.filter(Boolean) };
      bookmarks.push(last);
    } else if (last && m[4] !== undefined) {
      last.description = clean(m[4]);
    }
  }
  return { format: 'netscape', bookmarks, skipped };
};

/* ---------- JSON (Pinboard, or any array of { url }) ---------- */

const pick = (row: Record<string, unknown>, names: string[]): unknown => {
  for (const key of Object.keys(row)) if (names.includes(key.trim().toLowerCase())) return row[key];
  return undefined;
};

const URL_NAMES = ['url', 'href', 'link', 'uri', 'address'];
const TITLE_NAMES = ['title', 'name'];
const NOTE_NAMES = ['description', 'note', 'notes', 'excerpt', 'extended', 'comment'];
const FOLDER_NAMES = ['folder', 'folders', 'collection', 'path'];
const DATE_NAMES = ['created', 'created_at', 'add_date', 'date', 'time', 'time_added', 'added'];

const fromRow = (row: Record<string, unknown>, pinboard: boolean): ImportedBookmark | null => {
  const url = httpUrl(pick(row, URL_NAMES));
  if (!url) return null;
  // Pinboard calls the title “description” and the note “extended”
  const title = pinboard ? row.description : pick(row, TITLE_NAMES);
  const note = pinboard ? row.extended : pick(row, NOTE_NAMES);
  const folder = pinboard ? undefined : pick(row, FOLDER_NAMES);
  return {
    url,
    title: clean(typeof title === 'string' ? title : undefined),
    description: clean(typeof note === 'string' ? note : undefined),
    addedAt: toIso(pick(row, DATE_NAMES)),
    folder:
      typeof folder === 'string'
        ? folder
            .split(/\s*[/>]\s*/)
            .map((part) => part.trim())
            .filter(Boolean)
        : [],
  };
};

const parseJson = (text: string): ParsedBookmarks => {
  const data: unknown = JSON.parse(text);
  const rows = Array.isArray(data) ? data : [];
  const objects = rows.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null && !Array.isArray(row));
  const pinboard = objects.length > 0 && objects.every((row) => 'href' in row && !('title' in row));
  const bookmarks: ImportedBookmark[] = [];
  let skipped = rows.length - objects.length;
  for (const row of objects) {
    const bookmark = fromRow(row, pinboard);
    if (bookmark) bookmarks.push(bookmark);
    else skipped += 1;
  }
  return { format: 'json', bookmarks, skipped };
};

/* ---------- CSV ---------- */

/** RFC 4180: quoted fields, doubled quotes, commas and newlines inside quotes. */
export const parseCsvRows = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
};

const parseCsv = (text: string): ParsedBookmarks => {
  const [header, ...lines] = parseCsvRows(text);
  if (!header) return { format: 'csv', bookmarks: [], skipped: 0 };
  const names = header.map((name) => name.trim().toLowerCase());
  const bookmarks: ImportedBookmark[] = [];
  let skipped = 0;
  for (const line of lines) {
    const row: Record<string, unknown> = {};
    names.forEach((name, i) => {
      row[name] = line[i] ?? '';
    });
    const bookmark = fromRow(row, false);
    if (bookmark) bookmarks.push(bookmark);
    else skipped += 1;
  }
  return { format: 'csv', bookmarks, skipped };
};

/* ---------- Reading a file ---------- */

/** Which format a file is, from its text (the name only breaks ties). */
export const detectBookmarkFormat = (text: string, filename = ''): BookmarkFormat | null => {
  const head = text.slice(0, 2000).replace(/^\uFEFF/, '').trimStart();
  if (/<!doctype netscape-bookmark-file|<dl\b|<a\s[^>]*href/i.test(head) || /\.html?$/i.test(filename)) return /<a\s/i.test(text) ? 'netscape' : null;
  if (head.startsWith('[') || head.startsWith('{') || /\.json$/i.test(filename)) return 'json';
  const first = head.split(/\r?\n/)[0]?.toLowerCase() ?? '';
  if (first.split(',').some((cell) => URL_NAMES.includes(cell.replace(/"/g, '').trim()))) return 'csv';
  return null;
};

export class BookmarkFileError extends Error {}

/**
 * Read an exported bookmarks file. Throws `BookmarkFileError` (with a
 * sentence for the user) when it isn't one of the formats or holds no links.
 */
export const parseBookmarks = (text: string, filename = ''): ParsedBookmarks => {
  if (text.length > IMPORT_MAX_CHARS) throw new BookmarkFileError('That file is too big to import (over 20 MB).');
  const format = detectBookmarkFormat(text, filename);
  if (!format) throw new BookmarkFileError('That doesn’t look like a bookmarks file. Use your browser’s “Export bookmarks” (an HTML file), a Pinboard JSON export, or a CSV with a “url” column.');
  let parsed: ParsedBookmarks;
  try {
    parsed = format === 'netscape' ? parseNetscape(text) : format === 'json' ? parseJson(text) : parseCsv(text);
  } catch {
    throw new BookmarkFileError('That file couldn’t be read. It may be cut off or not the format its name says.');
  }
  if (parsed.bookmarks.length === 0) throw new BookmarkFileError('No links were found in that file.');
  return parsed;
};

/* ---------- Planning ---------- */

/** Top-level folders every browser makes: not worth a deck name of their own. */
const BROWSER_ROOTS = new Set([
  'bookmarks bar', 'bookmarks toolbar', 'bookmarks menu', 'bookmarks', 'other bookmarks', 'mobile bookmarks',
  'favorites', 'favourites', 'favorites bar', 'favourites bar', 'toolbar', 'menu', 'unsorted bookmarks', 'imported', 'reading list',
]);

/** A folder path as a deck's name: browser roots dropped, the rest joined, the end kept if it's long. */
export const deckNameForFolder = (folder: readonly string[]): string | null => {
  const parts = folder.map((part) => part.trim()).filter(Boolean);
  while (parts.length && BROWSER_ROOTS.has(parts[0].toLowerCase())) parts.shift();
  if (parts.length === 0) return null;
  const name = parts.join(' / ');
  return name.length <= DECK_NAME_MAX ? name : `…${name.slice(name.length - (DECK_NAME_MAX - 1))}`;
};

export interface PlannedLink {
  /** The file's entry, the first one for its page. */
  bookmark: ImportedBookmark;
  /** The page's normalized key (dedupe). */
  key: string;
}

export interface PlannedDeck {
  name: string;
  /** Page keys in the file's order; each is a new link or one already saved. */
  keys: string[];
}

export interface ImportPlan {
  /** Links to save: new pages, in the file's order. */
  links: PlannedLink[];
  /** Pages in the file that are saved already (they still join their folder's deck). */
  alreadySaved: number;
  /** The same page more than once in the file. */
  repeated: number;
  /** One per folder that holds a link. */
  decks: PlannedDeck[];
  /** Links past the limit, left out. */
  overLimit: number;
}

/**
 * What an import would do. A page counts once (by its normalized key): one
 * already saved isn't saved again, and one that repeats in the file is saved
 * once. Each folder with links becomes a deck holding its pages in order.
 */
export const planImport = (parsed: ParsedBookmarks, savedKeys: ReadonlySet<string>, limit = IMPORT_LIMIT): ImportPlan => {
  const links: PlannedLink[] = [];
  const seen = new Set<string>();
  const decks = new Map<string, PlannedDeck>();
  let alreadySaved = 0;
  let repeated = 0;
  let overLimit = 0;
  for (const bookmark of parsed.bookmarks) {
    const key = normalizeUrlKey(bookmark.url);
    if (!key) continue;
    const saved = savedKeys.has(key);
    if (seen.has(key)) repeated += 1;
    else if (saved) alreadySaved += 1;
    else if (links.length >= limit) {
      overLimit += 1;
      continue;
    } else links.push({ bookmark, key });
    seen.add(key);
    const name = deckNameForFolder(bookmark.folder);
    if (!name) continue;
    const id = name.toLowerCase();
    const deck = decks.get(id) ?? { name, keys: [] };
    if (!deck.keys.includes(key)) deck.keys.push(key);
    decks.set(id, deck);
  }
  return { links, alreadySaved, repeated, decks: [...decks.values()], overLimit };
};
