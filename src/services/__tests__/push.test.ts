import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { pushState as PushState } from '../push';

let pushState: typeof PushState;
beforeAll(async () => {
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  ({ pushState } = await import('../push'));
});

const phone = { supported: true, ios: false, installed: false, permission: 'default', subscribed: false };

describe('where a device stands with notifications', () => {
  it('asks iPhone users to install first, whatever the browser says it supports', () => {
    expect(pushState({ ...phone, ios: true, supported: false })).toBe('install');
    expect(pushState({ ...phone, ios: true, installed: true })).toBe('off');
  });
  it('is on only with both the permission and an address', () => {
    expect(pushState({ ...phone, permission: 'granted' })).toBe('off');
    expect(pushState({ ...phone, permission: 'granted', subscribed: true })).toBe('on');
    expect(pushState({ ...phone, permission: 'denied', subscribed: true })).toBe('denied');
  });
  it('stays away where it cannot work', () => expect(pushState({ ...phone, supported: false })).toBe('none'));
});
