import { describe, expect, it } from 'vitest';
import type { ExpenseCategory, FeeChange, ItemExemption } from '../../types';
import { computeUnitArrears, feeInMonth, holderPhone, unitReminders } from '../arrears';
import { feesFromBudget, historyAfter } from '../fees';
import { sideOf } from '../occupancy';
import { exemptUnits, landKnown, lawWeight, payable } from '../shares';

const cats = [
  { id: 'res', key: 'internal_residents' },
  { id: 'own', key: 'building_obligations' },
] as unknown as ExpenseCategory[];
const unit = (unitNumber: string, areaM2 = 100, unitType: 'apartment' | 'shop' | 'office' = 'apartment') => ({ unitNumber, areaM2, unitType });
const change = (untilMonth: string, fee: number, fund: 'residency' | 'owner' = 'residency', unitNumber = '1'): FeeChange => ({ unitNumber, fund, untilMonth, fee });
const lift: ItemExemption = { id: 'x', buildingId: 'b', items: ['elevator'], unitNumbers: ['1'], reason: '' };

describe('fees that changed', () => {
  const history = [change('2026-06', 150), change('2026-02', 100)];
  it('uses the fee each month had', () => {
    expect(['2026-01', '2026-02', '2026-03', '2026-06', '2026-07'].map((m) => feeInMonth(history, 200, m))).toEqual([100, 100, 150, 150, 200]);
  });
  it('leaves the months before a change as they were', () => {
    const row = (feeHistory: FeeChange[], targetMonth: string) =>
      computeUnitArrears({ units: [{ ...unit('1'), buildingId: 'b', monthlyFee: 200, ownerFee: 50, accessCode: '' }], transactions: [], categories: cats, feeHistory, targetMonth, startMonth: '2026-01' }).rows[0];
    expect(row(history, '2026-07')).toMatchObject({ monthlyFee: 200, residencyFees: 2 * 100 + 4 * 150 + 200, residencyArrears: 1000, ownerArrears: 350 });
    expect(row(history, '2026-02')).toMatchObject({ monthlyFee: 100, residencyArrears: 200 });
    expect(row([], '2026-07').residencyArrears).toBe(1400);
  });
  it('still charges past months after a fee stops', () => {
    const s = computeUnitArrears({ units: [{ ...unit('1'), buildingId: 'b', monthlyFee: 0, accessCode: '' }], transactions: [], categories: cats, feeHistory: [change('2026-02', 100)], targetMonth: '2026-04', startMonth: '2026-01' });
    expect(s.rows[0].residencyArrears).toBe(200);
  });
  it('keeps the first old fee of a month, and forgets them all from the start', () => {
    const one = historyAfter([], [{ unitNumber: '1', fund: 'residency', was: 100 }], '2026-05', false);
    expect(one).toEqual([change('2026-05', 100)]);
    expect(historyAfter(one, [{ unitNumber: '1', fund: 'residency', was: 120 }], '2026-05', false)).toEqual(one);
    expect(historyAfter([...one, change('2026-05', 9, 'owner')], [{ unitNumber: '1', fund: 'residency', was: 120 }], '2026-05', true)).toEqual([change('2026-05', 9, 'owner')]);
  });
});

describe('shares', () => {
  it('counts a commercial metre twice', () => {
    expect([lawWeight(unit('1')), lawWeight(unit('2', 100, 'shop')), lawWeight(unit('3', 60, 'office'))]).toEqual([100, 200, 120]);
  });
  it('finds who is left out of an item', () => {
    expect([...exemptUnits([lift], 'elevator')]).toEqual(['1']);
    expect(exemptUnits([lift], 'water').size).toBe(0);
    expect(exemptUnits([lift], '').size).toBe(0);
  });
  it('rounds up to payable sums', () => {
    expect([payable(0), payable(100), payable(100.01), payable(-3)]).toEqual([0, 100, 105, 0]);
  });
});

describe('fees from the budget', () => {
  const units = [unit('1'), unit('2'), unit('3', 100, 'shop')];
  const total = (f: ReturnType<typeof feesFromBudget>) => Object.values(f).reduce((s, x) => s + x.residency + x.owner, 0);
  it('covers the whole year', () => {
    for (const split of ['equal', 'law'] as const) {
      const f = feesFromBudget({ units, lines: { guard: 60000, elevator: 7000 }, otherIncome: 0, exemptions: [lift], split });
      expect(total(f) * 12).toBeGreaterThanOrEqual(67000);
    }
  });
  it('shares an item among those who are not left out', () => {
    const f = feesFromBudget({ units, lines: { elevator: 12000 }, otherIncome: 0, exemptions: [lift], split: 'equal' });
    expect([f['1'], f['2'], f['3']].map((x) => x.residency + x.owner)).toEqual([0, 500, 500]);
  });
  it('gives the shop two shares by the law, and takes off other income', () => {
    const f = feesFromBudget({ units, lines: { guard: 48000 }, otherIncome: 24000, exemptions: [], split: 'law' });
    expect(Object.values(f).map((x) => x.residency)).toEqual([500, 500, 1000]);
  });
  it('never drops an item that everyone is left out of', () => {
    const f = feesFromBudget({ units, lines: { elevator: 3600 }, otherIncome: 0, exemptions: [{ ...lift, unitNumbers: ['1', '2', '3'] }], split: 'equal' });
    expect(total(f)).toBe(300);
  });
});

describe('a unit is with its owner or its tenant', () => {
  it('gives each side of a rented unit its own debt', () => {
    expect([sideOf('rented', 'owner'), sideOf('rented', 'tenant'), sideOf('rented', 'resident')]).toEqual(['owner', 'residency', 'residency']);
    expect([sideOf('owner_occupied', 'owner'), sideOf('vacant', 'owner'), sideOf('owner_occupied', null)]).toEqual(['all', 'all', 'all']);
  });
  const row = (occupancy: 'rented' | 'owner_occupied') =>
    computeUnitArrears({
      units: [{ ...unit('1'), buildingId: 'b', monthlyFee: 200, ownerFee: 50, accessCode: '', occupancy, ownerPhone: '01000000001', tenantPhone: '01000000002' }],
      transactions: [], categories: cats, targetMonth: '2026-01', startMonth: '2026-01',
    }).rows[0];
  it('picks the number of whoever holds the unit', () => {
    expect(holderPhone(row('rented'))).toBe('01000000002');
    expect(holderPhone(row('owner_occupied'))).toBe('01000000001');
  });
  it('reminds each side of its own share only', () => {
    const [tenant, owner] = unitReminders(row('rented'), undefined, '2026-01');
    expect(tenant.url).toContain('/201000000002?');
    expect(owner.url).toContain('/201000000001?');
    expect(decodeURIComponent(tenant.url)).not.toContain('أصول العمارة');
    expect(decodeURIComponent(owner.url)).not.toContain('الإقامة');
    expect(unitReminders(row('owner_occupied'), undefined, '2026-01')).toHaveLength(1);
  });
});

it('weighs by the land share only once every unit has one', () => {
  const units = [{ areaM2: 100, landM2: 10, unitType: 'apartment' as const }, { areaM2: 50, landM2: 10, unitType: 'shop' as const }];
  expect(landKnown(units)).toBe(true);
  expect(units.map((u) => lawWeight(u, true))).toEqual([10, 20]);
  expect(landKnown([...units, { landM2: undefined }])).toBe(false);
  expect(units.map((u) => lawWeight(u))).toEqual([100, 100]);
});
