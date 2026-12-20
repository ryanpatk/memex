import { describe, expect, it } from 'vitest';
import {
  EMPTY_QUERY,
  compileJotQuery,
  compileQuery,
  describeQuery,
  formatQueryParams,
  formatQueryText,
  hasOpenQuote,
  hasOperators,
  isEmptyQuery,
  matchesQuery,
  mediaKindOf,
  mergeQueries,
  parseQueryParams,
  parseQueryText,
  parseStoredQuery,
  queryChips,
  removeChip,
  sameQuery,
  savedRangeBounds,
  serializeQuery,
  suggestDeckName,
  topSites,
  type QueryParams,
  type SearchQuery,
} from './query';
import { linkToItem, noteToItem, taskToItem } from './stream/items';
import { link, note, task } from './testing/fixtures';

const q = (over: Partial<SearchQuery>): SearchQuery => ({ ...EMPTY_QUERY, ...over });
const NO_PARAMS: QueryParams = { q: null, type: null, source: null, space: null, tags: null, untagged: null, site: null, from: null, saved: null, deck: null, in: null };

describe('parseQueryText', () => {
  it('keeps plain words as typed', () => {
    expect(parseQueryText('Weeknight  ramen')).toEqual(q({ words: ['Weeknight', 'ramen'] }));
  });

  it('reads every operator', () => {
    expect(parseQueryText('site:Example.com type:video deck:dinner source:x in:loose ramen')).toEqual(
      q({ sites: ['example.com'], kinds: ['video'], decks: ['dinner'], sources: ['x'], in: 'loose', words: ['ramen'] }),
    );
  });

  it('reads the item types and their plurals', () => {
    expect(parseQueryText('type:links type:note type:tasks type:image')).toEqual(q({ types: ['link', 'note', 'task'], kinds: ['image'] }));
  });

  it('cleans a site: scheme, www and path go', () => {
    expect(parseQueryText('site:https://www.example.com/a/b?c=1').sites).toEqual(['example.com']);
  });

  it('reads exact phrases and exclusions', () => {
    expect(parseQueryText('"slow cooker" -pork -"red wine" stew')).toEqual(q({ phrases: ['slow cooker'], exclude: ['pork', 'red wine'], words: ['stew'] }));
  });

  it('reads a quoted deck name', () => {
    expect(parseQueryText('deck:"Kitchen reno" tile').decks).toEqual(['Kitchen reno']);
  });

  it('reads the saved-date words, bare and with saved:', () => {
    expect(parseQueryText('today').saved).toBe('today');
    expect(parseQueryText('yesterday ramen')).toEqual(q({ saved: 'yesterday', words: ['ramen'] }));
    expect(parseQueryText('ramen last week')).toEqual(q({ saved: 'week', words: ['ramen'] }));
    expect(parseQueryText('Last Month').saved).toBe('month');
    expect(parseQueryText('saved:last-month').saved).toBe('month');
    expect(parseQueryText('saved:week').saved).toBe('week');
  });

  it('searches for a date word when it is quoted, and for “last” on its own', () => {
    expect(parseQueryText('"today"')).toEqual(q({ phrases: ['today'] }));
    expect(parseQueryText('last chance')).toEqual(q({ words: ['last', 'chance'] }));
  });

  it('treats an unknown operator, a bad value and a URL as words', () => {
    expect(parseQueryText('re:view').words).toEqual(['re:view']);
    expect(parseQueryText('type:banana').words).toEqual(['type:banana']);
    expect(parseQueryText('https://example.com/a?b=1').words).toEqual(['https://example.com/a?b=1']);
    expect(parseQueryText('saved:someday').words).toEqual(['saved:someday']);
  });

  it('ignores an operator still being typed and a lone minus', () => {
    expect(isEmptyQuery(parseQueryText('site:'))).toBe(true);
    expect(isEmptyQuery(parseQueryText('-'))).toBe(true);
    expect(isEmptyQuery(parseQueryText('""'))).toBe(true);
    expect(isEmptyQuery(parseQueryText('   '))).toBe(true);
  });

  it('takes an unclosed quote as a phrase so far', () => {
    expect(parseQueryText('"slow coo').phrases).toEqual(['slow coo']);
    expect(hasOpenQuote('"slow coo')).toBe(true);
    expect(hasOpenQuote('"slow cooker" ')).toBe(false);
  });

  it('drops repeats', () => {
    expect(parseQueryText('site:a.com site:a.com type:link type:links').sites).toEqual(['a.com']);
    expect(parseQueryText('type:link type:links').types).toEqual(['link']);
  });

  it('knows whether there is anything to stack as a chip', () => {
    expect(hasOperators(parseQueryText('ramen broth'))).toBe(false);
    expect(hasOperators(parseQueryText('ramen site:a.com'))).toBe(true);
    expect(hasOperators(parseQueryText('-pork'))).toBe(true);
  });
});

