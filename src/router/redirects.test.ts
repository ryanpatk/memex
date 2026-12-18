import { describe, expect, it } from 'vitest';
import { decksTarget, everythingTarget, journalTarget, landingTarget, paneTarget, rootTarget, spaceTarget } from './redirects';

describe('old addresses land on Everything', () => {
  it('/ opens Everything, on a phone and a desktop alike', () => {
    expect(rootTarget('')).toBe('/everything');
    expect(landingTarget('/')).toBe('/everything');
    expect(landingTarget('/decks/abc')).toBe('/decks/abc');
  });

  it('/ with a jot goes to that jot in the Timeline', () => {
    expect(rootTarget('?jot=j1')).toBe('/everything?jot=j1&view=timeline');
  });

  it('/?inbox=1 is the Inbox', () => {
    expect(rootTarget('?inbox=1')).toBe('/inbox');
    expect(journalTarget('?inbox=1')).toBe('/inbox');
  });

  it('/journal is the Timeline, keeping its query', () => {
    expect(journalTarget('')).toBe('/everything?view=timeline');
    expect(journalTarget('?jot=j1')).toBe('/everything?jot=j1&view=timeline');
  });

  it('/library and /home keep every parameter', () => {
    expect(everythingTarget('?space=s1&view=list&type=link&sort=title:asc')).toBe('/everything?space=s1&view=list&type=link&sort=title%3Aasc');
    expect(everythingTarget('?link=l1')).toBe('/everything?link=l1');
    expect(everythingTarget('')).toBe('/everything');
  });

  it('/links and /notes preselect their type', () => {
    expect(everythingTarget('', 'link')).toBe('/everything?type=link');
    expect(everythingTarget('?note=n1', 'note')).toBe('/everything?note=n1&type=note');
  });

  it('/spaces/:id goes to the deck made from that space, else to what is filed there', () => {
    expect(spaceTarget('s1', '', 'd1')).toBe('/decks/d1');
    expect(spaceTarget('s1', '?show=journal&link=l1', 'd1')).toBe('/decks/d1?link=l1');
    expect(spaceTarget('s1', '', null)).toBe('/everything?space=s1');
  });

  it('/decks opens Everything (no strip), /read the reading list; an old show=decks is dropped (Hypergarden)', () => {
    expect(decksTarget('')).toBe('/everything');
    expect(decksTarget('?q=ramen')).toBe('/everything?q=ramen');
    expect(decksTarget('?show=decks')).toBe('/everything');
    expect(decksTarget('?show=decks%2Cread')).toBe('/everything?show=read');
    expect(paneTarget('', 'read')).toBe('/everything?show=read');
    expect(paneTarget('?show=decks', 'read')).toBe('/everything?show=read');
    expect(paneTarget('?q=ramen&show=decks', 'read')).toBe('/everything?q=ramen&show=read');
  });
});
