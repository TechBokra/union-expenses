import { expect, it } from 'vitest';
import { linkOrigin, MAIN_ORIGIN } from '../mode';

it('links sent from the first address carry the main one, other hosts keep their own', () => {
  expect(linkOrigin('https://union-expenses.vercel.app')).toBe(MAIN_ORIGIN);
  expect(linkOrigin(MAIN_ORIGIN)).toBe(MAIN_ORIGIN);
  expect(linkOrigin('http://localhost:3000')).toBe('http://localhost:3000');
});
