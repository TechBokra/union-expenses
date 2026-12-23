import { describe, expect, it } from 'vitest';
import { fetchAll } from '../../data/fetchAll';
import type { BuildingFinanceConfig, ExpenseCategory, RecurringExpense, Transaction, TxMeta, VaultTransfer } from '../../types';
import { budgetReport, sumFees, feeMonthsIn, suggestBudget } from '../budget';
import { guessItem, itemOf } from '../expenseItems';
import { dueMonths, fundMovements, fundPosition, pendingRecurring, spendingByItem, supplierDebts } from '../fund';
import { summarizeByFund, summarizePeriod } from '../reports';

const cats: ExpenseCategory[] = [
  { id: 'r', key: 'internal_residents', name: 'سكان' },
  { id: 'b', key: 'building_obligations', name: 'ملاك' },
];
const config = {
  residencyOpeningBalance: 1000,
  buildingOpeningBalance: 500,
  vaultOpening: { cash_drawer: 400, bank_instapay: 1100, emergency_reserve: 0 },
} as BuildingFinanceConfig;

let n = 0;
const tx = (p: Partial<Transaction>): Transaction => ({
  id: `t${++n}`,
  buildingId: 'x',
  categoryId: 'r',
  type: 'expense',
  date: '2026-05-10',
  description: 'نظافة',
  amount: 100,
  status: 'Paid',
  createdBy: 'u',
  createdAt: '2026-05-10T10:00:00Z',
  ...p,
});
const meta = (p: Partial<TxMeta>) => p as TxMeta;
const move = (p: Partial<VaultTransfer>) =>
  ({ id: `m${++n}`, buildingId: 'x', fromVault: 'cash_drawer', toVault: 'bank_instapay', amount: 50, date: '2026-05-12', note: '', createdAt: '2026-05-12T10:00:00Z', ...p }) as VaultTransfer;

const sum = (p: ReturnType<typeof fundPosition>) => Math.round((p.places.reduce((s, x) => s + x.balance, 0) + p.unplaced) * 100) / 100;

describe('fundPosition', () => {
  const rows = [
    tx({ id: 'a', type: 'income', amount: 300.1 }),
    tx({ id: 'b', amount: 100.2, categoryId: 'b' }),
    tx({ id: 'c', amount: 999, status: 'Unpaid' }),
  ];
  const m = { a: meta({ vault: 'bank_instapay' }) };

  it('adds paid money only, and records without a place are cash', () => {
    const p = fundPosition(rows, m, config, []);
    expect(p.total).toBe(1699.9);
    expect(p.places.map((x) => x.balance)).toEqual([299.8, 1400.1, 0]);
    expect(p.unplaced).toBe(0);
  });
  it('is the same balance as the two funds together', () => {
    const f = summarizeByFund(rows, cats, config);
    expect(Math.round((f.residency.balance + f.building.balance) * 100) / 100).toBe(fundPosition(rows, m, config, []).total);
  });
  it('a transfer changes the places and never the total', () => {
    const p = fundPosition(rows, m, config, [move({ amount: 200 }), move({ amount: 0.55, fromVault: 'bank_instapay', toVault: 'emergency_reserve' })]);
    expect(p.total).toBe(1699.9);
    expect(p.places.map((x) => x.balance)).toEqual([99.8, 1599.55, 0.55]);
    expect(sum(p)).toBe(p.total);
  });
  it('shows opening money that has no place instead of hiding it', () => {
    const p = fundPosition(rows, m, { ...config, vaultOpening: { cash_drawer: 0, bank_instapay: 0, emergency_reserve: 0 } }, []);
    expect(p.unplaced).toBe(1500);
    expect(sum(p)).toBe(p.total);
  });
  it('does not gather decimal errors over many records', () => {
    const many = Array.from({ length: 3000 }, () => tx({ type: 'income', amount: 0.1 }));
    expect(fundPosition(many, {}, config, []).total).toBe(1800);
  });
});

describe('fundMovements', () => {
  const rows = [
    tx({ id: 'a', type: 'income', amount: 300, date: '2026-05-01' }),
    tx({ id: 'b', amount: 120, date: '2026-05-20' }),
    tx({ id: 'c', amount: 5, status: 'Unpaid' }),
  ];
  const t = [move({ id: 'm', amount: 50 })];
  it('ends at the balance shown, for the whole fund and for each place', () => {
    const p = fundPosition(rows, {}, config, t);
    expect(fundMovements(rows, {}, config, t)[0].after).toBe(p.total);
    expect(fundMovements(rows, {}, config, t, 'cash_drawer')[0].after).toBe(p.places[0].balance);
    expect(fundMovements(rows, {}, config, t, 'bank_instapay')[0].after).toBe(p.places[1].balance);
  });
  it('lists the newest first and leaves out unpaid bills', () => {
    expect(fundMovements(rows, {}, config, t).map((x) => x.id)).toEqual(['b', 'm', 'a']);
  });
});

describe('expense items', () => {
  it.each([
    ['كهرباء السلم', 'electricity'],
    ['صيانة المصعد', 'elevator'],
    ['تصليح عطل الأسانسير', 'elevator_repair'],
    ['أجر البواب عن 2026-05', 'guard'],
    ['نظافة', 'cleaning'],
    ['مياه', 'water'],
    ['حاجة غريبة', 'other'],
  ])('%s → %s', (d, item) => expect(guessItem(d)).toBe(item));
  it('a chosen item wins over the description; an unknown one is ignored', () => {
    expect(itemOf({ description: 'نظافة' }, { item: 'water' })).toBe('water');
    expect(itemOf({ description: 'نظافة' }, { item: 'gone' })).toBe('cleaning');
  });
  it('groups spending and debts', () => {
    const rows = [tx({ amount: 10 }), tx({ amount: 5.5 }), tx({ amount: 20, description: 'مياه' }), tx({ id: 'o1', amount: 7, status: 'Unpaid' }), tx({ id: 'o2', amount: 8, status: 'Unpaid' })];
    expect(spendingByItem(rows, {})).toEqual([
      { item: 'water', amount: 20 },
      { item: 'cleaning', amount: 15.5 },
    ]);
    const d = supplierDebts(rows, { o1: meta({ supplier: 'شركة' }), o2: meta({ supplier: ' شركة ' }) });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ supplier: 'شركة', total: 15 });
  });
});