describe('formatQueryText', () => {
  it('round-trips through the parser', () => {
    const typed = 'site:example.com type:note type:video source:youtube saved:week deck:"Kitchen reno" in:deck "slow cooker" -pork ramen broth';
    const parsed = parseQueryText(typed);
    expect(sameQuery(parseQueryText(formatQueryText(parsed)), parsed)).toBe(true);
  });

  it('writes a deck by its name when told one', () => {
    expect(formatQueryText(q({ decks: ['d1'] }), { deck: () => 'Dinner ideas' })).toBe('deck:"Dinner ideas"');
  });
});

describe('the URL', () => {
  it('writes each part to its own parameter and reads it back', () => {
    const query = parseQueryText('site:a.com site:b.org type:link type:image source:x today deck:d1 in:deck "exact one" -nope ramen');
    const params = formatQueryParams(query);
    expect(params).toEqual({
      q: '"exact one" -nope ramen',
      type: 'link,image',
      source: 'x',
      space: null,
      tags: null,
      untagged: null,
      site: 'a.com,b.org',
      from: null,
      saved: 'today',
      deck: 'd1',
      in: 'deck',
    });
    expect(sameQuery(parseQueryParams(params), query)).toBe(true);
  });

  it('writes nothing for an empty query', () => {
    expect(formatQueryParams(EMPTY_QUERY)).toEqual(NO_PARAMS);
    expect(isEmptyQuery(parseQueryParams(NO_PARAMS))).toBe(true);
  });

  it('still reads the older parameters: space, tags, untagged', () => {
    expect(parseQueryParams({ ...NO_PARAMS, space: 'unfiled,s1', tags: 't1', untagged: '1', type: 'task' })).toEqual(
      q({ spaces: ['unfiled', 's1'], tagIds: ['t1'], untagged: true, types: ['task'] }),
    );
  });

  it('honours operators typed into q, and ignores junk values', () => {
    expect(parseQueryParams({ ...NO_PARAMS, q: 'site:a.com ramen', saved: 'someday', in: 'space', type: 'banana', source: 'myspace' })).toEqual(
      q({ sites: ['a.com'], words: ['ramen'] }),
    );
  });
});

describe('chips', () => {
  it('lists the operators, not the plain words', () => {
    const chips = queryChips(parseQueryText('type:link site:a.com today deck:d1 in:loose "exact" -nope ramen'), { deck: () => 'Dinner' });
    expect(chips.map((chip) => chip.label)).toEqual(['Links', 'a.com', 'Saved today', 'Deck: Dinner', 'No deck', '“exact”', 'Not nope']);
  });

  it('takes one off', () => {
    const query = parseQueryText('site:a.com site:b.com today -nope');
    const [first] = queryChips(query);
    expect(removeChip(query, first).sites).toEqual(['b.com']);
    expect(removeChip(query, { kind: 'saved', value: 'today' }).saved).toBeNull();
    expect(removeChip(query, { kind: 'exclude', value: 'nope' }).exclude).toEqual([]);
  });

  it('merges what is typed onto what is stacked', () => {
    expect(mergeQueries(parseQueryText('site:a.com today'), parseQueryText('site:b.com yesterday ramen'))).toEqual(
      q({ sites: ['a.com', 'b.com'], saved: 'yesterday', words: ['ramen'] }),
    );
  });
});

