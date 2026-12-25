import type { ItemExemption, UnitType } from '../types';
import { round2 } from './reports';

/**
 * How much a unit weighs in the union's costs and votes (article 157 of the regulations): by its share of the land, with a commercial
 * or office metre counted twice. Until every unit's land share is known the units' own areas stand in for it: the two never mix.
 */
export const lawWeight = (u: { areaM2: number; landM2?: number; unitType: UnitType }, byLand = false) =>
  ((byLand ? u.landM2 : u.areaM2) ?? 0) * (u.unitType === 'apartment' ? 1 : 2);

/** Whether the land share of every unit of the building is written down. */
export const landKnown = (all: { landM2?: number }[]) => all.length > 0 && all.every((u) => (u.landM2 ?? 0) > 0);

/** Only exemptions the assembly decided on apply. */
export const inForce = (exemptions: ItemExemption[]) => exemptions.filter((x) => x.inForce !== false);

/** The units left out of an item. */
export function exemptUnits(exemptions: ItemExemption[], item: string): Set<string> {
  return new Set(inForce(exemptions).filter((x) => x.items.includes(item)).flatMap((x) => x.unitNumbers));
}

/** Shares of an amount that is already divided by weight: exact, before any rounding. */
export function portion(amount: number, weight: number, total: number): number {
  return total > 0 ? (amount * weight) / total : 0;
}

/** Rounded up to a sum people can pay in cash, so that the total never falls short. */
export const payable = (n: number, step = 5) => (n > 0 ? Math.ceil(round2(n) / step) * step : 0);
