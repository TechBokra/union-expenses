import { describe, expect, it } from 'vitest';
import { computeUnitArrears, inferBillingStartMonth, isValidMonth, monthDiffInclusive } from '../arrears';
import type { ExpenseCategory, Transaction } from '../../types';

const cats = [
  { id: 'res', key: 'internal_residents' },
  { id: 'own', key: 'building_obligations' },
] as unknown as ExpenseCategory[];

let n = 0;
const pay = (unit: string, amount: number, date: string, categoryId = 'res', status: 'Paid' | 'Unpaid' = 'Paid'): Transaction => ({
  id: `t${++n}`,
  buildingId: 'b1',
  categoryId,
  type: 'income',
  date,
  description: '',
  amount,
  status,
  unitNumber: unit,
  createdBy: 'u',
  createdAt: date,
});

const unit = (unitNumber: string, monthlyFee: number, extra: Record<string, unknown> = {}) => ({
  buildingId: 'b1',
  unitNumber,
  areaM2: 100,
  monthlyFee,
  accessCode: 'X',
  ...extra,
});

describe('month helpers', () => {
  it('validates YYYY-MM', () => {
    expect(isValidMonth('2026-01')).toBe(true);
    expect(isValidMonth('2026-1')).toBe(false);
    expect(isValidMonth(undefined)).toBe(false);
  });

  it('counts months inclusively across years', () => {
    expect(monthDiffInclusive('2026-01', '2026-01')).toBe(1);
    expect(monthDiffInclusive('2025-11', '2026-02')).toBe(4);
    expect(monthDiffInclusive('2026-03', '2026-01')).toBe(0);
  });

  it('infers billing start from the earliest transaction unless set', () => {
    const txs = [pay('1', 100, '2026-03-05'), pay('1', 100, '2026-01-10')];
    expect(inferBillingStartMonth(txs, '2026-04')).toBe('2026-01');
    expect(inferBillingStartMonth(txs, '2026-04', '2026-02')).toBe('2026-02');
    expect(inferBillingStartMonth(txs, '2026-04', '2026-09')).toBe('2026-04');
  });
});

describe('computeUnitArrears', () => {
  it('marks a fully paid unit as paid with no arrears', () => {
    const s = computeUnitArrears({
      units: [unit('1', 200)],
      transactions: [pay('1', 200, '2026-01-03'), pay('1', 200, '2026-02-03')],
      categories: cats,
      targetMonth: '2026-02',
      startMonth: '2026-01',
    });
    const r = s.rows[0];
    expect(s.monthsCount).toBe(2);
    expect(r.cumulativeArrears).toBe(0);
    expect(r.monthState).toBe('paid');
    expect(s.collectionRateThisMonth).toBe(100);
  });

  it('accumulates arrears for missed months and counts overdue months', () => {
    const s = computeUnitArrears({
      units: [unit('1', 200)],
      transactions: [pay('1', 200, '2026-01-03')],
      categories: cats,
      targetMonth: '2026-03',
      startMonth: '2026-01',
    });
    const r = s.rows[0];
    expect(r.residencyArrears).toBe(400);
    expect(r.overdueMonths).toBe(2);
    expect(r.monthState).toBe('unpaid');
    expect(s.delinquentUnitsCount).toBe(1);
  });

  it('shows partial when something was paid this month but arrears remain', () => {
    const s = computeUnitArrears({
      units: [unit('1', 200)],
      transactions: [pay('1', 50, '2026-01-20')],
      categories: cats,
      targetMonth: '2026-01',
      startMonth: '2026-01',
    });
    expect(s.rows[0].monthState).toBe('partial');
    expect(s.rows[0].monthRemaining).toBe(150);
  });

  it('keeps the owners fund separate and adds special assessments to it', () => {
    const s = computeUnitArrears({
      units: [unit('1', 100, { ownerFee: 50 })],
      transactions: [pay('1', 100, '2026-01-02', 'res'), pay('1', 50, '2026-01-02', 'own')],
      categories: cats,
      specialAssessments: [{ perUnit: { '1': 300 } } as never],
      targetMonth: '2026-01',
      startMonth: '2026-01',
    });
    const r = s.rows[0];
    expect(r.residencyArrears).toBe(0);
    expect(r.ownerArrears).toBe(300);
    expect(r.specialAssessmentsDue).toBe(300);
  });

  it('ignores unpaid income and opening credit reduces debt', () => {
    const s = computeUnitArrears({
      units: [unit('1', 100, { residencyOpeningArrears: -100 })],
      transactions: [pay('1', 100, '2026-01-02', 'res', 'Unpaid')],
      categories: cats,
      targetMonth: '2026-02',
      startMonth: '2026-01',
    });
    expect(s.rows[0].totalPaid).toBe(0);
    expect(s.rows[0].residencyArrears).toBe(100);
  });
});
