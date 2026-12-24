import { describe, expect, it } from 'vitest';
import { normDigits } from '../sheet';

describe('normDigits', () => {
  it('reads amounts typed with Arabic digits and the Arabic decimal mark', () => {
    expect(Number(normDigits('١٢٫٥'))).toBe(12.5);
    expect(Number(normDigits('٣٠٠'))).toBe(300);
    expect(Number(normDigits('12.5'))).toBe(12.5);
  });
});
