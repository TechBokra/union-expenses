import { describe, expect, it } from 'vitest';
import { suggestedOccupancy } from '../occupancy';

describe('suggestedOccupancy', () => {
  it('suggests rented when a tenant is registered on the unit', () => {
    expect(suggestedOccupancy('owner_occupied', ['tenant'])).toBe('rented');
    expect(suggestedOccupancy('vacant', ['owner', 'tenant'])).toBe('rented');
    expect(suggestedOccupancy('rented', ['tenant'])).toBeNull();
  });

  it('suggests owner occupied when a resident lives in a unit marked vacant', () => {
    expect(suggestedOccupancy('vacant', ['resident'])).toBe('owner_occupied');
  });

  it('does not flag an owner who does not live in the unit', () => {
    expect(suggestedOccupancy('vacant', ['owner'])).toBeNull();
    expect(suggestedOccupancy('rented', ['owner'])).toBeNull();
    expect(suggestedOccupancy('owner_occupied', [null])).toBeNull();
  });
});
