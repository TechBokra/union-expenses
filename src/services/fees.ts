import { api, mutate, useSharedQuery } from '../data';
import { supabase } from '../data/supabase';
import type { ExtendedUnit } from '../hooks';
import type { FeeFund, FeeChange, ItemExemption, UnitType } from '../types';
import { itemInfo } from './expenseItems';
import { exemptUnits, landKnown, lawWeight, payable, portion } from './shares';
import { updateBuildingOps } from './unionOps';

export type FeeRow = Record<FeeFund, number>;
export type FeeSplit = 'equal' | 'law';

/**
 * The monthly fee every unit needs to pay to cover a year's budget. Each item is shared among the units that are not left out of it,
 * and other expected income lowers every unit's part.
 */
export function feesFromBudget(p: {
  units: Pick<ExtendedUnit, 'unitNumber' | 'areaM2' | 'landM2' | 'unitType'>[];
  lines: Record<string, number>;
  otherIncome: number;
  exemptions: ItemExemption[];
  split: FeeSplit;
}): Record<string, FeeRow> {
  const sums: Record<string, FeeRow> = Object.fromEntries(p.units.map((u) => [u.unitNumber, { residency: 0, owner: 0 }]));
  const byLand = landKnown(p.units);
  let total = 0;
  for (const [item, yearly] of Object.entries(p.lines)) {
    if (!(yearly > 0)) continue;
    const out = exemptUnits(p.exemptions, item);
    // An item everyone is left out of still has to be paid for.
    const sharing = p.units.some((u) => !out.has(u.unitNumber)) ? p.units.filter((u) => !out.has(u.unitNumber)) : p.units;
    const weight = (u: (typeof p.units)[number]) => (p.split === 'law' ? lawWeight(u, byLand) : 1);
    const weights = sharing.reduce((s, u) => s + weight(u), 0);
    const fund: FeeFund = itemInfo(item).fund === 'building_obligations' ? 'owner' : 'residency';
    total += yearly;
    for (const u of sharing) sums[u.unitNumber][fund] += portion(yearly / 12, weight(u), weights);
  }
  const left = total > 0 ? Math.max(0, 1 - p.otherIncome / total) : 0;
  return Object.fromEntries(Object.entries(sums).map(([u, f]) => [u, { residency: payable(f.residency * left), owner: payable(f.owner * left) }]));
}

/** One average from the city, as the server gives it: always of five other buildings or more. */
export interface CityFee {
  unitType: UnitType;
  fund: FeeFund;
  fee: number;
  buildings: number;
}

/** What units elsewhere in the city pay on average. Empty while there are too few buildings to tell. */
export function useCityFees(buildingId: string, enabled: boolean): CityFee[] {
  return useSharedQuery(
    ['city-fees', buildingId, enabled],
    async () => {
      if (!enabled || !buildingId) return [];
      if (!supabase) return import('../demo/queries').then((d) => d.cityFees());
      const { data, error } = await supabase.rpc('fee_guide', { p_building: buildingId });
      if (error) throw new Error(error.message);
      return data as CityFee[];
    },
    [] as CityFee[],
  );
}

const lastMonth = () => {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** The history after some fees change. Mirrors save_unit_fees() in the database, for the demo. */
export function historyAfter(history: FeeChange[], changes: { unitNumber: string; fund: FeeFund; was: number }[], untilMonth: string, fromStart: boolean): FeeChange[] {
  let next = history;
  for (const { unitNumber, fund, was } of changes) {
    const same = (h: FeeChange) => h.unitNumber === unitNumber && h.fund === fund;
    if (fromStart) next = next.filter((h) => !same(h));
    else if (!next.some((h) => same(h) && h.untilMonth === untilMonth)) next = [...next, { unitNumber, fund, untilMonth, fee: was }];
  }
  return next;
}

/** Saves changed fees. They start this month and past months stay as they were, unless `fromStart`. */
export async function saveFees(buildingId: string, rows: { unitNumber: string; was: FeeRow; now: FeeRow }[], fromStart: boolean) {
  if (!rows.length) return;
  if (supabase) {
    const { error } = await supabase.rpc('save_unit_fees', {
      p_building: buildingId,
      p_rows: rows.map((r) => ({ unit: r.unitNumber, ...r.now })),
      p_from_start: fromStart,
    });
    if (error) throw new Error(error.message);
    return;
  }
  const saved = new Map((await api.listUnits(buildingId)).map((u) => [u.unitNumber, u]));
  await mutate(() =>
    api.saveUnits(rows.map((r) => ({ buildingId, unitNumber: r.unitNumber, areaM2: saved.get(r.unitNumber)?.areaM2 ?? 0, monthlyFee: r.now.residency }))),
  );
  const changes = rows.flatMap((r) => (['residency', 'owner'] as const).filter((f) => r.was[f] !== r.now[f]).map((fund) => ({ unitNumber: r.unitNumber, fund, was: r.was[fund] })));
  updateBuildingOps(buildingId, (cur) => ({ ...cur, feeHistory: historyAfter(cur.feeHistory, changes, lastMonth(), fromStart) }));
}
