import { normArea } from './city';
import { check } from '../data/fetchAll';
import { supabase } from '../data/supabase';
import { linkOrigin } from '../demo/mode';
import type { CategoryKey } from '../types';
import type { SplitMode } from './split';

export interface Compound {
  id: string;
  name: string;
  area: string;
  address: string;
  contact: string;
  default_split: SplitMode;
  is_admin: boolean;
  buildings: number;
}
export interface CompoundBuilding {
  id: string;
  name: string;
  unit_count: number;
  i_manage: boolean;
  /** The next three are filled for the compound's managers only. */
  link_code: string | null;
  charged: number | null;
  paid: number | null;
}
export interface CompoundService {
  id: string;
  name: string;
  provider: string;
  phone: string;
  monthly_cost: number;
  notes: string;
  active: boolean;
}
export interface CompoundExpense {
  id: string;
  service_id: string | null;
  description: string;
  date: string;
  amount: number;
  split: SplitMode;
}
interface CompoundCharge {
  id: string;
  expense_id: string;
  building_id: string;
  building_name: string;
  amount: number;
  paid_at: string | null;
}
/** A building's own share, as its members see it. */
export interface BuildingCharge {
  id: string;
  building_id: string;
  amount: number;
  paid_at: string | null;
  transaction_id: string | null;
  expense: { description: string; date: string; amount: number };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const demo = () => import('../demo/compounds');
const rpc = async <T,>(fn: string, args?: Record<string, unknown>): Promise<T> =>
  supabase ? (check(await supabase.rpc(fn, args)) as T) : ((await demo()).callDemo(fn, args) as T);

export const listCompounds = async () => (await rpc<Compound[]>('my_compounds')) ?? [];
export const createCompound = (c: { name: string; area: string; address: string; contact: string }) =>
  rpc<string>('create_compound', { p_name: c.name, p_area: c.area, p_address: c.address, p_contact: c.contact });
export async function updateCompound(id: string, c: Pick<Compound, 'name' | 'area' | 'address' | 'contact' | 'default_split'>) {
  if (!supabase) return (await demo()).updateCompound(c);
  check(
    await supabase!
      .from('compounds')
      .update({ name: c.name.trim(), area: c.area.trim(), address: c.address.trim(), contact: c.contact.trim(), default_split: c.default_split })
      .eq('id', id),
  );
}
export async function deleteCompound(id: string) {
  if (!supabase) return (await demo()).deleteCompound();
  check(await supabase!.from('compounds').delete().eq('id', id));
}
export const compoundJoinCode = (id: string) => rpc<string>('compound_join_code', { p_compound: id });

export async function compoundBuildings(id: string): Promise<CompoundBuilding[]> {
  const rows = (await rpc<CompoundBuilding[]>('compound_buildings', { p_compound: id })) ?? [];
  return rows.map((b) => ({ ...b, charged: b.charged === null ? null : Number(b.charged), paid: b.paid === null ? null : Number(b.paid) }));
}
export const attachBuilding = (building: string, by: { compound: string } | { code: string }) =>
  rpc<string>('attach_building', {
    p_building: building,
    p_compound: 'compound' in by ? by.compound : null,
    p_code: 'code' in by ? by.code : null,
  });
export const detachBuilding = (building: string) => rpc<void>('detach_building', { p_building: building });

/** Creates a building for the signed-in user (who becomes its admin) and returns its id. */
export async function createBuilding(b: { name: string; area: string; address: string; units: number; contact: string }): Promise<string> {
  const id = await rpc<string>('create_building', { p_name: b.name, p_address: b.address, p_unit_count: b.units, p_admin_contact: b.contact });
  if (b.area.trim()) await supabase!.from('buildings').update({ area: b.area.trim() }).eq('id', id);
  return id;
}

export async function listServices(compound: string): Promise<CompoundService[]> {
  if (!supabase) return (await demo()).services();
  const rows = check(
    await supabase!
      .from('compound_services')
      .select('id, name, provider, phone, monthly_cost, notes, active')
      .eq('compound_id', compound)
      .order('created_at'),
  ) as any[];
  return rows.map((r) => ({ ...r, monthly_cost: Number(r.monthly_cost) }));
}
export async function saveService(compound: string, s: Omit<CompoundService, 'id'> & { id?: string }) {
  if (!supabase) return (await demo()).saveService(s);
  const { id, ...rest } = s;
  check(
    id
      ? await supabase!.from('compound_services').update(rest).eq('id', id)
      : await supabase!.from('compound_services').insert({ ...rest, compound_id: compound }),
  );
}
export async function deleteService(id: string) {
  if (!supabase) return (await demo()).deleteService(id);
  check(await supabase!.from('compound_services').delete().eq('id', id));
}

export async function listExpenses(compound: string): Promise<CompoundExpense[]> {
  if (!supabase) return (await demo()).expenses();
  const rows = check(
    await supabase!
      .from('compound_expenses')
      .select('id, service_id, description, date, amount, split')
      .eq('compound_id', compound)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false }),
  ) as any[];
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}
export const addExpense = (compound: string, e: { service: string; description: string; date: string; amount: number; split: SplitMode }) =>
  rpc<string>('add_compound_expense', {
    p_compound: compound,
    p_service: e.service || null,
    p_description: e.description,
    p_date: e.date,
    p_amount: e.amount,
    p_split: e.split,
  });
