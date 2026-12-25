import { useMemo } from 'react';
import { api, hasAnswer, useRedraw, useSharedQuery } from './data';
import { applyFilters } from './data/api';
import { supabase } from './data/supabase';
import { getUnitMetaMap, unitCodeOf } from './services/arrears';
import { sumFees } from './services/budget';
import type { Filters } from './store/filters';
import { useCanInspectAll, useSession } from './store/session';
import type { Announcement, Attachment, OccupantType, Transaction, Unit, UnitOccupancy, UnitType } from './types';

const demo = () => import('./demo/queries');

export function useBuilding() {
  const id = useSession((s) => s.buildingId);
  return useSharedQuery(['building', id], () => api.getBuilding(id), undefined);
}

export function useCategories() {
  const list = useSharedQuery(['categories'], () => api.listCategories(), []);
  const name = (id: string) => list.find((c) => c.id === id)?.name ?? '—';
  const idOf = (key: string) => list.find((c) => c.key === key)?.id ?? list[0]?.id ?? '';
  return { list, name, idOf };
}

export function useAnnouncements() {
  const id = useSession((s) => s.buildingId);
  return useSharedQuery(['announcements', id], () => api.listAnnouncements(id), [] as Announcement[]);
}

/** The files of every transaction in the building, by transaction. */
export function useAttachments(): Map<string, Attachment[]> {
  const id = useSession((s) => s.buildingId);
  const all = useSharedQuery(['attachments', id], () => api.listAttachments(id), [] as Attachment[]);
  return useMemo(() => {
    const byTx = new Map<string, Attachment[]>();
    for (const a of all) byTx.set(a.transactionId, [...(byTx.get(a.transactionId) ?? []), a]);
    return byTx;
  }, [all]);
}

export interface ExtendedUnit {
  unitNumber: string;
  areaM2: number;
  landM2?: number;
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

/** Whether the units' areas and fees were really read; until then they show as zeros. */
export const unitsLoaded = (buildingId: string) => hasAnswer(['units', buildingId]);

/** One row per unit 1..unitCount, filled from saved area/fee and extended occupancy/opening/type metadata. */
export function useUnits(): ExtendedUnit[] {
  const building = useBuilding();
  const id = useSession((s) => s.buildingId);
  const saved = useSharedQuery(['units', id], () => api.listUnits(id), [] as Unit[]);
  useRedraw(); // the details below come from the building's shared records
  const buildingId = building?.id ?? '';
  const metaMap = buildingId ? getUnitMetaMap(buildingId) : {};
  return Array.from({ length: building?.unitCount ?? 0 }, (_, i) => {
    const unitNumber = String(i + 1);
    const s = saved.find((u) => u.unitNumber === unitNumber);
    const m = metaMap[unitNumber];
    return {
      unitNumber,
      areaM2: s?.areaM2 ?? 0,
      landM2: m?.landM2,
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
      accessCode: m?.accessCode || unitCodeOf(buildingId, unitNumber),
      buildingId,
    };
  });
}

/** What the fees of all units add up to in a month; null until known. Residents can't read other units' fees, so the server adds them up. */
export function useMonthlyFees(units: ExtendedUnit[]): number | null {
  const buildingId = useSession((s) => s.buildingId);
  const ask = !useCanInspectAll() && !!supabase;
  const total = useSharedQuery(
    ['monthly-fees', ask, buildingId],
    async () => {
      if (!ask) return null;
      const { data, error } = await supabase!.rpc('monthly_fees_total', { p_building: buildingId });
      return error ? null : Number(data);
    },
    null as number | null,
  );
  return ask ? total : sumFees(units);
}

/** Contractors of the active building. */
export function useContractors() {
  const buildingId = useSession((s) => s.buildingId);
  return useSharedQuery(
    ['contractors', buildingId],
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
    [] as { id: string; name: string }[],
  );
}

export function useTransactions(filters?: Filters) {
  const buildingId = useSession((s) => s.buildingId);
  const all = useSharedQuery(['transactions', buildingId], () => api.listTransactions(buildingId), [] as Transaction[]);
  return useMemo(() => (filters ? applyFilters(all, filters) : all), [all, filters]);
}

/** Signed URL of the active building's photo. */
export function useBuildingPhoto() {
  const path = useBuilding()?.photoPath;
  return useSharedQuery(['photo', path], () => (path ? api.buildingPhotoUrl(path) : Promise.resolve(undefined)), undefined as string | undefined);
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
  return useSharedQuery(
    ['notifications', buildingId, userId],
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
    { list: [] as AppNotification[], seenAt: '', unread: 0 },
  );
}

/** Members linked to units with their occupant type (admins see everyone). */
export function useOccupants() {
  const buildingId = useSession((s) => s.buildingId);
  return useSharedQuery(
    ['occupants', buildingId],
    async () => {
      if (!supabase) return demo().then((d) => d.occupants(buildingId));
      const { data } = await supabase
        .from('membership_units')
        .select('unit_number, occupant_type, memberships(profiles(name))')
        .eq('building_id', buildingId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((m: any) => ({ unit: m.unit_number as string, type: m.occupant_type as OccupantType | null, name: (m.memberships?.profiles?.name as string) || '—' }));
    },
    [] as { unit: string; type: OccupantType | null; name: string }[],
  );
}

/** Names of the building's people by user id, for "recorded by" (admins and auditors only). */
export function useMemberNames(enabled: boolean) {
  const buildingId = useSession((s) => s.buildingId);
  return useSharedQuery(
    ['member-names', enabled, buildingId],
    async () => {
      if (!enabled) return {};
      if (!supabase) return demo().then((d) => d.memberNames());
      const { data } = await supabase.from('memberships').select('user_id, profiles(name)').eq('building_id', buildingId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return Object.fromEntries((data ?? []).map((m: any) => [m.user_id as string, (m.profiles?.name as string) || '']));
    },
    {} as Record<string, string>,
  );
}
