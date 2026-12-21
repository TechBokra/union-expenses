import { describe, expect, it } from 'vitest';
import { localDate } from '../../lib/today';

describe('localDate', () => {
  it('uses the local calendar day, zero padded', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(localDate(new Date(2026, 11, 31, 0, 10))).toBe('2026-12-31');
  });
});
