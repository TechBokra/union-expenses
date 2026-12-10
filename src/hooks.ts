import { api, useQuery } from './data';
import { useSession } from './store/session';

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

/** One row per unit 1..unitCount, filled from saved area/fee (0 when not set yet). */
export function useUnits() {
  const building = useBuilding();
  const saved = useQuery(() => (building ? api.listUnits(building.id) : Promise.resolve([])), [building?.id], []);
  return Array.from({ length: building?.unitCount ?? 0 }, (_, i) => {
    const unitNumber = String(i + 1);
    const s = saved.find((u) => u.unitNumber === unitNumber);
    return { unitNumber, areaM2: s?.areaM2 ?? 0, monthlyFee: s?.monthlyFee ?? 0, buildingId: building?.id ?? '' };
  });
}

export function useTransactions(filters = {}) {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(() => api.listTransactions(buildingId, filters), [buildingId, JSON.stringify(filters)], []);
}