const rec = (p: Partial<RecurringExpense>): RecurringExpense => ({
  id: 'g',
  buildingId: 'x',
  name: 'أجر البواب',
  item: 'guard',
  categoryKey: 'internal_residents',
  amount: 2000,
  everyMonths: 1,
  startMonth: '2026-10',
  supplier: '',
  active: true,
  createdAt: '',
  ...p,
});

describe('repeating expenses', () => {
  it('falls due across the end of a year', () => {
    expect(dueMonths(rec({ everyMonths: 3, startMonth: '2026-08' }), '2026-09', '2027-05')).toEqual(['2026-11', '2027-02', '2027-05']);
  });
  it('waits only for months not recorded, and not when stopped', () => {
    const done = { t: meta({ recurringId: 'g', recurringMonth: '2026-11' }) };
    expect(pendingRecurring([rec({})], done, '2026-12').map((x) => x.month)).toEqual(['2026-10', '2026-12']);
    expect(pendingRecurring([rec({ active: false })], {}, '2026-12')).toEqual([]);
    expect(pendingRecurring([rec({ startMonth: '2027-01' })], {}, '2026-12')).toEqual([]);
  });
});

describe('budget', () => {
  const units = [
    { monthlyFee: 100, ownerFee: 50 },
    { monthlyFee: 100, ownerFee: 0 },
  ];
  it('counts the months fees are due in', () => {
    expect(feeMonthsIn(2026, '')).toBe(12);
    expect(feeMonthsIn(2026, '2025-03')).toBe(12);
    expect(feeMonthsIn(2026, '2026-10')).toBe(3);
    expect(feeMonthsIn(2026, '2027-01')).toBe(0);
  });
  it('compares the plan with paid and owed, within the year only', () => {
    const r = budgetReport({
      year: 2026,
      budget: { lines: { cleaning: 200, water: 100, guard: 1000 }, otherIncome: 100 },
      transactions: [
        tx({ amount: 150 }),
        tx({ amount: 60, status: 'Unpaid' }),
        tx({ amount: 900, date: '2025-12-31' }),
        tx({ amount: 95, description: 'مياه' }),
        tx({ amount: 30, description: 'كهرباء' }),
        tx({ type: 'income', amount: 400 }),
      ],
      meta: {},
      monthlyFees: sumFees(units),
      billingStart: '2026-01',
    });
    const line = (k: string) => r.lines.find((l) => l.item === k);
    expect(line('cleaning')).toMatchObject({ paid: 150, owed: 60, left: -10, state: 'over' });
    expect(line('water')).toMatchObject({ state: 'near', percent: 95 });
    expect(line('guard')).toMatchObject({ state: 'ok', left: 1000 });
    expect(line('electricity')).toMatchObject({ state: 'unplanned', percent: null });
    expect(r).toMatchObject({ planned: 1300, feesExpected: 3000, incomeExpected: 3100, incomeReceived: 400, gap: 1800 });
  });
  it('spending exactly the plan is not over it', () => {
    const r = budgetReport({ year: 2026, budget: { lines: { cleaning: 100 }, otherIncome: 0 }, transactions: [tx({ amount: 100 })], meta: {}, monthlyFees: 0, billingStart: '' });
    expect(r.lines[0].state).toBe('near');
  });
  it('suggests known repeating costs, and last year plus 10% for the rest', () => {
    const s = suggestBudget(2027, [tx({ amount: 1000 }), tx({ amount: 500, date: '2025-01-01' })], {}, [rec({}), rec({ id: 'h', item: 'elevator', amount: 600, everyMonths: 3, startMonth: '2027-02' })]);
    expect(s).toEqual({ cleaning: 1100, guard: 24000, elevator: 2400 });
  });
});

describe('summarizePeriod', () => {
  const rows = [
    tx({ type: 'income', amount: 200, date: '2026-01-10' }),
    tx({ amount: 50, date: '2026-02-10' }),
    tx({ amount: 30, date: '2026-03-10' }),
  ];
  it('carries what came before into the opening balance', () => {
    const p = summarizePeriod(rows, cats, config, '2026-02-01', '2026-02-28');
    expect(p.residency).toMatchObject({ opening: 1200, income: 0, expense: 50, balance: 1150 });
    expect(p.building.balance).toBe(500);
  });
  it('without dates is the balance everywhere else', () => {
    expect(summarizePeriod(rows, cats, config)).toEqual(summarizeByFund(rows, cats, config));
  });
});

describe('fetchAll', () => {
  const source = (size: number) => (from: number, to: number) =>
    Promise.resolve({ data: Array.from({ length: size }, (_, i) => i).slice(from, to + 1), error: null });
  it.each([0, 999, 1000, 2500])('reads all %i rows', async (size) => expect(await fetchAll(source(size))).toHaveLength(size));
  it('fails instead of returning part of the rows', async () => {
    await expect(fetchAll(() => Promise.resolve({ data: null, error: { message: 'no' } }))).rejects.toThrow('no');
  });
});
