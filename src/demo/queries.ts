import { invalidate } from '../data';
import { getBuildingOps, updateBuildingOps } from '../services/unionOps';
import type { CityFee } from '../services/fees';
import { localDate } from '../lib/today';
import { summarize } from '../services/reports';
import { useSession } from '../store/session';
import type { ProviderHome } from '../services/jobs';
import type { MaintenanceStatus, ServiceContact } from '../types';
import { DEMO_ADMIN, DEMO_ADMIN_2 } from './roles';
import { addDemoNotifications, changeDemo, demoData } from './store';

/** What the server answers in the real app, worked out from the demo's data for the role on screen. */
const seenKey = (buildingId: string) => `${buildingId}:${useSession.getState().userId}`;

/** Mirrors sees_group() in the database: a group's units, the admins and the auditors. */
export function seesGroup(buildingId: string, groupId?: string | null) {
  if (!groupId) return true;
  const me = useSession.getState().buildings.find((b) => b.id === buildingId);
  const group = getBuildingOps(buildingId).unitGroups.find((g) => g.id === groupId);
  return me?.role === 'UnionAdmin' || !!me?.isAuditor || !!me?.units?.some((u) => group?.unitNumbers.includes(u.unitNumber));
}

export function myNotifications(buildingId: string) {
  const me = useSession.getState().buildings.find((b) => b.id === buildingId);
  const provider = me?.role === 'Contractor' ? myEntry(buildingId)?.id : undefined;
  const mine = new Set(me?.units?.map((u) => u.unitNumber));
  const list = demoData()
    .notifications.filter((n) => n.building_id === buildingId && n.provider_id === provider && seesGroup(buildingId, n.group_id) && (!n.unit_number || me?.role === 'UnionAdmin' || mine.has(n.unit_number)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const seenAt = demoData().seen[seenKey(buildingId)] ?? list[2]?.created_at ?? '';
  return { list, seenAt, unread: list.filter((n) => n.created_at > seenAt).length };
}
export function markNotificationsSeen(buildingId: string) {
  changeDemo((d) => void (d.seen[seenKey(buildingId)] = new Date().toISOString()));
  invalidate();
}

export const occupants = (buildingId: string) => demoData().occupants.filter((o) => o.building_id === buildingId);
/** Mirrors end_tenancy() in the database. */
export const endTenancy = (buildingId: string, unit: string) =>
  changeDemo((d) => void (d.occupants = d.occupants.filter((o) => !(o.building_id === buildingId && o.unit === unit && o.type === 'tenant'))));

/** Made up, like the rest of the demo. */
export const cityFees = (): CityFee[] => [
  { unitType: 'apartment', fund: 'residency', fee: 1100, buildings: 6 },
  { unitType: 'apartment', fund: 'owner', fee: 280, buildings: 6 },
  { unitType: 'shop', fund: 'residency', fee: 550, buildings: 5 },
];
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

/* ---------- Required jobs and service providers ---------- */
/** The signed-in provider's entry in the building's list. */
const myEntry = (buildingId: string) => getBuildingOps(buildingId).serviceContacts.find((c) => c.userId === useSession.getState().userId && !c.endedOn);

export const jobUpdates = (ticketId: string) => demoData().jobUpdates.filter((u) => u.ticketId === ticketId);

/** Same answer as the server's provider_home(). */
export function providerHome(): ProviderHome[] {
  return useSession.getState().buildings.flatMap(({ id }) => {
    const me = myEntry(id);
    if (!me) return [];
    const ops = getBuildingOps(id);
    const money = demoData()
      .transactions.filter((t) => t.buildingId === id && t.providerId === me.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    const sum = (status: 'Paid' | 'Unpaid') => money.filter((t) => t.status === status).reduce((s, t) => s + t.amount, 0);
    return [
      {
        buildingId: id,
        provider: me.name,
        kind: me.kind,
        owed: sum('Unpaid'),
        paid: sum('Paid'),
        money: money.map(({ id: tx, date, description, amount, status }) => ({ id: tx, date, description, amount, status })),
        contracts: ops.recurringExpenses
          .filter((r) => r.active && r.providerId === me.id)
          .map((r) => ({ id: r.id, name: r.name, amount: r.amount, everyMonths: r.everyMonths })),
        jobs: ops.maintenanceTickets
          .filter((t) => t.providerId === me.id)
          .map((t) => ({
            id: t.id,
            title: t.title,
            description: t.description,
            category: t.category,
            priority: t.priority,
            status: t.status,
            dueDate: t.dueDate,
            unitNumber: t.unitNumber,
            photoUrl: t.photoDataUrl,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            updates: jobUpdates(t.id).filter((u) => u.providerId === me.id),
          })),
      },
    ];
  });
}

export function addJobUpdate(job: { id: string; buildingId: string }, u: { note?: string; amount?: number; status?: MaintenanceStatus; photo?: File }) {
  const { name, role } = useSession.getState();
  const byAdmin = role === 'UnionAdmin';
  const ticket = getBuildingOps(job.buildingId).maintenanceTickets.find((t) => t.id === job.id)!;
  const createdAt = new Date().toISOString();
  changeDemo((d) => {
    d.jobUpdates = [
      ...d.jobUpdates,
      {
        id: crypto.randomUUID(),
        ticketId: job.id,
        providerId: ticket.providerId,
        authorName: name,
        byAdmin,
        status: u.status,
        note: u.note?.trim() ?? '',
        amount: u.amount,
        photoUrl: u.photo && URL.createObjectURL(u.photo),
        createdAt,
      },
    ];
  });
  updateBuildingOps(job.buildingId, (cur) => ({
    ...cur,
    maintenanceTickets: cur.maintenanceTickets.map((t) => (t.id === job.id ? { ...t, status: u.status ?? t.status, updatedAt: createdAt } : t)),
  }));
  if (byAdmin && ticket.providerId) addDemoNotifications([{ buildingId: job.buildingId, providerId: ticket.providerId, title: 'رد من الإدارة على شغلك', body: ticket.title }]);
}

export const providerCodes = () => demoData().providerCodes;
export const addProviderCode = (providerId: string) =>
  changeDemo((d) => void (d.providerCodes = [...d.providerCodes.filter((c) => c.providerId !== providerId), { code: 'TAGRUBA123', providerId }]));

export function endProvider(c: ServiceContact) {
  changeDemo((d) => void (d.providerCodes = d.providerCodes.filter((x) => x.providerId !== c.id)));
  updateBuildingOps(c.buildingId, (cur) => ({
    ...cur,
    serviceContacts: cur.serviceContacts.map((x) => (x.id === c.id ? { ...x, endedOn: localDate() } : x)),
  }));
}
