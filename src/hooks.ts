import { api, useQuery } from './data';
import { supabase } from './data/supabase';
import { getUnitMetaMap } from './services/arrears';
import { opsAreRemote } from './services/unionOps';
import { sumFees } from './services/budget';

const demo = () => import('./demo/queries');
import { useCanInspectAll, useSession } from './store/session';
import type { OccupantType, UnitOccupancy, UnitType } from './types';

export function useBuilding() {
  const id = useSession((s) => s.buildingId);
  return useQuery(() => api.getBuilding(id), [id], undefined);
}

export function useCategories() {
  const list = useQuery(() => api.listCategories(), [], []);
  const name = (id: string) => list.find((c) => c.id === id)?.name ?? '—';
  const idOf = (key: string) => list.find((c) => c.key === key)?.id ?? list[0]?.id ?? '';
  return { list, name, idOf };
}

export function useAttachments(transactionId: string) {
  return useQuery(() => (transactionId ? api.listAttachments(transactionId) : Promise.resolve([])), [transactionId], []);
}

export interface ExtendedUnit {
  unitNumber: string;
  areaM2: number;
  monthlyFee: number;
  ownerFee: number;
  occupancy: UnitOccupancy;
  unitType: UnitType;
  residencyOpeningArrears: number;
  ownerOpeningArrears: number;
  ownerName: string;
  tenantName: string;
  ownerPhone: string;
  tenantPhone: string;
  accessCode: string;
  buildingId: string;
}

function defaultAccessCode(buildingId: string, unitNumber: string): string {
  let hash = 0;
  const src = `${buildingId}:${unitNumber}:techbokra`;
  for (let i = 0; i < src.length; i++) {
    hash = (hash * 31 + src.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
}

/** One row per unit 1..unitCount, filled from saved area/fee and extended occupancy/opening/type metadata. */
export function useUnits(): ExtendedUnit[] {
  const building = useBuilding();
  const saved = useQuery(() => (building ? api.listUnits(building.id) : Promise.resolve([])), [building?.id], []);
  const buildingId = building?.id ?? '';
  const metaMap = buildingId ? getUnitMetaMap(buildingId) : {};
  return Array.from({ length: building?.unitCount ?? 0 }, (_, i) => {
    const unitNumber = String(i + 1);
    const s = saved.find((u) => u.unitNumber === unitNumber);
    const m = metaMap[unitNumber];
    return {
      unitNumber,
      areaM2: s?.areaM2 ?? 0,
      monthlyFee: s?.monthlyFee ?? 0,
      ownerFee: m?.ownerFee ?? 0,
      occupancy: m?.occupancy ?? 'owner_occupied',
      unitType: m?.unitType ?? 'apartment',
      residencyOpeningArrears: m?.residencyOpeningArrears ?? 0,
      ownerOpeningArrears: m?.ownerOpeningArrears ?? 0,
      ownerName: m?.ownerName ?? '',
      tenantName: m?.tenantName ?? '',
      ownerPhone: m?.ownerPhone ?? '',
      tenantPhone: m?.tenantPhone ?? '',
      accessCode: m?.accessCode || (opsAreRemote ? '' : buildingId ? defaultAccessCode(buildingId, unitNumber) : unitNumber),
      buildingId,
    };
  });
}

/** What the fees of all units add up to in a month; null until known. Residents can't read other units' fees, so the server adds them up. */
export function useMonthlyFees(units: ExtendedUnit[]): number | null {
  const buildingId = useSession((s) => s.buildingId);
  const ask = !useCanInspectAll() && !!supabase;
  const total = useQuery(
    async () => {
      if (!ask) return null;
      const { data, error } = await supabase!.rpc('monthly_fees_total', { p_building: buildingId });
      return error ? null : Number(data);
    },
    [ask, buildingId],
    null as number | null,
  );
  return ask ? total : sumFees(units);
}

/** Contractors of the active building. */
export function useContractors() {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(
    async () => {
      if (!supabase) return demo().then((d) => d.contractors());
      const { data } = await supabase
        .from('memberships')
        .select('user_id, profiles(name)')
        .eq('building_id', buildingId)
        .eq('role', 'Contractor');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((m: any) => ({ id: m.user_id as string, name: (m.profiles?.name as string) || 'مقاول' }));
    },
    [buildingId],
    [] as { id: string; name: string }[],
  );
}

export function useTransactions(filters = {}) {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(() => api.listTransactions(buildingId, filters), [buildingId, JSON.stringify(filters)], []);
}

/** Signed URL of the active building's photo. */
export function useBuildingPhoto() {
  const building = useBuilding();
  const path = building?.photoPath;
  return useQuery(() => (path ? api.buildingPhotoUrl(path) : Promise.resolve(undefined)), [path], undefined as string | undefined);
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  created_at: string;
  unit_number: string | null;
  /** The page it is about, when there is one. */
  link?: string;
}

/** In-app notifications for the active building + how many arrived since the user last opened them. */
export function useNotifications() {
  const buildingId = useSession((s) => s.buildingId);
  const userId = useSession((s) => s.userId);
  return useQuery(
    async () => {
      if (!supabase) return demo().then((d) => d.myNotifications(buildingId));
      const [{ data: list }, { data: mem }] = await Promise.all([
        supabase.from('notifications').select('id, title, body, created_at, unit_number, link').eq('building_id', buildingId).order('created_at', { ascending: false }).limit(50),
        supabase.from('memberships').select('notifications_seen_at').eq('building_id', buildingId).eq('user_id', userId).maybeSingle(),
      ]);
      const seenAt = (mem?.notifications_seen_at as string) ?? '';
      const items = (list ?? []) as AppNotification[];
      return { list: items, seenAt, unread: items.filter((n) => n.created_at > seenAt).length };
    },
    [buildingId, userId],
    { list: [] as AppNotification[], seenAt: '', unread: 0 },
  );
}

/** Members linked to units with their occupant type (admins see everyone). */
export function useOccupants() {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(
    async () => {
      if (!supabase) return demo().then((d) => d.occupants(buildingId));
      const { data } = await supabase
        .from('membership_units')
        .select('unit_number, occupant_type, memberships(profiles(name))')
        .eq('building_id', buildingId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((m: any) => ({ unit: m.unit_number as string, type: m.occupant_type as OccupantType | null, name: (m.memberships?.profiles?.name as string) || '—' }));
    },
    [buildingId],
    [] as { unit: string; type: OccupantType | null; name: string }[],
  );
}

/** Names of the building's people by user id, for "recorded by" (admins and auditors only). */
export function useMemberNames(enabled: boolean) {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(
    async () => {
      if (!enabled) return {};
      if (!supabase) return demo().then((d) => d.memberNames());
      const { data } = await supabase.from('memberships').select('user_id, profiles(name)').eq('building_id', buildingId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return Object.fromEntries((data ?? []).map((m: any) => [m.user_id as string, (m.profiles?.name as string) || '']));
    },
    [enabled, buildingId],
    {} as Record<string, string>,
  );
}
