import { fetchAll } from '../data/fetchAll';
import { shrinkImage } from '../lib/image';
import { useEffect, useState } from 'react';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import type { UnitMeta } from './arrears';
import type {
  AnnouncementComment,
  AuditLogEntry,
  BoardMemberRecord,
  BoardTitle,
  Budget,
  Building,
  BuildingFinanceConfig,
  CashCount,
  ExpenseApproval,
  ExpenseCategory,
  MaintenanceTicket,
  MeetingDecision,
  PaymentMethod,
  PaymentRequest,
  RecurringExpense,
  ServiceContact,
  SpecialAssessment,
  Transaction,
  TxMeta,
  VaultTransfer,
  VaultType,
} from '../types';

export type AppLang = 'ar' | 'en';

export interface BuildingOpsData {
  financeConfig: BuildingFinanceConfig;
  txMeta: Record<string, TxMeta>;
  receiptSeq: number;
  paymentRequests: PaymentRequest[];
  specialAssessments: SpecialAssessment[];
  maintenanceTickets: MaintenanceTicket[];
  serviceContacts: ServiceContact[];
  boardMembers: BoardMemberRecord[];
  meetingDecisions: MeetingDecision[];
  announcementComments: AnnouncementComment[];
  auditLogs: AuditLogEntry[];
  vaultTransfers: VaultTransfer[];
  cashCounts: CashCount[];
  budgets: Budget[];
  recurringExpenses: RecurringExpense[];
  /** Expenses signed off by a second admin. Read-only here: written by the server. */
  approvals: Record<string, ExpenseApproval>;
  /** Per-unit details (owner/tenant, fees, opening arrears, access code). */
  unitMeta: Record<string, UnitMeta>;
  /** Main contact phone per unit (WhatsApp reminders). */
  unitPhones: Record<string, string>;
  /** First billing month (yyyy-mm) or ''. */
  billingStart: string;
}

const OPS_KEY = 'union-ops-data-v1';
const LANG_KEY = 'union-app-lang';

export const DEFAULT_FINANCE_CONFIG: BuildingFinanceConfig = {
  residencyOpeningBalance: 0,
  buildingOpeningBalance: 0,
  vaultOpening: {
    cash_drawer: 0,
    bank_instapay: 0,
    emergency_reserve: 0,
  },
  instapayHandle: '',
  vodafoneCashNumber: '',
  bankAccountInfo: '',
};

function emptyBuildingOps(): BuildingOpsData {
  return {
    financeConfig: {
      ...DEFAULT_FINANCE_CONFIG,
      vaultOpening: { ...DEFAULT_FINANCE_CONFIG.vaultOpening },
    },
    txMeta: {},
    receiptSeq: 0,
    paymentRequests: [],
    specialAssessments: [],
    maintenanceTickets: [],
    serviceContacts: [],
    boardMembers: [],
    meetingDecisions: [],
    announcementComments: [],
    auditLogs: [],
    vaultTransfers: [],
    cashCounts: [],
    budgets: [],
    recurringExpenses: [],
    approvals: {},
    unitMeta: {},
    unitPhones: {},
    billingStart: '',
  };
}

function readAllOps(): Record<string, BuildingOpsData> {
  try {
    return JSON.parse(localStorage.getItem(OPS_KEY) || '{}') as Record<string, BuildingOpsData>;
  } catch {
    return {};
  }
}

function writeAllOps(all: Record<string, BuildingOpsData>) {
  try {
    localStorage.setItem(OPS_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage quota errors */
  }
  emitOpsChanged();
}

function emitOpsChanged() {
  window.dispatchEvent(new Event('union-ops-changed'));
  invalidate();
}

function withDefaults(cur: Partial<BuildingOpsData>): BuildingOpsData {
  return {
    ...emptyBuildingOps(),
    ...cur,
    financeConfig: {
      ...DEFAULT_FINANCE_CONFIG,
      ...(cur.financeConfig ?? {}),
      vaultOpening: {
        ...DEFAULT_FINANCE_CONFIG.vaultOpening,
        ...(cur.financeConfig?.vaultOpening ?? {}),
      },
    },
  };
}

/** True when the app runs on Supabase: ops data lives in the database, shared by every device. */
export const opsAreRemote = !!supabase;

export function getBuildingOps(buildingId: string): BuildingOpsData {
  if (!buildingId) return emptyBuildingOps();
  if (opsAreRemote) {
    const cur = remoteCache.get(buildingId);
    if (!cur) void loadRemoteOps(buildingId);
    return cur ?? emptyBuildingOps();
  }
  const cur = readAllOps()[buildingId];
  return cur ? withDefaults(cur) : emptyBuildingOps();
}

/** Applies a change. Locally it is saved in this browser; on Supabase it is shown at once and saved to the database. */
export function updateBuildingOps(
  buildingId: string,
  updater: (cur: BuildingOpsData) => BuildingOpsData,
  /** Runs once the change is saved (right away locally; after the server accepts it on Supabase). */
  onSaved?: () => void,
) {
  if (!buildingId) return;
  if (opsAreRemote) {
    const prev = getBuildingOps(buildingId);
    const next = updater(prev);
    remoteCache.set(buildingId, next);
    emitOpsChanged();
    queueRemoteSave(buildingId, prev, next, onSaved);
    return;
  }
  const all = readAllOps();
  all[buildingId] = updater(getBuildingOps(buildingId));
  writeAllOps(all);
  onSaved?.();
}

export function exportAllOpsData(): Record<string, BuildingOpsData> {
  return opsAreRemote ? Object.fromEntries(remoteCache) : readAllOps();
}

export function importAllOpsData(data: Record<string, BuildingOpsData>) {
  if (!data || typeof data !== 'object' || opsAreRemote) return;
  writeAllOps(data);
}

export function useBuildingOps(buildingId: string): BuildingOpsData {
  const [data, setData] = useState<BuildingOpsData>(() => getBuildingOps(buildingId));
  useEffect(() => {
    const sync = () => setData(getBuildingOps(buildingId));
    sync();
    // On Supabase, refresh when the screen opens and when the user comes back to the tab,
    // so an admin sees new payment proofs and tickets sent from residents' phones.
    const refresh = () => {
      if (opsAreRemote && buildingId && document.visibilityState === 'visible') void loadRemoteOps(buildingId, true);
    };
    refresh();
    window.addEventListener('union-ops-changed', sync);
    document.addEventListener('visibilitychange', refresh);
    const timer = opsAreRemote ? window.setInterval(refresh, 60_000) : 0;
    return () => {
      window.removeEventListener('union-ops-changed', sync);
      document.removeEventListener('visibilitychange', refresh);
      if (timer) window.clearInterval(timer);
    };
  }, [buildingId]);
  return data;
}

/* ---------- Supabase storage for ops data ---------- */
const remoteCache = new Map<string, BuildingOpsData>();
const remoteLoads = new Map<string, Promise<void>>();
const remoteLoadedAt = new Map<string, number>();
/** Resolves to whether the save reached the server. */
const remoteSaves = new Map<string, Promise<boolean>>();

/** Forget everything cached (on sign-in / sign-out). */
export function resetRemoteOps() {
  remoteCache.clear();
  remoteLoadedAt.clear();
}

type Row = Record<string, unknown>;
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const DATE_KEYS = new Set(['date', 'sinceDate', 'meetingDate']);

/** App object -> table row (camelCase -> snake_case; drops undefined and empty dates). */
function toRow(obj: object, omit: string[] = []): Row {
  const row: Row = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || omit.includes(k)) continue;
    if (v === '' && DATE_KEYS.has(k)) continue;
    row[snake(k)] = v;
  }
  return row;
}

