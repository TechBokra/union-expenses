import { api, mutate } from '../data';
import { localDate } from '../lib/today';
import { useSession } from '../store/session';
import { appendAuditLog } from './unionOps';

/** Publishes an announcement to the whole building, or to one group of units. */
export async function postAnnouncement(buildingId: string, title: string, body: string, groupId = '') {
  await mutate(() => api.addAnnouncement({ buildingId, title: title.trim(), body: body.trim(), date: localDate(), groupId: groupId || undefined }));
  appendAuditLog(buildingId, {
    actorName: useSession.getState().name || 'مدير الاتحاد',
    actorRole: 'مدير الاتحاد',
    action: groupId ? 'نشر إعلان لمجموعة' : 'نشر إعلان للعمارة',
    target: title.trim(),
    details: body.slice(0, 80),
  });
}
