import { invalidate } from '../data';
import { getBuildingOps } from '../services/unionOps';
import { summarize } from '../services/reports';
import { useSession } from '../store/session';
import { DEMO_ADMIN, DEMO_ADMIN_2, DEMO_CONTRACTOR } from './roles';
import { changeDemo, demoData } from './store';

/** What the server answers in the real app, worked out from the demo's data for the role on screen. */
const seenKey = (buildingId: string) => `${buildingId}:${useSession.getState().userId}`;

export function myNotifications(buildingId: string) {
  const me = useSession.getState().buildings.find((b) => b.id === buildingId);
  const mine = new Set(me?.units?.map((u) => u.unitNumber));
  const list = demoData()
    .notifications.filter((n) => n.building_id === buildingId && (!n.unit_number || me?.role === 'UnionAdmin' || mine.has(n.unit_number)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const seenAt = demoData().seen[seenKey(buildingId)] ?? list[2]?.created_at ?? '';
  return { list, seenAt, unread: list.filter((n) => n.created_at > seenAt).length };
}
export function markNotificationsSeen(buildingId: string) {
  changeDemo((d) => void (d.seen[seenKey(buildingId)] = new Date().toISOString()));
  invalidate();
}

export const occupants = (buildingId: string) => demoData().occupants.filter((o) => o.building_id === buildingId);
export const contractors = () => [{ id: DEMO_CONTRACTOR, name: 'شركة صيانة المصاعد' }];
export const memberNames = (): Record<string, string> => ({ [DEMO_ADMIN]: 'أحمد سامي', [DEMO_ADMIN_2]: 'أمين الصندوق' });

/** Same columns as the server's portfolio_summary(). */
export function portfolio(month: string) {
  const d = demoData();
  return useSession.getState().buildings.filter((r) => r.role === 'UnionAdmin' || r.isAuditor).map((r) => {
    const b = d.buildings.find((x) => x.id === r.id)!;
    const rows = d.transactions.filter((t) => t.buildingId === r.id);
    const ops = getBuildingOps(r.id);
    const all = summarize(rows);
    const now = summarize(rows.filter((t) => t.date.startsWith(month)));
    return {
      building_id: b.id,
      name: b.name,
      address: b.address,
      unit_count: b.unitCount,
      role: r.role,
      is_auditor: !!r.isAuditor,
      opening: ops.financeConfig.residencyOpeningBalance + ops.financeConfig.buildingOpeningBalance,
      income: all.income,
      expense: all.expense,
      month_income: now.income,
      month_expense: now.expense,
      unpaid: all.unpaid,
      pending_requests: ops.paymentRequests.filter((x) => x.status === 'pending').length,
      open_tickets: ops.maintenanceTickets.filter((x) => x.status !== 'resolved').length,
      members: occupants(r.id).length,
      last_activity: rows.reduce((last, t) => (t.date > last ? t.date : last), ''),
      compound: b.compoundId ? d.compound.name : '',
    };
  });
}
