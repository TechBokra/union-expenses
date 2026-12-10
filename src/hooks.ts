import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { useSession } from './store/session';

export function useBuilding() {
  const id = useSession((s) => s.buildingId);
  return useLiveQuery(() => db.buildings.get(id), [id]);
}

export function useCategories() {
  const list = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const name = (id: string) => list.find((c) => c.id === id)?.name ?? '—';
  return { list, name };
}

export function useAttachments(transactionId: string) {
  return useLiveQuery(() => db.attachments.where('transactionId').equals(transactionId).toArray(), [transactionId]) ?? [];
}