/** Table row -> app object (snake_case -> camelCase; null -> missing). */
function fromRow<T>(row: Row, omit: string[] = []): T {
  const obj: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || omit.includes(k)) continue;
    obj[camel(k)] = v;
  }
  return obj as T;
}

type ListKey =
  | 'paymentRequests'
  | 'specialAssessments'
  | 'maintenanceTickets'
  | 'serviceContacts'
  | 'boardMembers'
  | 'meetingDecisions'
  | 'announcementComments'
  | 'auditLogs'
  | 'vaultTransfers'
  | 'cashCounts'
  | 'budgets'
  | 'recurringExpenses';

const LIST_TABLES: { key: ListKey; table: string; order?: string; limit?: number; omit?: string[] }[] = [
  { key: 'paymentRequests', table: 'payment_requests', order: 'created_at', omit: ['proofDataUrl'] },
  { key: 'specialAssessments', table: 'special_assessments', order: 'created_at' },
  { key: 'maintenanceTickets', table: 'maintenance_tickets', order: 'created_at', omit: ['photoDataUrl'] },
  { key: 'serviceContacts', table: 'service_contacts' },
  { key: 'boardMembers', table: 'board_members' },
  { key: 'meetingDecisions', table: 'meeting_decisions', order: 'created_at', omit: ['votes'] },
  { key: 'announcementComments', table: 'announcement_comments', order: 'created_at' },
  // Append-only: never updated or deleted from the app.
  { key: 'auditLogs', table: 'audit_logs', order: 'created_at', limit: 500, omit: ['createdAt'] },
  // Who and when are stamped by the server.
  { key: 'vaultTransfers', table: 'vault_transfers', order: 'created_at', omit: ['createdAt', 'createdByName', 'createdBy'] },
  { key: 'cashCounts', table: 'cash_counts', order: 'created_at', omit: ['createdAt', 'createdByName', 'createdBy'] },
  { key: 'budgets', table: 'budgets', order: 'year' },
  { key: 'recurringExpenses', table: 'recurring_expenses', order: 'created_at', omit: ['createdAt'] },
];

const UNIT_META_KEYS = [
  'ownerFee',
  'occupancy',
  'unitType',
  'residencyOpeningArrears',
  'ownerOpeningArrears',
  'ownerName',
  'tenantName',
  'ownerPhone',
  'tenantPhone',
] as const;

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

const isUuid = (id: unknown) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** Loads all ops data of a building from Supabase into the cache (once, or again when `force`). */
export function loadRemoteOps(buildingId: string, force = false): Promise<void> {
  if (!opsAreRemote || !buildingId) return Promise.resolve();
  const running = remoteLoads.get(buildingId);
  if (running) return running;
  if (!force && remoteCache.has(buildingId)) return Promise.resolve();
  if (force && Date.now() - (remoteLoadedAt.get(buildingId) ?? 0) < 5_000) return Promise.resolve();
  const p = fetchRemoteOps(buildingId)
    .then((data) => {
      // Don't overwrite changes that are still being saved.
      if (remoteSaves.has(buildingId)) return;
      remoteCache.set(buildingId, data);
      remoteLoadedAt.set(buildingId, Date.now());
      emitOpsChanged();
    })
    .catch((e) => console.error('ops load failed', e))
    .finally(() => remoteLoads.delete(buildingId));
  remoteLoads.set(buildingId, p);
  return p;
}

async function fetchRemoteOps(buildingId: string): Promise<BuildingOpsData> {
  const sb = supabase!;
  // Admins: make sure every unit has a row with a random private access code. Fails quietly for non-admins.
  const ensure = await sb.rpc('ensure_unit_details', { p_building: buildingId });
  const isAdmin = !ensure.error;

  const lists = await Promise.all(
    LIST_TABLES.map(async (t) => {
      const query = () => {
        const q = sb.from(t.table).select('*').eq('building_id', buildingId);
        return t.order ? q.order(t.order, { ascending: false }).order('id') : q.order('id');
      };
      return t.limit ? (check(await query().limit(t.limit)) as Row[]) : fetchAll<Row>((from, to) => query().range(from, to));
    }),
  );
  const [settings, details, meta, votes, approvals] = await Promise.all([
    sb.from('building_settings').select('*').eq('building_id', buildingId).maybeSingle(),
    sb.from('unit_details').select('*').eq('building_id', buildingId),
    fetchAll<Row>((from, to) => sb.from('tx_meta').select('*').eq('building_id', buildingId).order('tx_id').range(from, to)),
    sb.from('decision_votes').select('decision_id, voter_key, choice').eq('building_id', buildingId),
    fetchAll<Row>((from, to) =>
      sb.from('expense_approvals').select('tx_id, approved_name, approved_at').eq('building_id', buildingId).order('tx_id').range(from, to),
    ),
  ]);
  const s = check(settings) as Row | null;
  const data = emptyBuildingOps();
  LIST_TABLES.forEach((t, i) => {
    (data[t.key] as unknown[]) = lists[i].map((r) => fromRow(r));
  });
  await attachSignedImageUrls(data);
  const voteRows = (check(votes) ?? []) as Row[];
  data.meetingDecisions = data.meetingDecisions.map((d) => ({
    ...d,
    votes: Object.fromEntries(
      voteRows.filter((v) => v.decision_id === d.id).map((v) => [String(v.voter_key), v.choice as 'yes' | 'no' | 'abstain']),
    ),
  }));
  for (const a of approvals) data.approvals[String(a.tx_id)] = fromRow<ExpenseApproval>(a, ['tx_id']);
  for (const r of meta) {
    const m = fromRow<TxMeta>(r, ['building_id']);
    data.txMeta[m.txId] = m;
  }
  for (const r of (check(details) ?? []) as Row[]) {
    const unit = String(r.unit_number);
    const d = fromRow<Row>(r, ['building_id', 'unit_number', 'phone']);
    data.unitMeta[unit] = d as unknown as UnitMeta;
    if (r.phone) data.unitPhones[unit] = String(r.phone);
  }
  if (s) {
    data.financeConfig = withDefaults({ financeConfig: s.finance_config as BuildingFinanceConfig }).financeConfig;
    data.receiptSeq = Number(s.receipt_seq) || 0;
    data.billingStart = (s.billing_start as string) || '';
  }

  if (isAdmin) await migrateLocalOps(buildingId, data).catch((e) => console.error('local ops migration failed', e));
  return data;
}

