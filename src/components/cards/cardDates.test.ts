import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * The date every card and row shows is when the item was saved (created_at,
 * core `shownDate`), the date the default sort (Newest saved), the `saved:`
 * filter and the Timeline's days go by. Source checks, since the node test
 * environment has no DOM to render in; the rule itself is tested in core
 * (stream/sort.test.ts → shownDate, journal/feed.test.ts) and the helpers in
 * src/utils/postDates.test.ts.
 */
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const cards = read('./cards.tsx');
const memoryCard = read('./MemoryCard.tsx');
const strip = read('./LabelStrip.tsx');
const postParts = read('./PostParts.tsx');
const openCard = read('./OpenCardSheet.tsx');
const stream = read('../../pages/StreamPage.tsx');
const rowDate = read('../stream/RowDate.tsx');
const table = read('../library/LibraryTable.tsx');
const journal = read('../journal/JournalParts.tsx');
const deck = read('../decks/DeckView.tsx');

/** The body of the function that renders the List's rows. */
const listRows = (() => {
  const start = stream.indexOf('const renderRow = (item: StreamItem) => {');
  return stream.slice(start, stream.indexOf('\n  };\n', start));
})();

describe('Grid cards (Cozy and Compact)', () => {
  it('a link card’s date is when it was saved, as a <time> with “Saved …” as its tooltip', () => {
    expect(cards).toMatch(/metaDate=\{shortDate\(link\.created_at\)\}\s*metaDateTime=\{link\.created_at\}/);
    expect(memoryCard).toContain(`dateTitle={metaDateTime ? dateTitle('Saved', metaDateTime) : undefined}`);
    expect(strip).toMatch(/<span className="mc-lb-date">\s*\{after && ' · '\}\s*\{dateTime \? \(\s*<time dateTime=\{dateTime\} title=\{title \|\| undefined\}>/);
  });

  it('a post card’s date is when it was saved too, not when the post was written', () => {
    expect(postParts).toContain('const date = shortDate(link.created_at);');
    expect(postParts).toContain(`<time dateTime={link.created_at} title={dateTitle('Saved', link.created_at)}>`);
    expect(postParts).not.toMatch(/postDate\(/);
  });

  it('no card wrapper reads the updated date', () => {
    expect(cards).not.toMatch(/updated_?[aA]t/);
    expect(memoryCard).not.toMatch(/updated_?[aA]t/);
  });
});

describe('List rows (Dense)', () => {
  it('show the date from core shownDate: saved, or “Updated …” under Recently updated', () => {
    expect(rowDate).toContain('const { at, updated } = shownDate(item, sort);');
    expect(rowDate).toContain(`{updated ? \`Updated \${text}\` : text}`);
    expect(rowDate).toContain(`title={dateTitle(updated ? 'Updated' : 'Saved', at)}`);
  });

  it('every row (a post, a page, a note, a task with no due date) uses it, and none reads updatedAt', () => {
    expect(listRows.match(/<RowDate item=\{item\} sort=\{sort\}/g)).toHaveLength(4);
    expect(listRows).toContain('<RowDate item={item} sort={sort} format="short" />');
    expect(listRows).not.toMatch(/updated_?[aA]t/);
    expect(listRows).not.toMatch(/postDate\(/);
  });
});

describe('everywhere else', () => {
  it('the Table labels its two date columns, Saved and Updated', () => {
    expect(table).toContain('<DateCell iso={itemSavedAt(item)} word="Saved" />');
    expect(table).toContain('<DateCell iso={item.updatedAt} word="Updated" />');
  });

  it('the Timeline stamps a task and a run of links with when they were saved', () => {
    expect(journal).toMatch(/metaDate=\{timeFmt\.format\(new Date\(part\.at\)\)\}\s*metaDateTime=\{part\.at\}/);
    expect(journal).toMatch(/date=\{timeFmt\.format\(new Date\(run\.at\)\)\}\s*dateTime=\{run\.at\}\s*dateTitle=\{dateTitle\('Saved', run\.at\)\}/);
  });

  it('a deck’s rows say when each link was saved', () => {
    expect(deck).toContain('title={`Saved ${savedDate.format(new Date(link.created_at))}`}');
  });

  it('the open card says “saved …”, and a post’s own date only as “posted …”', () => {
    expect(openCard.match(/saved \{relativeTime\(link\.created_at\)\}/g)).toHaveLength(2);
    expect(openCard).toContain('posted {shortDate(postDate(link))}');
    expect(openCard).toContain(`title={dateTitle('Posted', postDate(link))}`);
  });
});

/*
 * Every read of an updated date in the interface, and why it's allowed: each
 * says what it is, or isn't a date anyone sees. A new one fails here until
 * it's added with its reason.
 */
const ALLOWED: Record<string, { count: number; why: string }> = {
  'components/NoteEditor.tsx': { count: 1, why: '“Edited …” in the note editor' },
  'components/tasks/TaskRow.tsx': { count: 2, why: '“Done …” on a finished task, and its tooltip' },
  'components/library/LibraryTable.tsx': { count: 1, why: 'the Table’s Updated column' },
  'components/space/SpaceBoard.tsx': { count: 1, why: 'retired space page, unreachable (AGENTS.md → Spaces)' },
  'pages/SpacePage.tsx': { count: 1, why: 'retired space page, unreachable' },
  'pages/StyleguidePage.tsx': { count: 1, why: 'made-up rows for the styleguide' },
  'pages/StreamPage.tsx': { count: 7, why: 'the grid’s size-cache keys (redraw a card that changed), weaving jots in under Recently updated, and the scroll rail’s periods under the updated sorts (the sort names the date); never on a card' },
};

const srcRoot = fileURLToPath(new URL('../../', import.meta.url));
const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

describe('the updated date in the interface', () => {
  it('is read only where it says what it is, or isn’t shown', () => {
    const found: Record<string, number> = {};
    for (const file of [...filesUnder(join(srcRoot, 'components')), ...filesUnder(join(srcRoot, 'pages'))]) {
      const count = (readFileSync(file, 'utf8').match(/updated_at|updatedAt/g) ?? []).length;
      if (count) found[relative(srcRoot, file)] = count;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([file, { count }]) => [file, count])));
  });
});
