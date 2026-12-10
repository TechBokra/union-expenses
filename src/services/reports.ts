import type { ExpenseCategory, Transaction } from '../types';

export interface Summary {
  income: number;
  expense: number;
  balance: number;
  unpaid: number;
}

export interface FundSplit {
  residency: Summary;
  building: Summary;
}

export function summarize(rows: Transaction[]): Summary {
  const sum = (xs: Transaction[]) => xs.reduce((s, t) => s + t.amount, 0);
  const income = sum(rows.filter((t) => t.type === 'income'));
  const expense = sum(rows.filter((t) => t.type === 'expense'));
  const unpaid = sum(rows.filter((t) => t.type === 'expense' && t.status === 'Unpaid'));
  return { income, expense, balance: income - expense, unpaid };
}

/** Splits building ledger into two independent funds: daily residency operations vs owners' capital/building obligations. */
export function summarizeByFund(rows: Transaction[], categories: ExpenseCategory[]): FundSplit {
  const residencyIds = new Set(categories.filter((c) => c.key === 'internal_residents').map((c) => c.id));
  const buildingIds = new Set(categories.filter((c) => c.key === 'building_obligations').map((c) => c.id));
  return {
    residency: summarize(rows.filter((t) => residencyIds.has(t.categoryId))),
    building: summarize(rows.filter((t) => buildingIds.has(t.categoryId))),
  };
}

/** Totals per month and category, oldest month first. */
export function byMonthAndCategory(rows: Transaction[]) {
  const out = new Map<string, Map<string, { income: number; expense: number }>>();
  for (const t of rows) {
    const m = t.date.slice(0, 7);
    if (!out.has(m)) out.set(m, new Map());
    const cats = out.get(m)!;
    const cur = cats.get(t.categoryId) ?? { income: 0, expense: 0 };
    cur[t.type] += t.amount;
    cats.set(t.categoryId, cur);
  }
  return [...out.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}
