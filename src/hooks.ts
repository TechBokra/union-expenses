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

export function useTransactions(filters = {}) {
  const buildingId = useSession((s) => s.buildingId);
  return useQuery(() => api.listTransactions(buildingId, filters), [buildingId, JSON.stringify(filters)], []);
}
