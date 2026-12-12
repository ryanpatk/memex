import { describe, expect, it } from 'vitest';
import { BookmarkFileError, deckNameForFolder, detectBookmarkFormat, parseBookmarks, parseCsvRows, planImport } from './bookmarks';

const NETSCAPE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://example.com/" ADD_DATE="1700000100" ICON="data:image/png;base64,AAAA">Example &amp; Co</A>
        <DT><H3>Kitchen</H3>
        <DL><p>
            <DT><A HREF="https://example.org/tile?utm_source=x" ADD_DATE="1700000200">Tile ideas</A>
            <DD>Zellige &lt;3
            <DT><H3>Plaster</H3>
            <DL><p>
                <DT><A HREF="https://example.net/lime">Lime plaster</A>
            </DL><p>
            <DT><A HREF="javascript:void(0)">A bookmarklet</A>
        </DL><p>
    </DL><p>
    <DT><H3>Reading</H3>
    <DL><p>
        <DT><A HREF="http://www.example.org/tile/">Tile ideas again</A>
        <DT><A HREF="place:sort=8">Most visited</A>
    </DL><p>
    <DT><A HREF="https://example.com/top">Top level</A>
</DL><p>`;

describe('parseBookmarks: Netscape HTML', () => {
  const parsed = parseBookmarks(NETSCAPE, 'bookmarks.html');
  it('reads links with their folders, titles, dates and notes', () => {
    expect(parsed.format).toBe('netscape');
    expect(parsed.bookmarks.map((b) => [b.title, b.folder.join('/')])).toEqual([
      ['Example & Co', 'Bookmarks bar'],
      ['Tile ideas', 'Bookmarks bar/Kitchen'],
      ['Lime plaster', 'Bookmarks bar/Kitchen/Plaster'],
      ['Tile ideas again', 'Reading'],
      ['Top level', ''],
    ]);
    expect(parsed.bookmarks[0].addedAt).toBe('2023-11-14T22:15:00.000Z');
    expect(parsed.bookmarks[1].description).toBe('Zellige <3');
    expect(parsed.bookmarks[2].addedAt).toBeUndefined();
  });
  it('leaves out what isn’t a web address', () => {
    expect(parsed.skipped).toBe(2);
  });
});

describe('parseBookmarks: JSON', () => {
  it('reads a Pinboard export', () => {
    const parsed = parseBookmarks(
      JSON.stringify([
        { href: 'https://example.com/a', description: 'A title', extended: 'Why I kept it', time: '2024-03-01T10:00:00Z', tags: 'one two' },
        { href: 'ftp://example.com/b', description: 'No' },
      ]),
      'pinboard_export.json',
    );
    expect(parsed.bookmarks).toEqual([{ url: 'https://example.com/a', title: 'A title', description: 'Why I kept it', addedAt: '2024-03-01T10:00:00.000Z', folder: [] }]);
    expect(parsed.skipped).toBe(1);
  });
  it('reads any array of objects with a url', () => {
    const parsed = parseBookmarks(JSON.stringify([{ url: 'https://example.com/a', title: 'T', folder: 'Trips / Kyoto', created: 1700000000000 }]));
    expect(parsed.bookmarks[0]).toMatchObject({ title: 'T', folder: ['Trips', 'Kyoto'], addedAt: '2023-11-14T22:13:20.000Z' });
  });
});

describe('parseBookmarks: CSV', () => {
  it('reads quoted fields and common column names', () => {
    const csv = 'Title,URL,Note,Folder,Created\r\n"Shelves, open",https://example.com/s,"He said ""oak""\nand meant it",Kitchen,2024-01-02\r\n,not a url,,,\r\n';
    const parsed = parseBookmarks(csv, 'export.csv');
    expect(parsed.format).toBe('csv');
    expect(parsed.bookmarks).toEqual([
      { url: 'https://example.com/s', title: 'Shelves, open', description: 'He said "oak" and meant it', addedAt: '2024-01-02T00:00:00.000Z', folder: ['Kitchen'] },
    ]);
    expect(parsed.skipped).toBe(1);
  });
  it('parseCsvRows drops empty lines and a BOM', () => {
    expect(parseCsvRows('﻿a,b\n\n1,2\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('files that aren’t bookmarks', () => {
  it('says so', () => {
    expect(() => parseBookmarks('hello there')).toThrow(BookmarkFileError);
    expect(() => parseBookmarks('<html><body>No links</body></html>', 'page.html')).toThrow(BookmarkFileError);
    expect(() => parseBookmarks('[{"href": "mailto:a@example.com"}]')).toThrow(/No links/);
    expect(() => parseBookmarks('[{"href": ', 'x.json')).toThrow(/couldn’t be read/);
  });
  it('detects by content first', () => {
    expect(detectBookmarkFormat('url,title\nhttps://example.com,x')).toBe('csv');
    expect(detectBookmarkFormat('  [{"url":"https://example.com"}]')).toBe('json');
    expect(detectBookmarkFormat('name,age\nx,1')).toBeNull();
  });
});

describe('deckNameForFolder', () => {
  it('drops browser roots and joins the rest', () => {
    expect(deckNameForFolder(['Bookmarks bar'])).toBeNull();
    expect(deckNameForFolder([])).toBeNull();
    expect(deckNameForFolder(['Bookmarks bar', 'Kitchen', 'Plaster'])).toBe('Kitchen / Plaster');
    expect(deckNameForFolder(['Other Bookmarks', 'Imported', 'Trips'])).toBe('Trips');
  });
  it('keeps the end of a long path, within 80 characters', () => {
    const name = deckNameForFolder(['a'.repeat(60), 'b'.repeat(60)])!;
    expect(name).toHaveLength(80);
    expect(name.startsWith('…')).toBe(true);
    expect(name.endsWith('b')).toBe(true);
  });
});

describe('planImport', () => {
  const parsed = parseBookmarks(NETSCAPE);
  it('saves each new page once and makes a deck per folder', () => {
    const plan = planImport(parsed, new Set());
    expect(plan.links.map((l) => l.key)).toEqual(['example.com', 'example.org/tile', 'example.net/lime', 'example.com/top']);
    expect(plan.repeated).toBe(1);
    expect(plan.alreadySaved).toBe(0);
    expect(plan.decks).toEqual([
      { name: 'Kitchen', keys: ['example.org/tile'] },
      { name: 'Kitchen / Plaster', keys: ['example.net/lime'] },
      { name: 'Reading', keys: ['example.org/tile'] },
    ]);
  });
  it('doesn’t save a page that’s saved already, but still puts it in its deck', () => {
    const plan = planImport(parsed, new Set(['example.org/tile']));
    expect(plan.links.map((l) => l.key)).toEqual(['example.com', 'example.net/lime', 'example.com/top']);
    expect(plan.alreadySaved).toBe(1);
    expect(plan.decks[0]).toEqual({ name: 'Kitchen', keys: ['example.org/tile'] });
  });
  it('stops at the limit and counts what was left', () => {
    const plan = planImport(parsed, new Set(), 2);
    expect(plan.links).toHaveLength(2);
    expect(plan.overLimit).toBe(2);
    expect(plan.decks.map((d) => d.name)).toEqual(['Kitchen', 'Reading']);
  });
});
