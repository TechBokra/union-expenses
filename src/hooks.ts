import { api, useQuery } from './data';
import { supabase } from './data/supabase';
import { getUnitMetaMap } from './services/arrears';
import { useSession } from './store/session';
import type { OccupantType, UnitOccupancy } from './types';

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
  buildingId: string;
}

/** One row per unit 1..unitCount, filled from saved area/fee and occupancy/owner-fee metadata. */
export function useUnits(): ExtendedUnit[] {
  const building = useBuilding();
  const saved = useQuery(() => (building ? api.listUnits(building.id) : Promise.resolve([])), [building?.id], []);
  const metaMap = building ? getUnitMetaMap(building.id) : {};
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
      buildingId: building?.id ?? '',
    };
  });
}

/** Contractors of the active building (Supabase mode only). */
export function useContractors() {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(
    async () => {
      if (!supabase) return [];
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

/** Signed URL of the active building's photo (Supabase mode). */
export function useBuildingPhoto() {
  const building = useBuilding();
  const path = building?.photoPath;
  return useQuery(() => (path && api.buildingPhotoUrl ? api.buildingPhotoUrl(path) : Promise.resolve(undefined)), [path], undefined as string | undefined);
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  created_at: string;
  unit_number: string | null;
}

/** In-app notifications for the active building + how many arrived since the user last opened them. */
export function useNotifications() {
  const buildingId = useSession((s) => s.buildingId);
  const userId = useSession((s) => s.userId);
  return useQuery(
    async () => {
      if (!supabase) return { list: [] as AppNotification[], seenAt: '', unread: 0 };
      const [{ data: list }, { data: mem }] = await Promise.all([
        supabase.from('notifications').select('id, title, body, created_at, unit_number').eq('building_id', buildingId).order('created_at', { ascending: false }).limit(50),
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

/** Members linked to units with their occupant type (Supabase mode, admins see everyone). */
export function useOccupants() {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(
    async () => {
      if (!supabase) return [];
      const { data } = await supabase
        .from('memberships')
        .select('unit_number, occupant_type, profiles(name)')
        .eq('building_id', buildingId)
        .not('unit_number', 'is', null);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((m: any) => ({ unit: m.unit_number as string, type: m.occupant_type as OccupantType | null, name: (m.profiles?.name as string) || '—' }));
    },
    [buildingId],
    [] as { unit: string; type: OccupantType | null; name: string }[],
  );
}