describe('stored rules (decks.query)', () => {
  it('round-trips', () => {
    const query = parseQueryText('site:a.com type:note type:video source:x saved:month deck:d1 in:deck "exact" -nope ramen');
    expect(sameQuery(parseStoredQuery(serializeQuery(query)) as SearchQuery, query)).toBe(true);
  });

  it('keeps the saved-views filter shape for types, sources, spaces and tags', () => {
    expect(serializeQuery(q({ types: ['link'], spaces: ['s1'], words: ['ramen'] }))).toEqual({ filters: { types: ['link'], spaces: ['s1'] }, words: ['ramen'] });
    expect(parseStoredQuery({ filters: { spaces: ['s1'] } })).toEqual(q({ spaces: ['s1'] }));
  });

  it('reads nothing, junk and an empty rule as no rule', () => {
    expect(parseStoredQuery(null)).toBeNull();
    expect(parseStoredQuery(undefined)).toBeNull();
    expect(parseStoredQuery('ramen')).toBeNull();
    expect(parseStoredQuery([])).toBeNull();
    expect(parseStoredQuery({})).toBeNull();
    expect(parseStoredQuery({ words: [], filters: { types: ['banana'] }, saved: 'someday', in: 7 })).toBeNull();
  });
});

describe('plain words', () => {
  it('describes a rule', () => {
    expect(describeQuery(parseQueryText('ramen'))).toBe('“ramen”');
    expect(describeQuery(parseQueryText('"slow cooker" stew -pork site:a.com type:video today'))).toBe('“slow cooker stew” · not pork · a.com · videos · saved today');
    expect(describeQuery(q({ spaces: ['s1'] }), { space: () => 'Kitchen reno' })).toBe('the space “Kitchen reno”');
  });

  it('suggests a deck name: the words, else the site, else nothing', () => {
    expect(suggestDeckName(parseQueryText('weeknight ramen site:a.com'))).toBe('Weeknight ramen');
    expect(suggestDeckName(parseQueryText('site:a.com'))).toBe('A.com');
    expect(suggestDeckName(parseQueryText('type:video'))).toBe('Videos');
    expect(suggestDeckName(EMPTY_QUERY)).toBeNull();
  });
});

const NOW = new Date(2026, 11, 12, 15, 0, 0).getTime();
const at = (daysAgo: number, hour = 12) => new Date(2026, 11, 12 - daysAgo, hour).toISOString();

const items = [
  linkToItem(link('ramen', { url: 'https://recipes.example/weeknight-ramen', title: 'Weeknight ramen', description: 'A slow cooker broth with pork', created_at: at(0) })),
  linkToItem(link('veg', { url: 'https://www.recipes.example/veg-ramen', title: 'Vegetable ramen', description: 'No meat at all', created_at: at(1) })),
  linkToItem(link('video', { url: 'https://www.youtube.com/watch?v=abc', title: 'Ramen from scratch', source: 'youtube', created_at: at(5) })),
  linkToItem(link('pin', { url: 'https://www.pinterest.com/pin/1', title: 'Tile ideas', source: 'pinterest', created_at: at(20) })),
  linkToItem(link('post', { url: 'https://x.com/lee_sample/status/1', title: 'A thread on plaster', source: 'x', created_at: at(40) })),
  linkToItem(link('photo', { url: 'https://files.example/pictures/wall.JPG', title: 'The wall', created_at: at(40) })),
  noteToItem(note('n1', { title: 'Ramen notes', body: 'Try the **slow cooker** method', created_at: at(2) })),
  taskToItem(task('t1', { title: 'Buy ramen bowls', created_at: at(0, 9) })),
];
const ids = (query: string, context = {}) => items.filter(compileQuery(parseQueryText(query), { now: NOW, ...context })).map((item) => item.id);

