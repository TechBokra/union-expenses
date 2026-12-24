import { describe, expect, it } from 'vitest';
import { shareOut, splitShares } from '../split';

const sum = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) * 100) / 100;

describe('splitShares', () => {
  it('splits by number of units', () => {
    expect(splitShares(1000, [10, 20], 'units')).toEqual([333.33, 666.67]);
  });
  it('splits equally per building', () => {
    expect(splitShares(900, [10, 20, 60], 'equal')).toEqual([300, 300, 300]);
  });
  it('always adds up to the exact amount', () => {
    for (const amount of [100, 100.01, 0.05, 99999.99]) {
      expect(sum(splitShares(amount, [7, 13, 11], 'units'))).toBe(amount);
      expect(sum(splitShares(amount, [7, 13, 11], 'equal'))).toBe(amount);
    }
  });
  it('gives nothing when there are no buildings or no amount', () => {
    expect(splitShares(100, [], 'units')).toEqual([]);
    expect(splitShares(0, [5], 'units')).toEqual([0]);
  });
});

describe('shareOut', () => {
  it('shares by weight and always adds up to the exact amount', () => {
    for (const amount of [1000, 100.01, 7777.77]) expect(sum(shareOut(amount, [101, 95.5, 120, 80]))).toBe(amount);
    expect(shareOut(100, [1, 1, 1]).every((s) => s > 33 && s < 34)).toBe(true);
  });
});
