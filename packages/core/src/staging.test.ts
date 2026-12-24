import { describe, expect, it } from 'vitest';
import {
  EMPTY_STAGED,
  isStageableKey,
  moveStaged,
  parseStagedState,
  serializeStagedState,
  stageKeys,
  stagedCountLabel,
  stagedLinkIds,
  suggestStagedDeckName,
  toggleStaged,
  unstageKeys,
} from './staging';

describe('staging tray', () => {
  it('accepts saved links, notes, tasks and jots, never optimistic rows or junk', () => {
    expect(isStageableKey('link:a1')).toBe(true);
    expect(isStageableKey('note:n1')).toBe(true);
    expect(isStageableKey('task:t1')).toBe(true);
    expect(isStageableKey('jot:j1')).toBe(true);
    expect(isStageableKey('link:temp-1')).toBe(false);
    expect(isStageableKey('space:x')).toBe(false);
    expect(isStageableKey('link:')).toBe(false);
    expect(isStageableKey(42)).toBe(false);
  });

  it('stages after what is there, once each, in the order given', () => {
    expect(stageKeys(['link:a'], ['link:b', 'link:a', 'note:c', 'link:b'])).toEqual(['link:a', 'link:b', 'note:c']);
    expect(stageKeys([], ['link:temp-9', 'bad'])).toEqual([]);
  });

  it('a drop of a card already staged changes nothing', () => {
    const staged = ['link:a', 'link:b'];
    expect(stageKeys(staged, ['link:b'])).toEqual(staged);
  });

  it('unstages and toggles', () => {
    expect(unstageKeys(['link:a', 'link:b', 'link:c'], ['link:b'])).toEqual(['link:a', 'link:c']);
    expect(toggleStaged(['link:a'], 'link:a')).toEqual([]);
    expect(toggleStaged(['link:a'], 'link:b')).toEqual(['link:a', 'link:b']);
  });

  it('reorders, clamping the target and ignoring a bad source', () => {
    const staged = ['link:a', 'link:b', 'link:c'];
    expect(moveStaged(staged, 0, 2)).toEqual(['link:b', 'link:c', 'link:a']);
    expect(moveStaged(staged, 2, 0)).toEqual(['link:c', 'link:a', 'link:b']);
    expect(moveStaged(staged, 1, 99)).toEqual(['link:a', 'link:c', 'link:b']);
    expect(moveStaged(staged, -1, 0)).toEqual(staged);
    expect(moveStaged(staged, 1, 1)).toEqual(staged);
  });

  it('only links go in a deck', () => {
    expect(stagedLinkIds(['link:a', 'note:n', 'link:b', 'jot:j'])).toEqual(['a', 'b']);
  });

  it('keeps the tray for the session and reads it forgivingly', () => {
    const state = { keys: ['link:a', 'note:b'], open: true };
    expect(parseStagedState(serializeStagedState(state))).toEqual(state);
    expect(parseStagedState(null)).toEqual(EMPTY_STAGED);
    expect(parseStagedState('{nope')).toEqual(EMPTY_STAGED);
    expect(parseStagedState('[1,2]')).toEqual(EMPTY_STAGED);
    expect(parseStagedState(JSON.stringify({ keys: ['link:a', 'link:a', 'link:temp-1', 7], open: 'yes' }))).toEqual({ keys: ['link:a'], open: false });
    // An empty tray is never open
    expect(parseStagedState(JSON.stringify({ keys: [], open: true }))).toEqual(EMPTY_STAGED);
  });

  it('suggests the site most links are from, else the fallback', () => {
    expect(suggestStagedDeckName(['www.example.test', 'example.test', 'other.test'])).toBe('example.test');
    expect(suggestStagedDeckName(['a.test', 'b.test', 'c.test'])).toBe('New deck');
    expect(suggestStagedDeckName([])).toBe('New deck');
    expect(suggestStagedDeckName(['a.test', 'b.test'], 'Untitled')).toBe('a.test');
  });

  it('labels the count', () => {
    expect(stagedCountLabel(4)).toBe('4 staged');
    expect(stagedCountLabel(1200, (n) => n.toLocaleString('en-US'))).toBe('1,200 staged');
  });
});
