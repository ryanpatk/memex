import { describe, expect, it } from 'vitest';
import { closesOnRelease, intentOf, velocityOf } from './sheetDrag';

describe('intentOf', () => {
  it('waits for the finger to make up its mind', () => {
    expect(intentOf(2, 5, true)).toBe('wait');
  });
  it('pulls the sheet when there is nothing above to scroll to', () => {
    expect(intentOf(3, 12, true)).toBe('drag');
    expect(intentOf(3, 12, false)).toBe('leave');
  });
  it('leaves upward and sideways moves alone', () => {
    expect(intentOf(0, -20, true)).toBe('leave');
    expect(intentOf(20, 12, true)).toBe('leave');
  });
});

describe('closesOnRelease', () => {
  it('closes far down, or on a flick', () => {
    expect(closesOnRelease(220, 0, 600)).toBe(true);
    expect(closesOnRelease(40, 0.9, 600)).toBe(true);
  });
  it('springs back from a short pull, or a flick back up', () => {
    expect(closesOnRelease(60, 0.1, 600)).toBe(false);
    expect(closesOnRelease(400, -0.9, 600)).toBe(false);
  });
});

describe('velocityOf', () => {
  it('only counts the last moment', () => {
    expect(velocityOf([])).toBe(0);
    expect(velocityOf([{ y: 0, t: 0 }])).toBe(0);
    // A long pull, then held still: no flick
    expect(velocityOf([{ y: 0, t: 0 }, { y: 300, t: 100 }, { y: 300, t: 400 }])).toBe(0);
    expect(velocityOf([{ y: 0, t: 0 }, { y: 10, t: 350 }, { y: 60, t: 400 }])).toBe(1);
  });
});
