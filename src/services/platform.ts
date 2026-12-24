import { supabase } from '../data/supabase';
import type { OccupantType, Role } from '../types';
import type { RequestKind, RequestStatus } from './accountRequests';
import { normArea, type District } from './city';

/** none: not site staff. enroll / verify: staff who still have to link an authenticator app / type its code. */
export type StaffAccess = 'none' | 'enroll' | 'verify' | 'ok';
export async function staffAccess(): Promise<{ state: StaffAccess; failed: boolean }> {
  const { data, error } = await supabase!.rpc('staff_access');
  return { state: (data as StaffAccess | null) ?? 'none', failed: !!error };
}

/** Site-wide counts and sizes. "new", "active" and activity numbers cover the last 30 days. */
export interface Usage {
  buildings: number;
  new_buildings: number;
  active_buildings: number;
  compounds: number;
  units: number;
  linked_units: number;
  users: number;
  new_users: number;
  signed_in: number;
  no_building: number;
  suspended: number;
  cancelled: number;
  admins: number;
  contractors: number;
  occupants: Partial<Record<OccupantType | 'unknown', number>>;
  activity: { transactions: number; proofs: number; tickets: number; announcements: number };
  months: { month: string; users: number; buildings: number }[];
  db_bytes: number;
  file_bytes: number;
  files: number;
}
/** What Supabase's free plan includes (supabase.com/docs/guides/platform/billing-on-supabase, checked 2026-12-23). */
export const FREE_LIMITS = { db_bytes: 500 * 1024 ** 2, file_bytes: 1024 ** 3, monthly_users: 50_000 };
export const percentOf = (used: number, limit: number) => (used <= 0 ? 0 : Math.max(1, Math.round((used / limit) * 100)));

/** A registered building or compound as the site's staff see it: names and counts, never its accounts. */
export interface Place {
  kind: 'building' | 'compound';
  id: string;
  name: string;
  area: string;
  compound_name: string;
  /** Units of a building, or buildings of a compound. */
  size: number;
  members: number;
  created_at: string;
  /** Its own admin took it out of the search. */
  own_hidden: boolean;
  staff_hidden: boolean;
  link_code: string | null;
  /** Its own neighborhood, without the compound's. */
  own_area: string;
  address: string;
  /** Has payments or expenses recorded, so it can be hidden but not deleted. */
  has_records: boolean;
}
export interface PlaceForm {
  name: string;
  area: string;
  address: string;
  units: number;
  /** Only for a new place: the account that will manage it. */
  adminEmail: string;
}

type AccountState = 'active' | 'suspended';
export interface UserPlace {
  id: string;
  name: string;
  role: Role;
  occupant: OccupantType | null;
  units: string[];
}
export interface SiteUser {
  id: string;
  name: string;
  email: string;
  created_at: string;
  last_seen: string | null;
  state: AccountState;
  is_staff: boolean;
  places: UserPlace[];
  compounds: string[];
  log: { action: 'move' | 'remove' | 'suspended' | 'active' | 'password'; detail: string; at: string }[];
}
export interface SiteRequest {
  id: string;
  user_id: string;
  name: string;
  email: string;
  building_id: string | null;
  building: string;
  kind: RequestKind;
  details: string;
  status: RequestStatus;
  answer: string;
  created_at: string;
  answered_at: string | null;
}
interface Move {
  /** Building being left, or null to only add the new one. */
  from: string | null;
  /** One unit of it, or null for all of them. */
  fromUnit: string | null;
  to: string;
  unit: string;
  role: Role;
  occupant: OccupantType | null;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase!.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const siteUsage = () => rpc<Usage>('site_usage');
export const siteUsers = async (q = '') => (await rpc<SiteUser[]>('site_users', { p_q: q })) ?? [];
export const siteRequests = async () => (await rpc<SiteRequest[]>('site_requests')) ?? [];
export const rejectRequest = (id: string, answer: string) => rpc<void>('site_reject_request', { p_id: id, p_answer: answer });
export const moveUser = (user: string, m: Move, request?: string) =>
  rpc<void>('site_move_user', {
    p_user: user,
    p_from: m.from,
    p_from_unit: m.fromUnit,
    p_to: m.to,
    p_unit: m.unit,
    p_role: m.role,
    p_occupant: m.occupant,
    p_request: request ?? null,
  });
export const removeMember = (user: string, building: string) => rpc<void>('site_remove_member', { p_user: user, p_building: building });
export const suspendUser = (user: string, suspended: boolean, reason: string, request?: string) =>
  rpc<void>('site_suspend_user', { p_user: user, p_suspended: suspended, p_reason: reason, p_request: request ?? null });
/** A one-time code the user trades for a new password. Shown once. */
export const passwordCode = (user: string) => rpc<string>('site_password_code', { p_user: user });
/** Deletes the account for good; the building keeps its payments. */
export const deleteUser = (user: string, request?: string) => rpc<void>('site_delete_user', { p_user: user, p_request: request ?? null });
export const savePlace = (kind: Place['kind'], id: string | null, f: PlaceForm) =>
  rpc<string>('site_save_place', {
    p_kind: kind,
    p_id: id,
    p_name: f.name,
    p_area: f.area,
    p_address: f.address,
    p_units: kind === 'building' ? f.units : null,
    p_admin_email: f.adminEmail,
  });
export const deletePlace = (p: Place) => rpc<void>('site_delete_place', { p_kind: p.kind, p_id: p.id });
export const sitePlaces = async () => (await rpc<Place[]>('site_places')) ?? [];
export const setStaffHidden = (p: Place, hidden: boolean) => rpc<void>('set_staff_hidden', { p_kind: p.kind, p_id: p.id, p_hidden: hidden });

interface AreaRow {
  name: string;
  buildings: number;
  units: number;
  compounds: number;
}
/** Registered places per neighborhood. Names outside the list come after it, then places with no neighborhood. */
export function byArea(places: Place[], districts: District[]): AreaRow[] {
  const rows = new Map<string, AreaRow>();
  for (const d of districts) rows.set(normArea(d.name), { name: d.name, buildings: 0, units: 0, compounds: 0 });
  const none: AreaRow = { name: 'من غير حي', buildings: 0, units: 0, compounds: 0 };
  for (const p of places) {
    const key = normArea(p.area);
    if (key && !rows.has(key)) rows.set(key, { name: p.area.trim(), buildings: 0, units: 0, compounds: 0 });
    const row = rows.get(key) ?? none;
    if (p.kind === 'compound') row.compounds++;
    else {
      row.buildings++;
      row.units += p.size;
    }
  }
  return [...rows.values(), none].filter((r) => r.buildings || r.compounds);
}
