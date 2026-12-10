import type { BuildingFinanceConfig, ExpenseCategory, Transaction, TxMeta, VaultType } from '../types';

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

export interface VaultSummaryItem {
  vault: VaultType;
  opening: number;
  inflow: number;
  outflow: number;
  balance: number;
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
  const sum = (xs: Transaction[]) => xs.reduce((s, t) => s + t.amount, 0);
  const income = sum(rows.filter((t) => t.type === 'income' && t.status === 'Paid'));
  const expense = sum(rows.filter((t) => t.type === 'expense' && t.status === 'Paid'));
  const unpaid = sum(rows.filter((t) => t.type === 'expense' && t.status === 'Unpaid'));
  return { opening, income, expense, balance: opening + income - expense, unpaid };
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

/** Physical money location summary (cash drawer vs bank/InstaPay vs emergency reserve). */
export function summarizeByVault(
  rows: Transaction[],
  txMeta: Record<string, TxMeta>,
  financeConfig: BuildingFinanceConfig,
): VaultSummaryItem[] {
  const vaults: VaultType[] = ['cash_drawer', 'bank_instapay', 'emergency_reserve'];
  const acc: Record<VaultType, { inflow: number; outflow: number }> = {
    cash_drawer: { inflow: 0, outflow: 0 },
    bank_instapay: { inflow: 0, outflow: 0 },
    emergency_reserve: { inflow: 0, outflow: 0 },
  };
  for (const t of rows) {
    if (t.status !== 'Paid') continue;
    const vault: VaultType = txMeta[t.id]?.vault ?? 'cash_drawer';
    if (t.type === 'income') acc[vault].inflow += t.amount;
    else acc[vault].outflow += t.amount;
  }
  return vaults.map((v) => {
    const opening = financeConfig.vaultOpening?.[v] ?? 0;
    const { inflow, outflow } = acc[v];
    return { vault: v, opening, inflow, outflow, balance: opening + inflow - outflow };
  });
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
