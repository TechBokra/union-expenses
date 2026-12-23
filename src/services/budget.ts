import type { Budget, RecurringExpense, Transaction, TxMeta } from '../types';
import { ALL_ITEMS, itemOf } from './expenseItems';
import { dueMonths, spendingByItem } from './fund';
import { round2 } from './reports';

export type LineState = 'ok' | 'near' | 'over' | 'unplanned';

export interface BudgetLine {
  item: string;
  planned: number;
  paid: number;
  /** Recorded but not paid yet. It counts against the plan, because it will be paid. */
  owed: number;
  /** Planned minus paid and owed; negative when the item went over. */
  left: number;
  /** Used part of the plan in percent; null when nothing was planned. */
  percent: number | null;
  state: LineState;
}

export interface BudgetReport {
  lines: BudgetLine[];
  planned: number;
  paid: number;
  owed: number;
  left: number;
  /** What the monthly fees should bring in this year, if every unit pays. */
  feesExpected: number;
  feeMonths: number;
  incomeExpected: number;
  incomeReceived: number;
  /** Expected income minus the plan: negative means the fees don't cover it. */
  gap: number;
}

const NEAR = 90;

/** Months of the year in which fees are due: all twelve, or from the month billing started in. */
export function feeMonthsIn(year: number, billingStart: string): number {
  if (!billingStart || billingStart < `${year}-01`) return 12;
  if (billingStart > `${year}-12`) return 0;
  return 13 - Number(billingStart.slice(5, 7));
}

export const sumFees = (units: { monthlyFee: number; ownerFee: number }[]) => round2(units.reduce((s, u) => s + u.monthlyFee + u.ownerFee, 0));

export function budgetReport(p: {
  year: number;
  budget?: Pick<Budget, 'lines' | 'otherIncome'>;
  transactions: Transaction[];
  meta: Record<string, TxMeta>;
  /** The monthly fees of all units together. */
  monthlyFees: number;
  billingStart: string;
}): BudgetReport {
  const inYear = p.transactions.filter((t) => t.date.startsWith(`${p.year}-`));
  const paid = new Map<string, number>();
  const owed = new Map<string, number>();
  let incomeReceived = 0;
  for (const t of inYear) {
    if (t.type === 'income') {
      if (t.status === 'Paid') incomeReceived += t.amount;
      continue;
    }
    const item = itemOf(t, p.meta[t.id]);
    const target = t.status === 'Paid' ? paid : owed;
    target.set(item, round2((target.get(item) ?? 0) + t.amount));
  }
  const lines = ALL_ITEMS.map(({ key }): BudgetLine => {
    const planned = p.budget?.lines[key] ?? 0;
    const a = paid.get(key) ?? 0;
    const o = owed.get(key) ?? 0;
    const used = round2(a + o);
    const percent = planned > 0 ? Math.round((used / planned) * 100) : null;
    return {
      item: key,
      planned,
      paid: a,
      owed: o,
      left: round2(planned - used),
      percent,
      state: planned <= 0 ? 'unplanned' : used > planned ? 'over' : used >= (planned * NEAR) / 100 ? 'near' : 'ok',
    };
  }).filter((l) => l.planned > 0 || l.paid > 0 || l.owed > 0);

  const sum = (f: (l: BudgetLine) => number) => round2(lines.reduce((s, l) => s + f(l), 0));
  const planned = sum((l) => l.planned);
  const feeMonths = feeMonthsIn(p.year, p.billingStart);
  const feesExpected = round2(p.monthlyFees * feeMonths);
  const incomeExpected = round2(feesExpected + (p.budget?.otherIncome ?? 0));
  return {
    lines,
    planned,
    paid: sum((l) => l.paid),
    owed: sum((l) => l.owed),
    left: sum((l) => l.left),
    feesExpected,
    feeMonths,
    incomeExpected,
    incomeReceived: round2(incomeReceived),
    gap: round2(incomeExpected - planned),
  };
}

const upTo100 = (n: number) => Math.ceil(n / 100) * 100;

/**
 * A first draft of a year's plan: repeating expenses at their known cost, and every other item at
 * what was paid the year before plus 10%, rounded up to the next hundred.
 */
export function suggestBudget(
  year: number,
  transactions: Transaction[],
  meta: Record<string, TxMeta>,
  recurring: RecurringExpense[],
): Record<string, number> {
  const lines: Record<string, number> = {};
  const last = transactions.filter((t) => t.date.startsWith(`${year - 1}-`));
  for (const { item, amount } of spendingByItem(last, meta)) lines[item] = upTo100(round2(amount * 1.1));
  const known: Record<string, number> = {};
  for (const r of recurring) {
    if (r.active) known[r.item] = round2((known[r.item] ?? 0) + r.amount * dueMonths(r, `${year}-01`, `${year}-12`).length);
  }
  for (const [item, amount] of Object.entries(known)) if (amount > 0) lines[item] = Math.max(lines[item] ?? 0, amount);
  return lines;
}
