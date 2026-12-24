import { describe, expect, it } from 'vitest';
import { dropboxLink, newVerifier } from '../backup';

describe('Dropbox link', () => {
  it('hashes the verifier the way OAuth PKCE asks (RFC 7636, appendix B)', async () => {
    const url = new URL(await dropboxLink(' key123 ', 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'));
    expect(url.searchParams.get('code_challenge')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(url.searchParams.get('client_id')).toBe('key123');
    expect(url.searchParams.get('token_access_type')).toBe('offline');
  });
  it('makes a new verifier of a valid length every time', () => {
    expect(newVerifier()).toMatch(/^[\w-]{64}$/);
    expect(newVerifier()).not.toBe(newVerifier());
  });
});
