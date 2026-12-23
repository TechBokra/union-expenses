import type { BuildingCharge, Compound, CompoundBuilding, CompoundService } from '../services/compounds';
import { splitShares, type SplitMode } from '../services/split';
import { useSession } from '../store/session';
import type { CategoryKey } from '../types';
import { DEMO_COMPOUND } from './seed';
import { changeDemo, demoData } from './store';

/** The compound's side of the demo: answers the same calls as the server functions of migration 0014. */
const NOT_HERE = 'الخطوة دي محتاجة حساب حقيقي، فمش متاحة في النسخة التجريبية.';
const me = () => useSession.getState();
const isAdmin = () => me().role === 'UnionAdmin';
const now = () => new Date().toISOString();

const FUNCTIONS: Record<string, (a: Record<string, unknown>) => unknown> = {
  my_compounds: (): Compound[] => {
    const { name, area, address, contact, default_split } = demoData().compound;
    return [{ id: DEMO_COMPOUND, name, area, address, contact, default_split, is_admin: isAdmin(), buildings: demoData().buildings.length }];
  },
  compound_buildings: (): CompoundBuilding[] =>
    demoData().buildings.map((b) => {
      const mine = demoData().compound.charges.filter((c) => c.building_id === b.id);
      const sum = (rows: typeof mine) => rows.reduce((s, c) => s + c.amount, 0);
      return {
        id: b.id,
        name: b.name,
        unit_count: b.unitCount,
        i_manage: me().buildings.some((r) => r.id === b.id && r.role === 'UnionAdmin'),
        link_code: null,
        charged: isAdmin() ? sum(mine) : null,
        paid: isAdmin() ? sum(mine.filter((c) => c.paid_at)) : null,
      };
    }),
  compound_charge_list: () =>
    demoData().compound.charges.map((c) => ({ ...c, building_name: demoData().buildings.find((b) => b.id === c.building_id)?.name ?? '' })),
  add_compound_expense: (a) =>
    changeDemo(({ compound, buildings, notifications }) => {
      const id = crypto.randomUUID();
      const amount = Number(a.p_amount);
      const split = a.p_split as SplitMode;
      const description = String(a.p_description);
      compound.expenses.unshift({ id, service_id: (a.p_service as string) || null, description, date: String(a.p_date), amount, split });
      compound.expenses.sort((x, y) => y.date.localeCompare(x.date));
      const shares = splitShares(amount, buildings.map((b) => b.unitCount), split);
      buildings.forEach((b, i) => {
        compound.charges.push({ id: crypto.randomUUID(), expense_id: id, building_id: b.id, amount: shares[i], paid_at: null, transaction_id: null });
        notifications.unshift({ id: crypto.randomUUID(), building_id: b.id, unit_number: null, title: 'نصيب جديد من الكمبوند', body: `${description}: نصيب العمارة ${shares[i].toLocaleString('ar-EG')} ج.م.`, created_at: now() });
      });
      return id;
    }),
  delete_compound_expense: (a) =>
    changeDemo(({ compound }) => {
      if (compound.charges.some((c) => c.expense_id === a.p_expense && c.transaction_id)) throw new Error('المصروف ده متسجل في حسابات عمارة، فمش هينفع يتحذف.');
      compound.expenses = compound.expenses.filter((e) => e.id !== a.p_expense);
      compound.charges = compound.charges.filter((c) => c.expense_id !== a.p_expense);
    }),
  set_compound_charge_paid: (a) =>
    changeDemo((d) => {
      const c = d.compound.charges.find((x) => x.id === a.p_charge)!;
      c.paid_at = a.p_paid ? now() : null;
      d.transactions = d.transactions.map((t) => (t.id === c.transaction_id ? { ...t, status: a.p_paid ? 'Paid' : 'Unpaid' } : t));
    }),
  book_compound_charge: (a) =>
    changeDemo((d) => {
      const c = d.compound.charges.find((x) => x.id === a.p_charge)!;
      const e = d.compound.expenses.find((x) => x.id === c.expense_id)!;
      const id = crypto.randomUUID();
      d.transactions.push({
        id,
        buildingId: c.building_id,
        categoryId: d.categories.find((x) => x.key === (a.p_category as CategoryKey))!.id,
        type: 'expense',
        date: e.date,
        description: `نصيب العمارة من الكمبوند: ${e.description}`,
        amount: c.amount,
        status: c.paid_at ? 'Paid' : 'Unpaid',
        createdBy: me().userId,
        createdAt: now(),
      });
      c.transaction_id = id;
      return id;
    }),
  compound_admin_list: () => [{ user_id: me().userId, name: me().name, is_me: true }],
  compound_join_code: () => 'TAGRIBA',
};

export function callDemo(fn: string, args: Record<string, unknown> = {}): unknown {
  const run = FUNCTIONS[fn];
  if (!run) throw new Error(NOT_HERE);
  return run(args);
}

export const services = () => demoData().compound.services;
export const expenses = () => demoData().compound.expenses;
export const updateCompound = (c: Pick<Compound, 'name' | 'area' | 'address' | 'contact' | 'default_split'>) => changeDemo((d) => void Object.assign(d.compound, c));
export const saveService = ({ id, ...rest }: Omit<CompoundService, 'id'> & { id?: string }) =>
  changeDemo(({ compound }) => {
    if (id) compound.services = compound.services.map((s) => (s.id === id ? { ...rest, id } : s));
    else compound.services.push({ ...rest, id: crypto.randomUUID() });
  });
export const deleteService = (id: string) =>
  changeDemo(({ compound }) => {
    compound.services = compound.services.filter((s) => s.id !== id);
    for (const e of compound.expenses) if (e.service_id === id) e.service_id = null;
  });
export const buildingCharges = (building: string): BuildingCharge[] => {
  const { charges, expenses: all } = demoData().compound;
  return charges
    .filter((c) => c.building_id === building)
    .map((c) => ({ ...c, expense: all.find((e) => e.id === c.expense_id)! }))
    .sort((a, b) => b.expense.date.localeCompare(a.expense.date));
};
export const deleteCompound = () => {
  throw new Error(NOT_HERE);
};