/**
 * One time per building: before this version the ops data was kept only in the admin's browser.
 * Upload what this browser has (items already on the server are kept as they are). The flag is set only after success.
 */
async function migrateLocalOps(buildingId: string, server: BuildingOpsData) {
  const flag = `union-ops-migrated-${buildingId}`;
  if (localStorage.getItem(flag)) return;
  const local = readAllOps()[buildingId];
  let localMeta: Record<string, UnitMeta> = {};
  let localStart = '';
  let localPhones: Record<string, string> = {};
  try {
    localMeta = (JSON.parse(localStorage.getItem('union-unit-meta') || '{}') as Record<string, Record<string, UnitMeta>>)[buildingId] ?? {};
    localStart = (JSON.parse(localStorage.getItem('union-billing-start') || '{}') as Record<string, string>)[buildingId] ?? '';
    localPhones = (JSON.parse(localStorage.getItem('union-unit-phones') || '{}') as Record<string, Record<string, string>>)[buildingId] ?? {};
  } catch {
    /* ignore broken local data */
  }
  if (!local && !Object.keys(localMeta).length && !localStart && !Object.keys(localPhones).length) {
    localStorage.setItem(flag, '1');
    return;
  }
  // Only link to transactions that exist on the server.
  const txIds = new Set(
    ((check(await supabase!.from('transactions').select('id').eq('building_id', buildingId)) ?? []) as Row[]).map((r) => String(r.id)),
  );
  const txOrNull = (id?: string) => (id && txIds.has(id) ? id : undefined);
  const next: BuildingOpsData = { ...server, unitMeta: { ...server.unitMeta }, unitPhones: { ...server.unitPhones } };
  if (local) {
    const l = withDefaults(local);
    for (const t of LIST_TABLES) {
      if (t.key === 'auditLogs') continue;
      const have = new Set((server[t.key] as { id: string }[]).map((x) => x.id));
      const extra = (l[t.key] as { id: string }[]).filter((x) => isUuid(x.id) && !have.has(x.id));
      (next[t.key] as unknown[]) = [...(server[t.key] as unknown[]), ...extra];
    }
    next.paymentRequests = next.paymentRequests.map((r) => ({ ...r, transactionId: txOrNull(r.transactionId) }));
    next.maintenanceTickets = next.maintenanceTickets.map((m) => ({ ...m, expenseTxId: txOrNull(m.expenseTxId) }));
    next.txMeta = { ...Object.fromEntries(Object.entries(l.txMeta).filter(([id]) => txIds.has(id))), ...server.txMeta };
    if (!changed(server.financeConfig, DEFAULT_FINANCE_CONFIG)) {
      next.financeConfig = l.financeConfig;
    }
  }
  for (const [unit, m] of Object.entries(localMeta)) next.unitMeta[unit] = { ...next.unitMeta[unit], ...m, accessCode: next.unitMeta[unit]?.accessCode };
  for (const [unit, ph] of Object.entries(localPhones)) if (!next.unitPhones[unit]) next.unitPhones[unit] = ph;
  if (localStart && !server.billingStart) next.billingStart = localStart;
  try {
    await saveRemoteDiff(buildingId, server, next);
    Object.assign(server, next);
    localStorage.setItem(flag, '1');
  } catch (e) {
    console.error('local ops migration failed', e);
  }
}

const BUCKET = 'attachments';