export const deleteExpense = (id: string) => rpc<void>('delete_compound_expense', { p_expense: id });
export async function listCharges(compound: string): Promise<CompoundCharge[]> {
  const rows = (await rpc<CompoundCharge[]>('compound_charge_list', { p_compound: compound })) ?? [];
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}
export const setChargePaid = (id: string, paid: boolean) => rpc<void>('set_compound_charge_paid', { p_charge: id, p_paid: paid });

/** The shares of one building, newest first. */
export async function buildingCharges(building: string): Promise<BuildingCharge[]> {
  if (!supabase) return (await demo()).buildingCharges(building);
  const rows = check(
    await supabase!
      .from('compound_charges')
      .select('id, building_id, amount, paid_at, transaction_id, compound_expenses(description, date, amount)')
      .eq('building_id', building),
  ) as any[];
  return rows
    .map((r) => ({
      id: r.id,
      building_id: r.building_id,
      amount: Number(r.amount),
      paid_at: r.paid_at,
      transaction_id: r.transaction_id,
      expense: { description: r.compound_expenses?.description ?? '', date: r.compound_expenses?.date ?? '', amount: Number(r.compound_expenses?.amount ?? 0) },
    }))
    .sort((a, b) => b.expense.date.localeCompare(a.expense.date));
}
export const bookCharge = (id: string, fund: CategoryKey) => rpc<string>('book_compound_charge', { p_charge: id, p_category: fund });

export const listCompoundAdmins = async (id: string) =>
  (await rpc<{ user_id: string; name: string; is_me: boolean }[]>('compound_admin_list', { p_compound: id })) ?? [];
/** A one-time code for the second admin. It replaces the last one and works for 7 days. */
export const newCompoundInvite = (id: string) => rpc<string>('new_compound_invite', { p_compound: id });
export const removeCompoundAdmin = (id: string, user: string) => rpc<void>('remove_compound_admin', { p_compound: id, p_user: user });

/* ---------- Public building link and search (no sign-in) ---------- */
export interface FoundBuilding {
  name: string;
  area: string;
  compound_name: string;
  link_code: string;
}
export const searchBuildings = async (q: string) => (await rpc<FoundBuilding[]>('search_buildings', { p_q: q })) ?? [];
export const buildingsInArea = async (area: string) => (await rpc<FoundBuilding[]>('buildings_in_area', { p_area: area })) ?? [];
/** How many searchable buildings each neighborhood has. */
export const areaCounts = async (): Promise<Record<string, number>> =>
  Object.fromEntries(((await rpc<{ area: string; buildings: number }[]>('area_counts')) ?? []).map((r) => [normArea(r.area), r.buildings]));
export const buildingByLink = async (link: string) =>
  ((await rpc<{ id: string; name: string; area: string; compound_name: string }[]>('building_by_link', { p_link: link })) ?? [])[0] ?? null;
export const inviteUrl = (code: string) => `${linkOrigin(location.origin)}/login?code=${code}`;
export const buildingUrl = (link: string, inviteCode?: string) =>
  `${linkOrigin(location.origin)}/b/${link}${inviteCode ? `?code=${inviteCode}` : ''}`;
/** What is sent on WhatsApp with an invite code. */
export const inviteMessage = (i: { name: string; code: string }, buildingName: string, linkCode?: string | null) =>
  `أهلاً${i.name ? ` ${i.name}` : ''}، هذا كود دخولك لتطبيق اتحاد الشاغلين لعمارة «${buildingName}»: ${i.code}\nافتح الرابط وأنشئ حسابك، أو ادخل بحسابك لو عندك حساب (الكود لمرة واحدة وشغال 30 يوم): ${linkCode ? buildingUrl(linkCode, i.code) : inviteUrl(i.code)}`;
