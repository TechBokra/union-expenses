import { mutate } from '../data';
import { supabase } from '../data/supabase';
import type { FeeFund, OccupantType, UnitOccupancy } from '../types';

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

/** What a person answers for in a unit: all of it, or in a rented unit only the tenant's fees or only the owner's share. */
export function sideOf(occupancy: UnitOccupancy, type?: OccupantType | null): 'all' | FeeFund {
  if (type === 'tenant') return 'residency';
  if (occupancy !== 'rented') return 'all';
  return type === 'owner' ? 'owner' : 'residency';
}

/** The tenant left: their accounts lose the unit, and it goes back to its owner or is left empty. Its records stay. */
export async function endTenancy(buildingId: string, unitNumber: string, occupancy: UnitOccupancy) {
  await mutate(async () => {
    if (!supabase) return import('../demo/queries').then((d) => d.endTenancy(buildingId, unitNumber));
    const { error } = await supabase.rpc('end_tenancy', { p_building: buildingId, p_unit: unitNumber, p_occupancy: occupancy });
    if (error) throw new Error(error.message);
  });
}
