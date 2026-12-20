import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SHOW_INBOX, SHOW_SAVED_FACET } from '../../constants/modules';

/*
 * What's hidden for now (decision 2026-12-19): the Inbox (its button, its ⌘K
 * entry and the summary that counts it) and the Saved facet. Source checks,
 * since the node test environment has no DOM to render in: they pin down that
 * nothing reaches the hidden parts while the flags are off, so the Inbox
 * count isn't worked out on every page.
 */
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const topBar = read('./CardsTopBar.tsx');
const palette = read('../GoToPalette.tsx');
const bar = read('./EverythingBar.tsx');
const builder = read('../decks/DeckBuilderPanel.tsx');
const tray = read('./DropTray.tsx');

/** The body of one top-level `const Name = (…) => {…};` component. */
const component = (source: string, name: string) => {
  const start = source.indexOf(`const ${name} = (`);
  if (start < 0) throw new Error(`no ${name}`);
  const end = source.indexOf('\n};\n', start);
  return source.slice(start, end);
};

describe('the Inbox, hidden for now', () => {
  it('is off', () => {
    expect(SHOW_INBOX).toBe(false);
  });

  it('the top bar counts it only inside the button the flag renders', () => {
    expect(component(topBar, 'CardsTopBar')).not.toMatch(/useInboxSummary|useNotNow/);
    expect(component(topBar, 'InboxButton')).toMatch(/useInboxSummary\(\)/);
    expect(topBar).toMatch(/\{SHOW_INBOX && <InboxButton \/>\}/);
  });

  it('⌘K lists it, and counts it, only with the flag on', () => {
    expect(component(palette, 'GoToDialog')).not.toMatch(/useInboxSummary/);
    expect(component(palette, 'GoToDialogWithInbox')).toMatch(/useInboxSummary\(\)/);
    expect(palette).toMatch(/SHOW_INBOX \? <GoToDialogWithInbox/);
    expect(palette).toMatch(/inboxCount === null\s*\?\s*\[\]/);
  });
});

describe('the Saved facet, hidden for now', () => {
  it('is off, and the chip row draws it only with the flag on', () => {
    expect(SHOW_SAVED_FACET).toBe(false);
    expect(bar).toMatch(/\{SHOW_SAVED_FACET && facet\('Saved'/);
  });
});

describe('the Decks facet and the Deck Builder', () => {
  it('offers Decks (with No deck) whether or not the builder is open, and no Loose chip', () => {
    expect(bar).toMatch(/\{facet\('Decks', deckFacetOn\(query\), deckEntries/);
    expect(bar).not.toMatch(/!props\.builderOpen &&\s*facet/);
    expect(bar).not.toMatch(/>\s*Loose\s*</);
  });

  it('the builder tells the drop tray it is on screen, and the tray stays shut then', () => {
    expect(builder).toMatch(/setDeckBuilderShown\(true\);\s*return \(\) => setDeckBuilderShown\(false\);/);
    expect(tray).toMatch(/dropTrayLinkIds\(keys, builderShown\)/);
  });
});
