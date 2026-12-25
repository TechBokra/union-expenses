import type { ItemExemption, UnitType } from '../types';
import { round2 } from './reports';

/**
 * How much a unit weighs in the union's costs and votes (article 157 of the regulations): by its share of the land, with a commercial
 * or office metre counted twice. The unit's own area stands in for its land share, which grows with it.
 */
export const lawWeight = (u: { areaM2: number; unitType: UnitType }) => u.areaM2 * (u.unitType === 'apartment' ? 1 : 2);

/** The units left out of an item. */
export function exemptUnits(exemptions: ItemExemption[], item: string): Set<string> {
  return new Set(exemptions.filter((x) => x.items.includes(item)).flatMap((x) => x.unitNumbers));
}

/** Shares of an amount that is already divided by weight: exact, before any rounding. */
export function portion(amount: number, weight: number, total: number): number {
  return total > 0 ? (amount * weight) / total : 0;
}

/** Rounded up to a sum people can pay in cash, so that the total never falls short. */
export const payable = (n: number, step = 5) => (n > 0 ? Math.ceil(round2(n) / step) * step : 0);
