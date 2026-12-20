import type { OccupantType, UnitOccupancy } from '../types';

/**
 * The unit's occupancy (owner_occupied / rented / vacant) is the source of truth for billing and reports.
 * Each member also says how they relate to their unit (resident / owner / tenant).
 * Returns the occupancy the members imply when it contradicts the unit's, otherwise null.
 */
export function suggestedOccupancy(current: UnitOccupancy, memberTypes: (OccupantType | null)[]): UnitOccupancy | null {
  if (memberTypes.includes('tenant')) return current === 'rented' ? null : 'rented';
  if (current === 'vacant' && memberTypes.includes('resident')) return 'owner_occupied';
  return null;
}
