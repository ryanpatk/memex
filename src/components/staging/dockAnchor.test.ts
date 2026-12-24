import { describe, expect, it } from 'vitest';
import { dockAnchorShift, pickDockAnchor } from './dockAnchor';

describe('keeping your place while the tray docks', () => {
  const keys = ['link:a', 'link:b', 'link:c', 'link:d'];

  it('at the top of the grid there is nothing to hold', () => {
    expect(pickDockAnchor(keys, [0, 0, 300, 320], 0)).toBeNull();
  });

  it('holds the first card whose top is on screen, and how far down it sat', () => {
    expect(pickDockAnchor(keys, [0, 10, 600, 520], 500)).toEqual({ key: 'link:d', delta: 20 });
  });

  it('past the last card, holds the lowest one', () => {
    expect(pickDockAnchor(keys, [0, 10, 600, 520], 900)).toEqual({ key: 'link:c', delta: -300 });
  });

  it('scrolls by what brings the card back to where it was', () => {
    const anchor = { key: 'link:d', delta: 20 };
    // Fewer columns: the card now starts lower, the screen hasn't moved
    expect(dockAnchorShift(anchor, keys, [0, 300, 900, 840], 500)).toBe(320);
    expect(dockAnchorShift(anchor, keys, [0, 300, 900, 520], 500)).toBe(0);
    expect(dockAnchorShift({ key: 'link:gone', delta: 0 }, keys, [0, 0, 0, 0], 500)).toBe(0);
  });
});
