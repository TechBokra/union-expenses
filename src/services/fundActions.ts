import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { fmtMonth } from '../lib/dates';
import { localDate } from '../lib/today';
import { useSession } from '../store/session';
import { VAULT_LABEL, type Budget, type CashCount, type PaymentMethod, type RecurringExpense, type Transaction, type VaultTransfer, type VaultType } from '../types';
import { itemInfo } from './expenseItems';
import { money } from './export';
import { addTransaction, togglePaid } from './transactions';
import { appendAuditLog, changeWithLog, getBuildingOps, opsAreRemote, opsSaved, reloadOps, requireOps, setTxMeta, updateBuildingOps, type BuildingOpsData } from './unionOps';

const actor = () => useSession.getState().name || 'مدير الاتحاد';
const NOT_SAVED = 'التعديل ما اتحفظش. حاول تاني.';

/** Applies a change together with its line in the audit log, and waits until it is really saved. */
async function change(buildingId: string, action: string, target: string, details: string, update: (cur: BuildingOpsData) => BuildingOpsData) {
  await requireOps(buildingId);
  changeWithLog(buildingId, { actorName: actor(), actorRole: 'مدير الاتحاد', action, target, details }, update);
  if (!(await opsSaved(buildingId))) throw new Error(NOT_SAVED);
}

const stamp = (buildingId: string) => ({ id: crypto.randomUUID(), buildingId, createdByName: actor(), createdAt: new Date().toISOString() });

export function addTransfer(buildingId: string, t: Pick<VaultTransfer, 'fromVault' | 'toVault' | 'amount' | 'date' | 'note'>) {
  if (!(t.amount > 0)) throw new Error('اكتب المبلغ');
  if (t.fromVault === t.toVault) throw new Error('اختار مكانين مختلفين');
  return change(buildingId, 'نقل فلوس بين أماكن الصندوق', `${VAULT_LABEL[t.fromVault]} ← ${VAULT_LABEL[t.toVault]}`, `${money(t.amount)} · ${t.date}`, (cur) => ({
    ...cur,
    vaultTransfers: [{ ...t, ...stamp(buildingId) }, ...cur.vaultTransfers],
  }));
}

export function deleteTransfer(buildingId: string, id: string) {
  const t = getBuildingOps(buildingId).vaultTransfers.find((x) => x.id === id);
  if (!t) return Promise.resolve();
  return change(buildingId, 'حذف نقل فلوس', `${VAULT_LABEL[t.fromVault]} ← ${VAULT_LABEL[t.toVault]}`, `${money(t.amount)} · ${t.date}`, (cur) => ({
    ...cur,
    vaultTransfers: cur.vaultTransfers.filter((x) => x.id !== id),
  }));
}

export function addCashCount(buildingId: string, c: Pick<CashCount, 'vault' | 'recorded' | 'actual' | 'note'>) {
  return change(buildingId, 'جرد فلوس', VAULT_LABEL[c.vault], `المتسجل ${money(c.recorded)} · الموجود ${money(c.actual)}`, (cur) => ({
    ...cur,
    cashCounts: [{ ...c, ...stamp(buildingId) }, ...cur.cashCounts],
  }));
}

/** Records the difference a count found as an ordinary income or expense, so the records match the real money. */
export async function recordCountDifference(buildingId: string, vault: VaultType, difference: number, categoryId: string) {
  await addTransaction(
    {
      buildingId,
      categoryId,
      type: difference > 0 ? 'income' : 'expense',
      date: localDate(),
      description: `فرق جرد ${VAULT_LABEL[vault]}`,
      amount: Math.abs(difference),
      status: 'Paid',
      createdBy: useSession.getState().userId,
    },
    [],
    { paymentMethod: vault === 'bank_instapay' ? 'bank_transfer' : 'cash', vault, item: difference < 0 ? 'other' : undefined },
  );
}

export const sameAmounts = (a: Pick<Budget, 'lines' | 'otherIncome'>, b: Pick<Budget, 'lines' | 'otherIncome'>) =>
  a.otherIncome === b.otherIncome && [...new Set([...Object.keys(a.lines), ...Object.keys(b.lines)])].every((k) => (a.lines[k] || 0) === (b.lines[k] || 0));