describe('matching', () => {
  it('matches everything for an empty query', () => {
    expect(ids('')).toHaveLength(items.length);
  });

  it('wants every word, any order, case and accents ignored', () => {
    expect(ids('RAMEN weeknight')).toEqual(['ramen']);
    expect(ids('ramen')).toEqual(['ramen', 'veg', 'video', 'n1', 't1']);
  });

  it('finds an exact phrase, and never across two fields', () => {
    expect(ids('"slow cooker"')).toEqual(['ramen', 'n1']);
    expect(ids('"ramen a slow"')).toEqual([]);
  });

  it('leaves out an excluded word', () => {
    expect(ids('ramen -pork')).toEqual(['veg', 'video', 'n1', 't1']);
    expect(ids('-ramen')).toEqual(['pin', 'post', 'photo']);
  });

  it('filters by site: a full host with its subdomains, or part of a name', () => {
    expect(ids('site:recipes.example')).toEqual(['ramen', 'veg']);
    expect(ids('site:example')).toEqual(['ramen', 'veg', 'photo']);
    expect(ids('site:youtube')).toEqual(['video']);
    expect(ids('site:recipes.example site:x.com')).toEqual(['ramen', 'veg', 'post']);
  });

  it('filters by type, and by picture or video', () => {
    expect(ids('type:note')).toEqual(['n1']);
    expect(ids('type:task')).toEqual(['t1']);
    expect(ids('type:video')).toEqual(['video']);
    expect(ids('type:image')).toEqual(['pin', 'photo']);
    expect(ids('type:note type:video')).toEqual(['video', 'n1']);
    expect(ids('type:link')).toHaveLength(6);
  });

  it('knows a picture and a video by source, host and file ending', () => {
    expect(mediaKindOf({ url: 'https://vimeo.com/1' })).toBe('video');
    expect(mediaKindOf({ url: 'https://example.com/a.mp4?x=1' })).toBe('video');
    expect(mediaKindOf({ url: 'https://example.com/a.png' })).toBe('image');
    expect(mediaKindOf({ url: 'https://example.com/a', source: 'pinterest' })).toBe('image');
    expect(mediaKindOf({ url: 'https://example.com/a' })).toBeNull();
  });

  it('filters by source', () => {
    expect(ids('source:x')).toEqual(['post']);
    expect(ids('from:youtube')).toEqual(['video']);
  });

  it('filters by who wrote it: from:@handle, the @ optional, from content_meta or an old X address', () => {
    expect(ids('from:@lee_sample')).toEqual(['post']);
    expect(ids('from:LEE_SAMPLE')).toEqual(['post']);
    expect(ids('from:@nobody')).toEqual([]);
    expect(parseQueryText('from:@Lee_Sample').authors).toEqual(['lee_sample']);
    // `from:x` is still the source
    expect(parseQueryText('from:x')).toMatchObject({ sources: ['x'], authors: [] });
    expect(parseQueryText('from:@x').authors).toEqual(['x']);
    const withMeta = linkToItem(link('m', { url: 'https://x.com/i/web/status/9', content_meta: { kind: 'x-post', author: { handle: 'Sam_Invented', name: 'Sam' } } }));
    expect(matchesQuery(withMeta, parseQueryText('from:sam_invented'))).toBe(true);
    expect(matchesQuery(withMeta, parseQueryText('from:lee_sample'))).toBe(false);
    expect(matchesQuery(noteToItem(note('n9', { title: 'lee_sample' })), parseQueryText('from:lee_sample'))).toBe(false);
  });

  it('type:post is X posts, which are still links', () => {
    expect(ids('type:post')).toEqual(['post']);
    expect(ids('type:tweet')).toEqual(['post']);
    expect(ids('type:link')).toContain('post');
    expect(queryChips(parseQueryText('type:post from:@lee_sample')).map((chip) => chip.label)).toEqual(['Posts', 'From @lee_sample']);
  });

  it('searches what a link says and who wrote it', () => {
    const said = linkToItem(link('e', { url: 'https://example.com/a', title: 'A plain title', excerpt: 'Limewash needs three thin coats', content_meta: { author: { name: 'Dana Example' } } }));
    expect(matchesQuery(said, parseQueryText('limewash coats'))).toBe(true);
    expect(matchesQuery(said, parseQueryText('dana'))).toBe(true);
    expect(matchesQuery(said, parseQueryText('tadelakt'))).toBe(false);
  });

  it('writes from: to its own parameter, a stored rule and plain words', () => {
    const query = parseQueryText('from:@lee_sample ramen');
    expect(formatQueryParams(query).from).toBe('lee_sample');
    expect(sameQuery(parseQueryParams(formatQueryParams(query)), query)).toBe(true);
    expect(sameQuery(parseStoredQuery(serializeQuery(query))!, query)).toBe(true);
    expect(describeQuery(query)).toBe('“ramen” · from @lee_sample');
    expect(formatQueryText(query)).toBe('from:@lee_sample ramen');
    expect(suggestDeckName(parseQueryText('from:@lee_sample'))).toBe('@lee_sample');
    expect(removeChip(query, queryChips(query)[0]).authors).toEqual([]);
  });

  it('filters by when it was saved', () => {
    expect(ids('today')).toEqual(['ramen', 't1']);
    expect(ids('yesterday')).toEqual(['veg']);
    expect(ids('last week')).toEqual(['ramen', 'veg', 'video', 'n1', 't1']);
    expect(ids('last month')).toEqual(['ramen', 'veg', 'video', 'pin', 'n1', 't1']);
    expect(ids('ramen yesterday')).toEqual(['veg']);
  });

  it('gives days their bounds on the device’s clock', () => {
    const midnight = new Date(2026, 11, 12).getTime();
    expect(savedRangeBounds('today', NOW)[0]).toBe(midnight);
    expect(savedRangeBounds('yesterday', NOW)).toEqual([new Date(2026, 11, 11).getTime(), midnight]);
    expect(savedRangeBounds('week', NOW)[0]).toBe(new Date(2026, 11, 6).getTime());
  });

  it('filters by deck, in a deck and loose, through the context', () => {
    const decksOf = (key: string) => (key === 'link:ramen' ? ['d1', 'd2'] : key === 'note:n1' ? ['d2'] : []);
    const resolveDeck = (name: string) => (name === 'dinner' ? ['d1'] : name === 'd2' ? ['d2'] : []);
    expect(ids('deck:dinner', { decksOf, resolveDeck })).toEqual(['ramen']);
    expect(ids('deck:d2', { decksOf, resolveDeck })).toEqual(['ramen', 'n1']);
    expect(ids('deck:nothing', { decksOf, resolveDeck })).toEqual([]);
    expect(ids('in:deck', { decksOf })).toEqual(['ramen', 'n1']);
    expect(ids('in:loose ramen', { decksOf })).toEqual(['veg', 'video', 't1']);
  });

  it('filters by space and unfiled, through the context', () => {
    const spacesOf = (key: string) => (key === 'link:pin' || key === 'task:t1' ? ['s1'] : []);
    expect(items.filter(compileQuery(q({ spaces: ['s1'] }), { spacesOf })).map((item) => item.id)).toEqual(['pin', 't1']);
    expect(items.filter(compileQuery(q({ spaces: ['unfiled'] }), { spacesOf }))).toHaveLength(6);
    expect(matchesQuery(items[0], q({ spaces: ['s1'] }))).toBe(false);
  });

  it('counts the sites with the most cards', () => {
    expect(topSites(items, 2)).toEqual([
      { site: 'recipes.example', count: 2 },
      { site: 'files.example', count: 1 },
    ]);
  });
});

describe('compileJotQuery', () => {
  const jot = { body: 'Ramen broth notes', created_at: new Date().toISOString(), profile_id: null };
  it('matches a jot by its words, phrases and exclusions', () => {
    expect(compileJotQuery(parseQueryText('ramen'))(jot)).toBe(true);
    expect(compileJotQuery(parseQueryText('"broth notes"'))(jot)).toBe(true);
    expect(compileJotQuery(parseQueryText('ramen -broth'))(jot)).toBe(false);
    expect(compileJotQuery(parseQueryText('saved:today'))(jot)).toBe(true);
  });
  it('never matches a query that asks for something only cards have', () => {
    expect(compileJotQuery(parseQueryText('ramen site:example.com'))(jot)).toBe(false);
    expect(compileJotQuery(parseQueryText('type:link'))(jot)).toBe(false);
    expect(compileJotQuery(parseQueryText('in:loose'))(jot)).toBe(false);
  });
});
