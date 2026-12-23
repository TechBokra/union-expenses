import { describe, expect, it } from 'vitest';
import { fmtDay, fmtMonth } from '../../lib/dates';

describe('friendly dates', () => {
  it('keeps the stored calendar day and month', () => {
    const y = new Date().getFullYear();
    expect(fmtDay(`${y}-12-05`)).toBe('٥ ديسمبر');
    expect(fmtDay('2020-01-31')).toContain('٢٠٢٠');
    expect(fmtMonth('2026-01')).toBe('يناير ٢٠٢٦');
  });
  it('returns unreadable values as they are', () => {
    expect(fmtDay('')).toBe('');
    expect(fmtMonth('x')).toBe('x');
  });
});