async function uploadDataUrl(path: string, dataUrl: string) {
  const blob = await (await fetch(dataUrl)).blob();
  check(await supabase!.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg' }));
}

/** Turns stored picture paths into short-lived links the page can show. */
async function attachSignedImageUrls(data: BuildingOpsData) {
  const items = [
    ...data.paymentRequests.map((r) => ({ path: (r as { proofPath?: string }).proofPath, set: (u: string) => (r.proofDataUrl = u) })),
    ...data.maintenanceTickets.map((m) => ({ path: (m as { photoPath?: string }).photoPath, set: (u: string) => (m.photoDataUrl = u) })),
  ].filter((x): x is { path: string; set: (u: string) => string } => !!x.path);
  if (!items.length) return;
  const { data: signed } = await supabase!.storage.from(BUCKET).createSignedUrls(items.map((x) => x.path), 3600);
  for (const sgn of signed ?? []) {
    if (!sgn.signedUrl) continue;
    for (const x of items) if (x.path === sgn.path) x.set(sgn.signedUrl);
  }
}

/** Supabase only: an in-app notification to one unit (or the whole building when unitNumber is empty). */
export async function sendInAppNotification(buildingId: string, unitNumber: string | undefined, title: string, body: string) {
  if (!opsAreRemote) return;
  check(await supabase!.from('notifications').insert({ building_id: buildingId, unit_number: unitNumber || null, title, body }));
  invalidate();
}

/** Supabase only: one reminder per unit that owes money. Returns how many were sent. */
export async function sendArrearsReminders(
  buildingId: string,
  rows: { unitNumber: string; cumulativeArrears: number; overdueMonths: number }[],
): Promise<number> {
  if (!opsAreRemote) return 0;
  const late = rows.filter((r) => r.cumulativeArrears > 0);
  if (!late.length) return 0;
  check(
    await supabase!.from('notifications').insert(
      late.map((r) => ({
        building_id: buildingId,
        unit_number: r.unitNumber,
        title: 'تذكير بسداد المستحقات',
        body: `على وحدتك رقم ${r.unitNumber} مستحقات متأخرة قدرها ${r.cumulativeArrears.toLocaleString('ar-EG')} ج.م${
          r.overdueMonths > 0 ? ` عن ${r.overdueMonths} شهر` : ''
        }. يمكنك السداد وإرسال إثبات التحويل من صفحة «بيتي».`,
      })),
    ),
  );
  invalidate();
  return late.length;
}

/** Saves changes in order, one batch at a time per building. */
function queueRemoteSave(buildingId: string, prev: BuildingOpsData, next: BuildingOpsData, onSaved?: () => void) {
  const before = remoteSaves.get(buildingId) ?? Promise.resolve(true);
  const p: Promise<boolean> = before
    .then(() => saveRemoteDiff(buildingId, prev, next))
    .then(() => {
      onSaved?.();
      return true;
    })
    .catch((e: Error) => {
      console.error('ops save failed', e);
      const noNet = !navigator.onLine || /fetch|network|load failed/i.test(e.message);
      window.alert(noNet ? 'النت فصل والتعديل ما اتحفظش. اتأكد من النت وحاول تاني.' : `تعذّر حفظ التعديل على السيرفر:\n${e.message}`);
      remoteCache.delete(buildingId);
      return false;
    })
    .finally(() => {
      if (remoteSaves.get(buildingId) === p) {
        remoteSaves.delete(buildingId);
        // Re-read so codes, server timestamps and other people's changes show up.
        remoteLoadedAt.delete(buildingId);
        void loadRemoteOps(buildingId, true);
      }
    });
  remoteSaves.set(buildingId, p);
}

/** Waits for the changes just made to reach the server: false when they didn't. */
export const opsSaved = (buildingId: string): Promise<boolean> => remoteSaves.get(buildingId) ?? Promise.resolve(true);

const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

async function saveRemoteDiff(buildingId: string, prev: BuildingOpsData, next: BuildingOpsData) {
  const sb = supabase!;

  // Building settings.
  if (
    changed(prev.financeConfig, next.financeConfig) ||
    prev.billingStart !== next.billingStart
  ) {
    check(
      await sb.from('building_settings').upsert({
        building_id: buildingId,
        finance_config: next.financeConfig,
        billing_start: next.billingStart || null,
        updated_at: new Date().toISOString(),
      }),
    );
  }

  // Unit details (access codes are made by the server and never sent from here).
  const units = new Set([...Object.keys(next.unitMeta), ...Object.keys(next.unitPhones)]);
  const unitRows: Row[] = [];
  for (const u of units) {
    const a = next.unitMeta[u];
    const b = prev.unitMeta[u];
    const pick = (m?: UnitMeta) => (m ? Object.fromEntries(UNIT_META_KEYS.map((k) => [k, m[k]])) : {});
    if (changed(pick(a), pick(b)) || next.unitPhones[u] !== prev.unitPhones[u]) {
      unitRows.push({
        building_id: buildingId,
        unit_number: u,
        ...toRow(pick(a)),
        phone: next.unitPhones[u] || null,
      });
    }
  }
  if (unitRows.length) check(await sb.from('unit_details').upsert(unitRows, { onConflict: 'building_id,unit_number' }));

  // Lists: insert new, update changed, delete removed.
  for (const t of LIST_TABLES) {
    const before = new Map((prev[t.key] as { id: string }[]).map((x) => [x.id, x]));
    const after = next[t.key] as { id: string }[];
    const strip = (x: object) => toRow(x, t.omit);
    const inserts: Row[] = [];
    for (const item of after) {
      const old = before.get(item.id);
      if (!old) inserts.push({ ...strip(item), building_id: buildingId });
      else if (t.key !== 'auditLogs' && changed(strip(old), strip(item))) {
        check(await sb.from(t.table).update(strip(item)).eq('id', item.id));
      }
    }
    // Pictures go to Storage; the row keeps only the file path.
    if (t.key === 'paymentRequests' || t.key === 'maintenanceTickets') {
      const isProof = t.key === 'paymentRequests';
      for (const r of inserts) {
        const item = after.find((x) => x.id === r.id) as { proofDataUrl?: string; photoDataUrl?: string } | undefined;
        const dataUrl = isProof ? item?.proofDataUrl : item?.photoDataUrl;
        if (!dataUrl?.startsWith('data:')) continue;
        const path = isProof
          ? `${buildingId}/_proofs/${r.unit_number}/${r.id}`
          : `${buildingId}/_tickets/${r.id}`;
        await uploadDataUrl(path, dataUrl);
        r[isProof ? 'proof_path' : 'photo_path'] = path;
      }
    }
    if (t.key === 'paymentRequests') {
      // New requests must start as "pending" (database rule); an admin then applies the review fields.
      const reviewed = inserts.filter((r) => r.status !== 'pending');
      const asPending = inserts.map((r) =>
        r.status === 'pending' ? r : { ...r, status: 'pending', receipt_number: null, transaction_id: null, reviewed_at: null, rejection_reason: null },
      );
      if (asPending.length) check(await sb.from(t.table).insert(asPending));
      for (const r of reviewed) check(await sb.from(t.table).update(r).eq('id', r.id as string));
    } else if (inserts.length) check(await sb.from(t.table).insert(inserts));
    if (t.key !== 'auditLogs') {
      const keep = new Set(after.map((x) => x.id));
      const removed = [...before.keys()].filter((id) => !keep.has(id));
      if (removed.length) check(await sb.from(t.table).delete().in('id', removed));
    }
  }

  // Votes: one row per voter per decision.
  const voteRows: Row[] = [];
  for (const d of next.meetingDecisions) {
    const old = prev.meetingDecisions.find((x) => x.id === d.id)?.votes ?? {};
    for (const [voter, choice] of Object.entries(d.votes ?? {})) {
      if (old[voter] !== choice) voteRows.push({ decision_id: d.id, building_id: buildingId, voter_key: voter, choice });
    }
  }
  if (voteRows.length) check(await sb.from('decision_votes').upsert(voteRows, { onConflict: 'decision_id,voter_key' }));

  // Payment method / receipt number per transaction.
  for (const [txId, m] of Object.entries(next.txMeta)) {
    const old = prev.txMeta[txId];
    if (!old) check(await sb.from('tx_meta').insert({ ...toRow(m), building_id: buildingId }));
    else if (changed(old, m)) check(await sb.from('tx_meta').update(toRow(m)).eq('tx_id', txId));
  }
  const removedMeta = Object.keys(prev.txMeta).filter((id) => !(id in next.txMeta));
  if (removedMeta.length) check(await sb.from('tx_meta').delete().in('tx_id', removedMeta));
}

/* ---------- Language Toggle (Optional AR / EN) ---------- */
export function getAppLang(): AppLang {
  const v = localStorage.getItem(LANG_KEY);
  return v === 'en' ? 'en' : 'ar';
}

export function setAppLang(lang: AppLang) {
  localStorage.setItem(LANG_KEY, lang);
  window.dispatchEvent(new Event('union-lang-changed'));
}

export function useAppLang(): [AppLang, (l: AppLang) => void] {
  const [lang, setLangState] = useState<AppLang>(() => getAppLang());
  useEffect(() => {
    const sync = () => setLangState(getAppLang());
    window.addEventListener('union-lang-changed', sync);
    return () => window.removeEventListener('union-lang-changed', sync);
  }, []);
  return [lang, setAppLang];
}

/* ---------- Audit Log ---------- */
export function appendAuditLog(
  buildingId: string,
  entry: Omit<AuditLogEntry, 'id' | 'buildingId' | 'createdAt'>,
) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    auditLogs: [
      {
        ...entry,
        id: crypto.randomUUID(),
        buildingId,
        createdAt: new Date().toISOString(),
      },
      ...cur.auditLogs,
    ].slice(0, 500),
  }));
}

