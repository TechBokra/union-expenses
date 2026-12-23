import { supabase } from '../data/supabase';
import { normArea, type District } from './city';

export interface Overview {
  buildings: number;
  compounds: number;
  units: number;
  users: number;
  new_users: number;
  new_buildings: number;
}
/** A registered building or compound as the site's staff see it: names and counts, never accounts or residents. */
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
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase!.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const siteOverview = async () => (await rpc<Overview[]>('site_overview'))[0];
export const sitePlaces = async () => (await rpc<Place[]>('site_places')) ?? [];
export const setStaffHidden = (p: Place, hidden: boolean) => rpc<void>('set_staff_hidden', { p_kind: p.kind, p_id: p.id, p_hidden: hidden });

export interface AreaRow {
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
