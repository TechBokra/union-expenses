import { db } from '../db';
import type { Filters } from '../store/filters';
import type { Transaction } from '../types';

export async function filterTransactions(buildingId: string, f: Filters) {
  const rows = await db.transactions
    .where('[buildingId+date]')
    .between([buildingId, f.from || '0000-00-00'], [buildingId, f.to || '9999-12-31'], true, true)
    .toArray();
  const q = f.q?.trim();
  return rows
    .filter(
      (t) =>
        (!f.categoryId || t.categoryId === f.categoryId) &&
        (!f.status || t.status === f.status) &&
        (!f.type || t.type === f.type) &&
        (!q || t.description.includes(q) || t.unitNumber === q),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export interface Summary {
  income: number;
  expense: number;
  balance: number;
  unpaid: number;
}

export function summarize(rows: Transaction[]): Summary {
  const sum = (xs: Transaction[]) => xs.reduce((s, t) => s + t.amount, 0);
  const income = sum(rows.filter((t) => t.type === 'income'));
  const expense = sum(rows.filter((t) => t.type === 'expense'));
  const unpaid = sum(rows.filter((t) => t.type === 'expense' && t.status === 'Unpaid'));
  return { income, expense, balance: income - expense, unpaid };
}

/** Totals per category and month: { '2026-12': { catId: { income, expense } } } */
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
