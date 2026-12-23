import type { BuildingFinanceConfig, RecurringExpense, Transaction, TxMeta, VaultTransfer, VaultType } from '../types';
import { VAULTS } from '../types';
import { itemOf } from './expenseItems';
import { round2 } from './reports';

/** Where a paid transaction's money sits; records saved without a place are cash, as everywhere in the app. */
export const vaultOf = (txId: string, meta: Record<string, TxMeta>): VaultType => meta[txId]?.vault ?? 'cash_drawer';

export interface PlaceBalance {
  vault: VaultType;
  opening: number;
  inflow: number;
  outflow: number;
  /** Moved in from the union's other places, minus moved out. */
  moved: number;
  balance: number;
}

export interface FundPosition {
  /** The union's balance: the one figure every screen shows. */
  total: number;
  places: PlaceBalance[];
  /** The part of the total not placed anywhere yet, when the two sets of opening balances differ. Usually 0. */
  unplaced: number;
}

/** The whole balance and where it is. The places and the unplaced part always add up to the total. */
export function fundPosition(
  rows: Transaction[],
  meta: Record<string, TxMeta>,
  config: BuildingFinanceConfig,
  transfers: VaultTransfer[],
): FundPosition {
  const places = VAULTS.map((vault): PlaceBalance => {
    const opening = config.vaultOpening?.[vault] ?? 0;
    let inflow = 0;
    let outflow = 0;
    let moved = 0;
    for (const t of rows) {
      if (t.status !== 'Paid' || vaultOf(t.id, meta) !== vault) continue;
      if (t.type === 'income') inflow += t.amount;
      else outflow += t.amount;
    }
    for (const x of transfers) {
      if (x.toVault === vault) moved += x.amount;
      if (x.fromVault === vault) moved -= x.amount;
    }
    return {
      vault,
      opening,
      inflow: round2(inflow),
      outflow: round2(outflow),
      moved: round2(moved),
      balance: round2(opening + inflow - outflow + moved),
    };
  });
  const total = round2(
    rows.reduce(
      (s, t) => (t.status !== 'Paid' ? s : t.type === 'income' ? s + t.amount : s - t.amount),
      config.residencyOpeningBalance + config.buildingOpeningBalance,
    ),
  );
  return { total, places, unplaced: round2(total - places.reduce((s, p) => s + p.balance, 0)) };
}

export interface Movement {
  id: string;
  date: string;
  title: string;
  kind: 'income' | 'expense' | 'transfer';
  /** Change in the balance being shown: a transfer changes one place but not the total. */
  change: number;
  amount: number;
  /** The balance right after this movement. */
  after: number;
  from?: VaultType;
  to?: VaultType;
}

/** Everything that went in or out, newest first, for the whole fund or for one place. */
export function fundMovements(
  rows: Transaction[],
  meta: Record<string, TxMeta>,
  config: BuildingFinanceConfig,
  transfers: VaultTransfer[],
  place?: VaultType,
): Movement[] {
  const all: (Omit<Movement, 'after'> & { at: string })[] = [];
  for (const t of rows) {
    const vault = vaultOf(t.id, meta);
    if (t.status !== 'Paid' || (place && vault !== place)) continue;
    const income = t.type === 'income';
    all.push({
      id: t.id,
      date: t.date,
      at: t.createdAt,
      title: t.description,
      kind: t.type,
      amount: t.amount,
      change: income ? t.amount : -t.amount,
      ...(income ? { to: vault } : { from: vault }),
    });
  }
  for (const x of transfers) {
    if (place && x.fromVault !== place && x.toVault !== place) continue;
    all.push({
      id: x.id,
      date: x.date,
      at: x.createdAt,
      title: x.note || 'نقل فلوس',
      kind: 'transfer',
      amount: x.amount,
      change: !place ? 0 : x.toVault === place ? x.amount : -x.amount,
      from: x.fromVault,
      to: x.toVault,
    });
  }
  all.sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  let after = place ? (config.vaultOpening?.[place] ?? 0) : config.residencyOpeningBalance + config.buildingOpeningBalance;
  return all
    .map(({ at: _at, ...m }) => {
      after = round2(after + m.change);
      return { ...m, after };
    })
    .reverse();
}

/** Unpaid expenses grouped by who is owed, largest first. */
export function supplierDebts(rows: Transaction[], meta: Record<string, TxMeta>) {
  const by = new Map<string, Transaction[]>();
  for (const t of rows) {
    if (t.type !== 'expense' || t.status !== 'Unpaid') continue;
    const name = meta[t.id]?.supplier?.trim() ?? '';
    by.set(name, [...(by.get(name) ?? []), t]);
  }
  return [...by.entries()]
    .map(([supplier, bills]) => ({
      supplier,
      bills: bills.sort((a, b) => a.date.localeCompare(b.date)),
      total: round2(bills.reduce((s, t) => s + t.amount, 0)),
    }))
    .sort((a, b) => b.total - a.total);
}

/** Paid spending per item, largest first. */
export function spendingByItem(rows: Transaction[], meta: Record<string, TxMeta>) {
  const by = new Map<string, number>();
  for (const t of rows) {
    if (t.type !== 'expense' || t.status !== 'Paid') continue;
    const item = itemOf(t, meta[t.id]);
    by.set(item, round2((by.get(item) ?? 0) + t.amount));
  }
  return [...by.entries()].map(([item, amount]) => ({ item, amount })).sort((a, b) => b.amount - a.amount);
}

/* ---------- Repeating expenses ---------- */
const monthNo = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const monthOf = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;

/** The months a repeating expense falls due in, between two months (both included). */
export function dueMonths(r: Pick<RecurringExpense, 'startMonth' | 'everyMonths'>, from: string, to: string): string[] {
  const start = monthNo(r.startMonth);
  const out: string[] = [];
  for (let n = start; n <= monthNo(to); n += r.everyMonths) if (n >= monthNo(from)) out.push(monthOf(n));
  return out;
}

/** What is due up to this month and not recorded yet, oldest first. */
export function pendingRecurring(list: RecurringExpense[], meta: Record<string, TxMeta>, month: string) {
  const done = new Set(Object.values(meta).map((m) => m.recurringId && `${m.recurringId}|${m.recurringMonth}`));
  return list
    .filter((r) => r.active)
    .flatMap((r) => dueMonths(r, r.startMonth, month).map((m) => ({ recurring: r, month: m })))
    .filter((x) => !done.has(`${x.recurring.id}|${x.month}`))
    .sort((a, b) => a.month.localeCompare(b.month) || a.recurring.name.localeCompare(b.recurring.name));
}
