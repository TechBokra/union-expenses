import { describe, expect, it } from 'vitest';
import { isCompoundCode } from '../../lib/invites';
import { cleanTotp } from '../mfa';

describe('invite codes', () => {
  it('tells a compound code from a building code', () => {
    expect(isCompoundCode('KABCDEFGH23')).toBe(true);
    expect(isCompoundCode('KBCDEFGH23')).toBe(false); // a building code may start with K too
    expect(isCompoundCode('1A2B3C4D')).toBe(false);
  });
});

describe('authenticator codes', () => {
  it('accepts Arabic digits and spaces, and keeps six', () => {
    expect(cleanTotp('١٢٣ ٤٥٦')).toBe('123456');
    expect(cleanTotp('1234567')).toBe('123456');
  });
});