/** The assembly approved certain amounts, so changing them removes its approval, here and on the server. */
export function saveBudget(buildingId: string, b: Pick<Budget, 'year' | 'lines' | 'otherIncome'>) {
  const lines = Object.fromEntries(Object.entries(b.lines).filter(([, v]) => v > 0));
  const total = Object.values(lines).reduce((s, v) => s + v, 0);
  return change(buildingId, 'حفظ الميزانية', `سنة ${b.year}`, `${money(total)}`, (cur) => {
    const old = cur.budgets.find((x) => x.year === b.year);
    if (old && sameAmounts(old, { ...b, lines })) return cur;
    const next: Budget = { id: old?.id ?? crypto.randomUUID(), buildingId, year: b.year, otherIncome: b.otherIncome, lines, approvedOn: null, changedAt: new Date().toISOString() };
    return { ...cur, budgets: [next, ...cur.budgets.filter((x) => x.year !== b.year)] };
  });
}

export function saveRecurring(buildingId: string, r: Omit<RecurringExpense, 'id' | 'buildingId' | 'createdAt'>, id?: string) {
  if (!r.name.trim()) throw new Error('اكتب اسم المصروف');
  if (!(r.amount > 0)) throw new Error('اكتب المبلغ');
  return change(buildingId, id ? 'تعديل مصروف ثابت' : 'إضافة مصروف ثابت', r.name, `${money(r.amount)}${r.active ? '' : ' · موقوف'}`, (cur) => ({
    ...cur,
    recurringExpenses: id
      ? cur.recurringExpenses.map((x) => (x.id === id ? { ...x, ...r } : x))
      : [{ ...r, id: crypto.randomUUID(), buildingId, createdAt: new Date().toISOString() }, ...cur.recurringExpenses],
  }));
}

/** The expenses already recorded from it stay as they are. */
export function deleteRecurring(buildingId: string, r: RecurringExpense) {
  return change(buildingId, 'حذف مصروف ثابت', r.name, money(r.amount), (cur) => ({
    ...cur,
    recurringExpenses: cur.recurringExpenses.filter((x) => x.id !== r.id),
  }));
}

export async function recordRecurring(
  r: RecurringExpense,
  p: { month: string; amount: number; date: string; paid: boolean; method: PaymentMethod; vault: VaultType; categoryId: string },
) {
  if (!(p.amount > 0)) throw new Error('اكتب المبلغ');
  if (!opsAreRemote) {
    await addTransaction(
      {
        buildingId: r.buildingId,
        categoryId: p.categoryId,
        type: 'expense',
        date: p.date,
        description: `${r.name} عن ${p.month}`,
        amount: p.amount,
        status: p.paid ? 'Paid' : 'Unpaid',
        createdBy: useSession.getState().userId,
        providerId: r.providerId,
      },
      [],
      { paymentMethod: p.method, vault: p.vault, item: r.item, supplier: r.supplier, recurringId: r.id, recurringMonth: p.month },
    );
    return;
  }
  // One step on the server: the expense and its month are saved together or not at all.
  const { error } = await supabase!.rpc('record_recurring', {
    p_id: r.id,
    p_month: p.month,
    p_amount: p.amount,
    p_date: p.date,
    p_paid: p.paid,
    p_method: p.method,
    p_vault: p.vault,
  });
  if (error) throw new Error(error.message);
  appendAuditLog(r.buildingId, {
    actorName: actor(),
    actorRole: 'مدير الاتحاد',
    action: 'تسجيل مصروف ثابت',
    target: r.name,
    details: `${money(p.amount)} · ${fmtMonth(p.month)}`,
  });
  await reloadOps(r.buildingId);
  invalidate();
}

/** Marks a bill as paid from the place the money really left. */
export async function payBill(t: Transaction, method: PaymentMethod, vault: VaultType) {
  await requireOps(t.buildingId);
  setTxMeta(t.buildingId, t.id, { paymentMethod: method, vault });
  if (!(await opsSaved(t.buildingId))) throw new Error(NOT_SAVED);
  await togglePaid(t);
}

export async function approveExpense(t: Transaction) {
  if (opsAreRemote) {
    const { error } = await supabase!.rpc('approve_expense', { p_tx: t.id });
    if (error) throw new Error(error.message);
  } else {
    updateBuildingOps(t.buildingId, (cur) => ({
      ...cur,
      approvals: { ...cur.approvals, [t.id]: { approvedName: actor(), approvedAt: new Date().toISOString() } },
    }));
  }
  appendAuditLog(t.buildingId, {
    actorName: actor(),
    actorRole: 'مدير الاتحاد',
    action: 'اعتماد مصروف',
    target: t.description,
    details: `${money(t.amount)} · ${itemInfo(getBuildingOps(t.buildingId).txMeta[t.id]?.item ?? '').label}`,
  });
  await reloadOps(t.buildingId);
}
