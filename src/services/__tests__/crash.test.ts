import { describe, expect, it } from 'vitest';
import { placeOf, scrub } from '../crash';

describe('fault reports', () => {
  it('leave out addresses, emails, codes and phone numbers', () => {
    const s = scrub('TypeError at https://x.example/unit/SECRET?b=1 mona@mail.com 01012345678 ٠١٠١٢٣٤٥٦٧٨ 0f8fad5b-d9cb-469f-a165-70867728950e');
    expect(s).not.toMatch(/SECRET|mona|0101|٠١٠|0f8f/);
  });
  it('keep where in the code it happened', () => {
    expect(scrub('at f (https://x.example/assets/index-Ab1.js:1:200)')).toBe('at f (/assets/index-Ab1.js:1:200)');
  });
  it('name the screen, not the code after it', () => {
    expect(placeOf('/unit/ABC123')).toBe('/unit/…');
    expect(placeOf('/')).toBe('/');
  });
});
