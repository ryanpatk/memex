import { describe, expect, it } from 'vitest';
import { createWatermark } from './watermark';

const s = (n: number) => Array.from({ length: n }, () => ({ status: 'skipped' as const }));
const i = (n: number) => Array.from({ length: n }, () => ({ status: 'inserted' as const }));

describe('watermark', () => {
  it('stops an incremental run after N already-saved items in a row, across batches', () => {
    const mark = createWatermark('incremental', 5);
    expect(mark.observe([...i(3), ...s(3)])).toBe(false);
    expect(mark.observe(s(2))).toBe(true);
    expect(mark.streak).toBe(5);
  });

  it('starts over when a new item turns up, and ignores errors', () => {
    const mark = createWatermark('incremental', 5);
    mark.observe([...s(4), ...i(1), ...s(3), { status: 'error' }]);
    expect(mark.reached).toBe(false);
    expect(mark.observe(s(1))).toBe(false);
    expect(mark.observe(s(1))).toBe(true);
  });

  it('never stops a full backfill', () => {
    const mark = createWatermark('full', 5);
    expect(mark.observe(s(500))).toBe(false);
  });
});

describe('watermark when resuming', () => {
  it('never stops a resumed backfill on items already saved', () => {
    const mark = createWatermark('resume', 5);
    expect(mark.observe(s(500))).toBe(false);
    expect(mark.reached).toBe(false);
    expect(mark.streak).toBe(500);
  });
});