/* ---------- Finance Config & Opening Balances ---------- */
export function saveBuildingFinanceConfig(
  buildingId: string,
  config: BuildingFinanceConfig,
  actor: { name: string; role: string },
) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    financeConfig: config,
    auditLogs: [
      {
        id: crypto.randomUUID(),
        buildingId,
        actorName: actor.name || 'مدير الاتحاد',
        actorRole: actor.role,
        action: 'تحديث الأرصدة الافتتاحية وقنوات السداد',
        target: 'الخزينة والإعدادات المالية',
        details: `افتتاحي الإقامة ${config.residencyOpeningBalance} ج.م · الملاك ${config.buildingOpeningBalance} ج.م`,
        createdAt: new Date().toISOString(),
      },
      ...cur.auditLogs,
    ].slice(0, 500),
  }));
}

/* ---------- Transaction Metadata & Receipt Numbers ---------- */
/** Next receipt number, e.g. REC-2026-0007. On Supabase the server hands out the number, so two admins never get the same one. */
export async function nextReceiptNumber(buildingId: string): Promise<string> {
  const year = new Date().getFullYear();
  let nextNum = 1;
  if (opsAreRemote) {
    const { data, error } = await supabase!.rpc('next_receipt_number', { p_building: buildingId });
    if (error) throw new Error(error.message);
    nextNum = Number(data);
    const cur = remoteCache.get(buildingId);
    if (cur) remoteCache.set(buildingId, { ...cur, receiptSeq: nextNum });
  } else {
    updateBuildingOps(buildingId, (cur) => {
      nextNum = (cur.receiptSeq || 0) + 1;
      return { ...cur, receiptSeq: nextNum };
    });
  }
  return `REC-${year}-${String(nextNum).padStart(4, '0')}`;
}

/** Reads the building's data again after a server function changed it. */
export async function reloadOps(buildingId: string) {
  if (!opsAreRemote) return;
  await opsSaved(buildingId);
  remoteLoadedAt.delete(buildingId);
  await loadRemoteOps(buildingId, true);
}

export function setTxMeta(buildingId: string, txId: string, meta: Omit<TxMeta, 'txId'>) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    txMeta: {
      ...cur.txMeta,
      [txId]: { ...cur.txMeta[txId], ...meta, txId },
    },
  }));
}

export function defaultVaultForMethod(method: PaymentMethod): VaultType {
  return method === 'cash' ? 'cash_drawer' : 'bank_instapay';
}

export function hasDuplicateReference(buildingId: string, referenceCode: string, ignoreReqId?: string): boolean {
  const clean = referenceCode.trim().toLowerCase();
  if (!clean) return false;
  const ops = getBuildingOps(buildingId);
  const inReqs = ops.paymentRequests.some(
    (r) => r.id !== ignoreReqId && r.status !== 'rejected' && r.referenceCode.trim().toLowerCase() === clean,
  );
  const inTx = Object.values(ops.txMeta).some((m) => (m.referenceCode ?? '').trim().toLowerCase() === clean);
  return inReqs || inTx;
}

/* ---------- Payment Requests (Resident Proof -> Admin Approval) ---------- */
export function submitPaymentRequest(
  buildingId: string,
  req: Omit<PaymentRequest, 'id' | 'buildingId' | 'status' | 'createdAt'>,
): PaymentRequest {
  const item: PaymentRequest = {
    ...req,
    id: crypto.randomUUID(),
    buildingId,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    paymentRequests: [item, ...cur.paymentRequests],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        buildingId,
        actorName: req.submittedBy || `شقة ${req.unitNumber}`,
        actorRole: 'ساكن',
        action: 'إرسال إثبات سداد للمراجعة',
        target: `شقة ${req.unitNumber}`,
        details: `${req.amount} ج.م · ${req.paymentMethod}${req.referenceCode ? ` · مرجع ${req.referenceCode}` : ''}`,
        createdAt: new Date().toISOString(),
      },
      ...cur.auditLogs,
    ].slice(0, 500),
  }));
  return item;
}

