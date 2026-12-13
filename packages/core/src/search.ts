/*
 * One search for everything you saved (ROADMAP Milestone 3): the same rules
 * in ⌘K and in Cards' field. Every word of the query must be found (any
 * order; case and accents ignored), and results are ranked: a title that
 * starts with a word beats a word inside the title (a post's author counts
 * like a title), which beats what the link says (its excerpt), the site's
 * name, the address, and last the description or body. Ties go to the most
 * recently changed.
 *
 * Pure TS: no index to build or keep. A few thousand items are scanned in
 * well under a frame.
 */
import { stripMarkdown } from './markdown';
import { cardDescription, cardText, linkContentMeta } from './linkContent';
import { getHostname, getLinkTitle } from './links';
import type { LinkWithTag, NoteWithTags, TaskWithTags } from './types';

/** Lower case, accents off: “Crème” and “creme” match each other. */
export const foldText = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** The words of a query, folded. */
export const searchWords = (query: string): string[] => foldText(query).split(/\s+/).filter(Boolean);

/** Shortest query worth searching everything for. */
export const SEARCH_MIN = 2;

/** A field to search, and what a match in it is worth. */
type Field = { text: string | null | undefined; start: number; word: number; inside: number };

const startsWord = (text: string, at: number) => at === 0 || !/[a-z0-9]/.test(text[at - 1]);

/** A word's best score across the fields; 0 when it's nowhere. */
const scoreWord = (word: string, fields: { text: string; start: number; word: number; inside: number }[]): number => {
  let best = 0;
  for (const field of fields) {
    let at = field.text.indexOf(word);
    if (at < 0) continue;
    let score = at === 0 ? field.start : field.inside;
    // Any occurrence at the start of a word counts as one
    while (at >= 0 && score < field.word) {
      if (at > 0 && startsWord(field.text, at)) score = field.word;
      at = field.text.indexOf(word, at + 1);
    }
    if (score > best) best = score;
  }
  return best;
};

/**
 * How well some fields match the words: 0 unless every word is found, else
 * the sum of each word's best field.
 */
export const scoreFields = (words: readonly string[], fields: readonly Field[]): number => {
  if (words.length === 0) return 0;
  const folded = fields.filter((field) => field.text).map((field) => ({ ...field, text: foldText(field.text as string) }));
  let total = 0;
  for (const word of words) {
    const score = scoreWord(word, folded);
    if (score === 0) return 0;
    total += score;
  }
  return total;
};

const TITLE = { start: 100, word: 70, inside: 45 };
/** What the link says: under its title, over its site. */
const EXCERPT = { start: 80, word: 60, inside: 38 };
const HOST = { start: 60, word: 50, inside: 30 };
const ADDRESS = { start: 20, word: 20, inside: 15 };
const TEXT = { start: 12, word: 12, inside: 8 };

const authorText = (link: LinkWithTag): string | undefined => {
  const author = linkContentMeta(link)?.author;
  return author ? [author.name, author.handle && `@${author.handle}`].filter(Boolean).join(' ') : undefined;
};

export const scoreLink = (link: LinkWithTag, words: readonly string[]): number =>
  scoreFields(words, [
    { text: getLinkTitle(link), ...TITLE },
    // Who wrote it counts like a title: “lee” finds Lee's posts first
    { text: authorText(link), ...TITLE },
    { text: cardText(link), ...EXCERPT },
    { text: getHostname(link.url), ...HOST },
    { text: link.url, ...ADDRESS },
    { text: cardDescription(link), ...TEXT },
    { text: linkContentMeta(link)?.quoted?.text, ...TEXT },
  ]);

export const scoreNote = (note: NoteWithTags, words: readonly string[]): number =>
  scoreFields(words, [
    { text: note.title, ...TITLE },
    { text: stripMarkdown(note.body ?? ''), ...TEXT },
  ]);

export const scoreTask = (task: TaskWithTags, words: readonly string[]): number =>
  scoreFields(words, [
    { text: task.title, ...TITLE },
    { text: task.detail, ...TEXT },
  ]);

const ranked = <T extends { id: string; updated_at: string }>(rows: readonly T[], query: string, limit: number, score: (row: T, words: readonly string[]) => number): T[] => {
  const words = searchWords(query);
  if (words.join('').length < SEARCH_MIN) return [];
  return rows
    .filter((row) => !row.id.startsWith('temp-'))
    .map((row) => ({ row, score: score(row, words) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || (a.row.updated_at < b.row.updated_at ? 1 : a.row.updated_at > b.row.updated_at ? -1 : 0))
    .slice(0, limit)
    .map((hit) => hit.row);
};

/** The best links for a query, best first. Nothing under two letters. */
export const searchLinks = (links: readonly LinkWithTag[], query: string, limit = 8): LinkWithTag[] => ranked(links, query, limit, scoreLink);
export const searchNotes = (notes: readonly NoteWithTags[], query: string, limit = 4): NoteWithTags[] => ranked(notes, query, limit, scoreNote);
/** Open tasks first isn't this function's job: pass the tasks you want found. */
export const searchTasks = (tasks: readonly TaskWithTags[], query: string, limit = 4): TaskWithTags[] => ranked(tasks, query, limit, scoreTask);
