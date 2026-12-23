import type { BuildingFinanceConfig, ExpenseCategory, Transaction } from '../types';

/** Piastres are the smallest unit: drops the tiny errors that adding decimals leaves behind. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface Summary {
  opening: number;
  income: number;
  expense: number;
  balance: number;
  unpaid: number;
}

export interface FundSplit {
  residency: Summary;
  building: Summary;
}

export interface AnnualMonthRow {
  month: string; // YYYY-MM
  residencyIncome: number;
  residencyExpense: number;
  buildingIncome: number;
  buildingExpense: number;
  totalIncome: number;
  totalExpense: number;
  net: number;
}

export function summarize(rows: Transaction[], opening = 0): Summary {
  const sum = (xs: Transaction[]) => round2(xs.reduce((s, t) => s + t.amount, 0));
  const income = sum(rows.filter((t) => t.type === 'income' && t.status === 'Paid'));
  const expense = sum(rows.filter((t) => t.type === 'expense' && t.status === 'Paid'));
  const unpaid = sum(rows.filter((t) => t.type === 'expense' && t.status === 'Unpaid'));
  return { opening, income, expense, balance: round2(opening + income - expense), unpaid };
}

/** Splits building ledger into two independent funds: daily residency operations vs owners' capital/building obligations. */
export function summarizeByFund(
  rows: Transaction[],
  categories: ExpenseCategory[],
  financeConfig?: BuildingFinanceConfig,
): FundSplit {
  const residencyIds = new Set(categories.filter((c) => c.key === 'internal_residents').map((c) => c.id));
  const buildingIds = new Set(categories.filter((c) => c.key === 'building_obligations').map((c) => c.id));
  return {
    residency: summarize(
      rows.filter((t) => residencyIds.has(t.categoryId)),
      financeConfig?.residencyOpeningBalance ?? 0,
    ),
    building: summarize(
      rows.filter((t) => buildingIds.has(t.categoryId)),
      financeConfig?.buildingOpeningBalance ?? 0,
    ),
  };
}

/** The same funds over a period: the opening balance includes everything paid before it began. */
export function summarizePeriod(
  all: Transaction[],
  categories: ExpenseCategory[],
  config: BuildingFinanceConfig,
  from?: string,
  to?: string,
): FundSplit {
  const before = summarizeByFund(from ? all.filter((t) => t.date < from) : [], categories, config);
  return summarizeByFund(
    all.filter((t) => (!from || t.date >= from) && (!to || t.date <= to)),
    categories,
    { ...config, residencyOpeningBalance: before.residency.balance, buildingOpeningBalance: before.building.balance },
  );
}

/** Annual 12-month ledger & closing statement for a given YYYY year. */
export function summarizeAnnual(
  rows: Transaction[],
  categories: ExpenseCategory[],
  year: string,
): { months: AnnualMonthRow[]; totals: Omit<AnnualMonthRow, 'month'> } {
  const residencyIds = new Set(categories.filter((c) => c.key === 'internal_residents').map((c) => c.id));
  const months: AnnualMonthRow[] = Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    const inMonth = rows.filter((t) => t.date.startsWith(m) && t.status === 'Paid');
    const residencyIncome = inMonth
      .filter((t) => t.type === 'income' && residencyIds.has(t.categoryId))
      .reduce((s, t) => s + t.amount, 0);
    const residencyExpense = inMonth
      .filter((t) => t.type === 'expense' && residencyIds.has(t.categoryId))
      .reduce((s, t) => s + t.amount, 0);
    const buildingIncome = inMonth
      .filter((t) => t.type === 'income' && !residencyIds.has(t.categoryId))
      .reduce((s, t) => s + t.amount, 0);
    const buildingExpense = inMonth
      .filter((t) => t.type === 'expense' && !residencyIds.has(t.categoryId))
      .reduce((s, t) => s + t.amount, 0);
    const totalIncome = residencyIncome + buildingIncome;
    const totalExpense = residencyExpense + buildingExpense;
    return {
      month: m,
      residencyIncome,
      residencyExpense,
      buildingIncome,
      buildingExpense,
      totalIncome,
      totalExpense,
      net: totalIncome - totalExpense,
    };
  });

  const totals = months.reduce(
    (acc, r) => ({
      residencyIncome: acc.residencyIncome + r.residencyIncome,
      residencyExpense: acc.residencyExpense + r.residencyExpense,
      buildingIncome: acc.buildingIncome + r.buildingIncome,
      buildingExpense: acc.buildingExpense + r.buildingExpense,
      totalIncome: acc.totalIncome + r.totalIncome,
      totalExpense: acc.totalExpense + r.totalExpense,
      net: acc.net + r.net,
    }),
    {
      residencyIncome: 0,
      residencyExpense: 0,
      buildingIncome: 0,
      buildingExpense: 0,
      totalIncome: 0,
      totalExpense: 0,
      net: 0,
    },
  );
  return { months, totals };
}

/** Money that really moved, per month and category, oldest month first. Unpaid bills are left out, as in every balance. */
export function byMonthAndCategory(rows: Transaction[]) {
  const out = new Map<string, Map<string, { income: number; expense: number }>>();
  for (const t of rows) {
    if (t.status !== 'Paid') continue;
    const m = t.date.slice(0, 7);
    if (!out.has(m)) out.set(m, new Map());
    const cats = out.get(m)!;
    const cur = cats.get(t.categoryId) ?? { income: 0, expense: 0 };
    cur[t.type] = round2(cur[t.type] + t.amount);
    cats.set(t.categoryId, cur);
  }
  return [...out.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}