export function markPaymentRequestApproved(
  buildingId: string,
  reqId: string,
  receiptNumber: string,
  transactionId: string,
  actor: { name: string; role: string },
) {
  const approved = getBuildingOps(buildingId).paymentRequests.find((r) => r.id === reqId);
  const notify = () => {
    if (!approved) return;
    void sendInAppNotification(
      buildingId,
      approved.unitNumber,
      'تم اعتماد دفعتك ✅',
      `تم اعتماد تحويل بمبلغ ${approved.amount} ج.م عن شهر ${approved.month}، ورقم الإيصال ${receiptNumber}.`,
    ).catch((e) => console.error(e));
  };
  updateBuildingOps(buildingId, (cur) => {
    const req = cur.paymentRequests.find((r) => r.id === reqId);
    return {
      ...cur,
      paymentRequests: cur.paymentRequests.map((r) =>
        r.id === reqId
          ? { ...r, status: 'approved', receiptNumber, transactionId, reviewedAt: new Date().toISOString() }
          : r,
      ),
      auditLogs: [
        {
          id: crypto.randomUUID(),
          buildingId,
          actorName: actor.name || 'مدير الاتحاد',
          actorRole: actor.role,
          action: 'اعتماد تحويل وإصدار إيصال',
          target: `شقة ${req?.unitNumber ?? ''}`,
          details: `إيصال ${receiptNumber} بمبلغ ${req?.amount ?? 0} ج.م`,
          createdAt: new Date().toISOString(),
        },
        ...cur.auditLogs,
      ].slice(0, 500),
    };
  }, notify);
}

export function rejectPaymentRequest(
  buildingId: string,
  reqId: string,
  reason: string,
  actor: { name: string; role: string },
) {
  const rejected = getBuildingOps(buildingId).paymentRequests.find((r) => r.id === reqId);
  const notify = () => {
    if (!rejected) return;
    void sendInAppNotification(
      buildingId,
      rejected.unitNumber,
      'لم يتم اعتماد التحويل',
      `تحويل بمبلغ ${rejected.amount} ج.م عن شهر ${rejected.month} لم يُعتمد: ${reason.trim() || 'لم يتم التحقق من التحويل'}. تواصل مع إدارة العمارة أو أرسل إثباتًا جديدًا.`,
    ).catch((e) => console.error(e));
  };
  updateBuildingOps(buildingId, (cur) => {
    const req = cur.paymentRequests.find((r) => r.id === reqId);
    return {
      ...cur,
      paymentRequests: cur.paymentRequests.map((r) =>
        r.id === reqId
          ? { ...r, status: 'rejected', rejectionReason: reason.trim() || 'لم يتم التحقق من التحويل', reviewedAt: new Date().toISOString() }
          : r,
      ),
      auditLogs: [
        {
          id: crypto.randomUUID(),
          buildingId,
          actorName: actor.name || 'مدير الاتحاد',
          actorRole: actor.role,
          action: 'رفض إثبات سداد',
          target: `شقة ${req?.unitNumber ?? ''}`,
          details: reason.trim() || 'بيانات غير مطابقة',
          createdAt: new Date().toISOString(),
        },
        ...cur.auditLogs,
      ].slice(0, 500),
    };
  }, notify);
}

/* ---------- Special Assessments (Emergency Building Obligations) ---------- */
export function addSpecialAssessment(
  buildingId: string,
  assessment: Omit<SpecialAssessment, 'id' | 'buildingId' | 'createdAt'>,
  actor: { name: string; role: string },
): SpecialAssessment {
  const item: SpecialAssessment = {
    ...assessment,
    id: crypto.randomUUID(),
    buildingId,
    createdAt: new Date().toISOString(),
  };
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    specialAssessments: [item, ...cur.specialAssessments],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        buildingId,
        actorName: actor.name || 'مدير الاتحاد',
        actorRole: actor.role,
        action: 'اعتماد مطالبة مالية على الملاك',
        target: item.title,
        details: `إجمالي ${item.totalAmount} ج.م موزع على ${Object.keys(item.perUnit).length} وحدة`,
        createdAt: new Date().toISOString(),
      },
      ...cur.auditLogs,
    ].slice(0, 500),
  }));
  return item;
}

export function deleteSpecialAssessment(
  buildingId: string,
  id: string,
  actor: { name: string; role: string },
) {
  updateBuildingOps(buildingId, (cur) => {
    const item = cur.specialAssessments.find((a) => a.id === id);
    return {
      ...cur,
      specialAssessments: cur.specialAssessments.filter((a) => a.id !== id),
      auditLogs: [
        {
          id: crypto.randomUUID(),
          buildingId,
          actorName: actor.name || 'مدير الاتحاد',
          actorRole: actor.role,
          action: 'إلغاء مطالبة استثنائية',
          target: item?.title ?? id,
          details: `مبلغ ${item?.totalAmount ?? 0} ج.م`,
          createdAt: new Date().toISOString(),
        },
        ...cur.auditLogs,
      ].slice(0, 500),
    };
  });
}

/* ---------- Maintenance Tickets ---------- */
export function addMaintenanceTicket(
  buildingId: string,
  ticket: Omit<MaintenanceTicket, 'id' | 'buildingId' | 'status' | 'createdAt' | 'updatedAt'>,
): MaintenanceTicket {
  const now = new Date().toISOString();
  const item: MaintenanceTicket = {
    ...ticket,
    id: crypto.randomUUID(),
    buildingId,
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    maintenanceTickets: [item, ...cur.maintenanceTickets],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        buildingId,
        actorName: ticket.reportedBy || 'عضو',
        actorRole: 'بلاغ صيانة',
        action: 'فتح بلاغ صيانة جديد',
        target: ticket.title,
        details: ticket.unitNumber ? `وحدة ${ticket.unitNumber}` : 'المرافق العامة',
        createdAt: now,
      },
      ...cur.auditLogs,
    ].slice(0, 500),
  }));
  return item;
}

export function updateMaintenanceTicket(
  buildingId: string,
  id: string,
  patch: Partial<MaintenanceTicket>,
  actor: { name: string; role: string },
) {
  const now = new Date().toISOString();
  updateBuildingOps(buildingId, (cur) => {
    const prev = cur.maintenanceTickets.find((t) => t.id === id);
    return {
      ...cur,
      maintenanceTickets: cur.maintenanceTickets.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: now } : t)),
      auditLogs: [
        {
          id: crypto.randomUUID(),
          buildingId,
          actorName: actor.name || 'مدير الاتحاد',
          actorRole: actor.role,
          action: 'تحديث بلاغ صيانة',
          target: prev?.title ?? id,
          details: `${patch.status ? `الحالة: ${patch.status}` : ''}${patch.expenseTxId ? ' · تم ترحيل التكلفة لمصروف' : ''}`,
          createdAt: now,
        },
        ...cur.auditLogs,
      ].slice(0, 500),
    };
  });
}

