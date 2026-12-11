import { describe, expect, it } from 'vitest';
import { fitTitle } from './fitTitle';

describe('fitTitle', () => {
  it('leaves a short name alone', () => {
    expect(fitTitle('Kitchen reno', 350, 40).fontSize).toBe(40);
    expect(fitTitle('J', 200, 52).fontSize).toBe(52);
  });
  it('steps a long one down to two lines', () => {
    expect(fitTitle('Đặng Thị Ngọc Hân & María José de la Cruz', 350, 40).fontSize).toBe(28);
  });
  it('never breaks a word while a smaller size would hold it', () => {
    expect(fitTitle('Benachrichtigungseinstellungen', 350, 40).fontSize).toBe(24);
  });
  it('stops at 24pt, however long', () => {
    expect(fitTitle('Senior Product Design Engineer interviews, Platform Infrastructure (autumn)', 350, 40)).toMatchObject({ fontSize: 24, lineHeight: 26 });
  });
});
