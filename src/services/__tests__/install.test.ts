import { beforeAll, describe, expect, it, vi } from 'vitest';

const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26.0 Mobile Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.0 Safari/605.1.15';

describe('installWay', () => {
  let installWay: typeof import('../install').installWay;
  beforeAll(async () => {
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    ({ installWay } = await import('../install'));
  });
  const way = (userAgent: string, over = {}) => installWay({ installed: false, hasPrompt: false, touchPoints: 0, userAgent, ...over });

  it("uses the browser's own dialog when there is one", () => expect(way(ANDROID, { hasPrompt: true })).toBe('prompt'));
  it('shows steps on phones without a dialog', () => {
    expect(way(ANDROID)).toBe('android');
    expect(way(IPHONE)).toBe('ios');
  });
  it('tells an iPad from a Mac', () => {
    expect(way(MAC, { touchPoints: 5 })).toBe('ios');
    expect(way(MAC)).toBe('none');
  });
  it('offers nothing once installed', () => expect(way(IPHONE, { installed: true })).toBe('none'));
});