/* ---------- Service & Emergency Directory ---------- */
export function addServiceContact(
  buildingId: string,
  contact: Omit<ServiceContact, 'id' | 'buildingId'>,
  actor: { name: string; role: string },
) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    serviceContacts: [{ ...contact, id: crypto.randomUUID(), buildingId }, ...cur.serviceContacts],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        buildingId,
        actorName: actor.name || 'مدير الاتحاد',
        actorRole: actor.role,
        action: 'إضافة جهة خدمة لدليل العمارة',
        target: contact.name,
        details: `${contact.specialty} · ${contact.phone}`,
        createdAt: new Date().toISOString(),
      },
      ...cur.auditLogs,
    ].slice(0, 500),
  }));
}

export function deleteServiceContact(buildingId: string, id: string) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    serviceContacts: cur.serviceContacts.filter((c) => c.id !== id),
  }));
}

/* ---------- Board Structure & Max 3 Auditors ---------- */
export function addBoardMember(
  buildingId: string,
  member: Omit<BoardMemberRecord, 'id' | 'buildingId'>,
  actor: { name: string; role: string },
) {
  const cur = getBuildingOps(buildingId);
  if (member.title === 'auditor') {
    const auditorsCount = cur.boardMembers.filter((m) => m.title === 'auditor').length;
    if (auditorsCount >= 3) {
      throw new Error('الحد الأقصى لمراجعي الحسابات هو 3 مراجعين للعمارة');
    }
  }
  updateBuildingOps(buildingId, (state) => ({
    ...state,
    boardMembers: [...state.boardMembers, { ...member, id: crypto.randomUUID(), buildingId }],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        buildingId,
        actorName: actor.name || 'مدير الاتحاد',
        actorRole: actor.role,
        action: 'تعيين عضو مجلس إدارة / مراجع',
        target: member.name,
        details: member.title,
        createdAt: new Date().toISOString(),
      },
      ...state.auditLogs,
    ].slice(0, 500),
  }));
}

export function updateBoardMemberTitle(buildingId: string, id: string, title: BoardTitle) {
  const cur = getBuildingOps(buildingId);
  if (title === 'auditor') {
    const others = cur.boardMembers.filter((m) => m.id !== id && m.title === 'auditor').length;
    if (others >= 3) throw new Error('الحد الأقصى لمراجعي الحسابات هو 3 مراجعين للعمارة');
  }
  updateBuildingOps(buildingId, (state) => ({
    ...state,
    boardMembers: state.boardMembers.map((m) => (m.id === id ? { ...m, title } : m)),
  }));
}

export function deleteBoardMember(buildingId: string, id: string) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    boardMembers: cur.boardMembers.filter((m) => m.id !== id),
  }));
}

/* ---------- Meeting Minutes & Voting ---------- */
export function addMeetingDecision(
  buildingId: string,
  decision: Omit<MeetingDecision, 'id' | 'buildingId' | 'votes' | 'createdAt'>,
  actor: { name: string; role: string },
) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    meetingDecisions: [
      { ...decision, id: crypto.randomUUID(), buildingId, votes: {}, createdAt: new Date().toISOString() },
      ...cur.meetingDecisions,
    ],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        buildingId,
        actorName: actor.name || 'مدير الاتحاد',
        actorRole: actor.role,
        action: 'نشر محضر اجتماع / قرار جمعية',
        target: decision.title,
        details: decision.meetingDate,
        createdAt: new Date().toISOString(),
      },
      ...cur.auditLogs,
    ].slice(0, 500),
  }));
}

export function castDecisionVote(
  buildingId: string,
  decisionId: string,
  voterKey: string,
  choice: 'yes' | 'no' | 'abstain',
) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    meetingDecisions: cur.meetingDecisions.map((d) =>
      d.id === decisionId ? { ...d, votes: { ...d.votes, [voterKey]: choice } } : d,
    ),
  }));
}

export function deleteMeetingDecision(buildingId: string, id: string) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    meetingDecisions: cur.meetingDecisions.filter((d) => d.id !== id),
  }));
}

/* ---------- Structured Comments on Announcements ---------- */
export function addAnnouncementComment(
  buildingId: string,
  comment: Omit<AnnouncementComment, 'id' | 'buildingId' | 'createdAt'>,
) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    announcementComments: [
      ...cur.announcementComments,
      { ...comment, id: crypto.randomUUID(), buildingId, createdAt: new Date().toISOString() },
    ],
  }));
}

/* ---------- Demo Seed for Rich Initial Showcase ---------- */
export function seedUnionOpsIfEmpty(buildingId: string) {
  const all = readAllOps();
  if (all[buildingId]) return;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const seeded: BuildingOpsData = {
    financeConfig: {
      residencyOpeningBalance: 1200,
      buildingOpeningBalance: 4500,
      vaultOpening: {
        cash_drawer: 1700,
        bank_instapay: 1500,
        emergency_reserve: 2500,
      },
      instapayHandle: 'union.example@instapay',
      vodafoneCashNumber: '01000000000',
      bankAccountInfo: 'حساب اتحاد الشاغلين — رقم تجريبي 0000-123456',
    },
    txMeta: {},
    receiptSeq: 3,
    paymentRequests: [
      {
        id: 'req-demo-1',
        buildingId,
        unitNumber: '3',
        fundKey: 'internal_residents',
        amount: 450,
        paymentMethod: 'instapay',
        vault: 'bank_instapay',
        referenceCode: 'IP-984210',
        month: today.slice(0, 7),
        notes: 'تحويل اشتراك الشهر عبر إنستاباي',
        submittedBy: 'ساكن شقة 3',
        status: 'pending',
        createdAt: now.toISOString(),
      },
    ],
    specialAssessments: [],
    maintenanceTickets: [
      {
        id: 'mnt-demo-1',
        buildingId,
        unitNumber: '4',
        category: 'elevator',
        priority: 'urgent',
        title: 'اهتزاز خفيف عند توقف المصعد بالدور الرابع',
        description: 'المصعد يصدر صوت احتكاك بسيط عند التوقف، يرجى المراجعة مع فني الصيانة.',
        status: 'in_progress',
        contractorName: 'شركة النيل للمصاعد',
        estimatedCost: 650,
        reportedBy: 'شقة 4',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      {
        id: 'mnt-demo-2',
        buildingId,
        category: 'electricity',
        priority: 'normal',
        title: 'تغيير كشاف إنارة المدخل الرئيسي',
        description: 'الكشاف العلوي بجانب البوابة يحتاج لاستبدال.',
        status: 'new',
        reportedBy: 'شقة 1',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ],
    serviceContacts: [
      { id: 'srv-1', buildingId, name: 'الأسطى حسن — سباك العمارة', specialty: 'سباكة وصرف', phone: '01011223344', notes: 'متاح يومياً من 9 ص إلى 9 م' },
      { id: 'srv-2', buildingId, name: 'مهندس كريم — فني كهرباء', specialty: 'كهرباء وإنارة ومواتير', phone: '01122334455', notes: 'صيانة لوحة الكهرباء والموتور' },
      { id: 'srv-3', buildingId, name: 'طوارئ المصعد (شركة النيل)', specialty: 'صيانة مصاعد', phone: '01233445566', notes: 'استجابة للأعطال الطارئة خلال ساعة', isEmergency: true },
      { id: 'srv-4', buildingId, name: 'طوارئ الغاز الطبيعي', specialty: 'طوارئ عامة', phone: '129', notes: 'الخط الساخن لطوارئ الغاز', isEmergency: true },
    ],
    boardMembers: [
      { id: 'brd-1', buildingId, name: 'أ. طارق محمود', title: 'president', unitNumber: '1', phone: '01000000001', sinceDate: '2025-01-01' },
      { id: 'brd-2', buildingId, name: 'م. سلمى عبد الرحمن', title: 'treasurer', unitNumber: '2', phone: '01000000002', sinceDate: '2025-01-01' },
      { id: 'brd-3', buildingId, name: 'أ. خالد إبراهيم', title: 'auditor', unitNumber: '5', phone: '01000000005', sinceDate: '2025-01-01' },
    ],
    meetingDecisions: [
      {
        id: 'dec-1',
        buildingId,
        title: 'محضر الجمعية العمومية — خطة صيانة الواجهة والمدخل',
        meetingDate: today,
        attendeesSummary: 'حضور 9 وحدات من أصل 12 وحدة',
        decisionsText: '1. فصل صندوق الإقامة والتشغيل عن صندوق صيانة الأصول.\n2. تفعيل التحصيل عبر إنستاباي وإصدار إيصالات رقمية برمز QR.\n3. تخصيص احتياطي شهري للمصعد.',
        pollQuestion: 'هل توافق على تركيب كاميرا إضافية في الجراج من فائض صندوق الملاك؟',
        votes: { '1': 'yes', '2': 'yes', '5': 'abstain' },
        createdBy: 'رئيس الاتحاد',
        createdAt: now.toISOString(),
      },
    ],
    announcementComments: [],
    vaultTransfers: [],
    cashCounts: [],
    approvals: {},
    budgets: [
      {
        id: 'bud-demo-1',
        buildingId,
        year: now.getFullYear(),
        lines: { guard: 30000, cleaning: 9000, electricity: 5000, elevator: 14400, plumbing: 4000 },
        otherIncome: 0,
        approvedOn: null,
      },
    ],
    recurringExpenses: [
      { id: 'rec-demo-1', buildingId, name: 'أجر البواب', item: 'guard', categoryKey: 'internal_residents', amount: 2500, everyMonths: 1, startMonth: today.slice(0, 7), supplier: '', active: true, createdAt: now.toISOString() },
      { id: 'rec-demo-2', buildingId, name: 'عقد صيانة المصعد', item: 'elevator', categoryKey: 'building_obligations', amount: 1200, everyMonths: 1, startMonth: today.slice(0, 7), supplier: 'شركة النيل للمصاعد', active: true, createdAt: now.toISOString() },
    ],
    unitMeta: {},
    unitPhones: {},
    billingStart: '',
    auditLogs: [
      {
        id: 'aud-1',
        buildingId,
        actorName: 'مدير الاتحاد',
        actorRole: 'رئيس الاتحاد',
        action: 'تأسيس سجل العمارة المالي',
        target: 'عمارة النموذج',
        details: 'ضبط الأرصدة الافتتاحية وتفعيل الفصل بين صندوق الإقامة وصندوق الملاك',
        createdAt: now.toISOString(),
      },
    ],
  };
  all[buildingId] = seeded;
  try {
    localStorage.setItem(OPS_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

/** A picture picked on the phone, made small enough to upload. */
export async function pictureToDataUrl(file: File): Promise<string> {
  const picture = await shrinkImage(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذّر قراءة الملف'));
    reader.readAsDataURL(picture);
  });
}

/* ---------- Public unit statement (no login, unlocked by the unit's access code) ---------- */
export interface UnitStatement {
  building: Building;
  categories: ExpenseCategory[];
  unit: { areaM2: number; monthlyFee: number } | null;
  details: UnitMeta;
  settings: { financeConfig: Partial<BuildingFinanceConfig>; billingStart: string | null } | null;
  transactions: Transaction[];
  txMeta: Record<string, TxMeta>;
  specialAssessments: SpecialAssessment[];
}

/** Supabase mode: reads one unit's statement through a server function that checks the access code. null = wrong code. */
export async function fetchUnitStatement(buildingId: string, unitNumber: string, code: string): Promise<UnitStatement | null> {
  const { data, error } = await supabase!.rpc('unit_statement', { p_building: buildingId, p_unit: unitNumber, p_code: code });
  if (error) throw new Error(error.message);
  return (data as UnitStatement | null) ?? null;
}

/** The ops data a unit statement carries, in the usual shape. */
export function opsFromStatement(st: UnitStatement): BuildingOpsData {
  return {
    ...withDefaults({ financeConfig: st.settings?.financeConfig as BuildingFinanceConfig }),
    txMeta: st.txMeta ?? {},
    specialAssessments: st.specialAssessments ?? [],
    billingStart: st.settings?.billingStart ?? '',
  };
}
