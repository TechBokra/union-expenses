import { check } from '../data/fetchAll';
import { shrinkImage } from '../lib/image';
import { useEffect, useState } from 'react';
import { invalidate, redraw, useRedraw, useSharedQuery } from '../data';
import { clearSignedUrls, signedUrls } from '../data/signedUrls';
import { supabase } from '../data/supabase';
import { appStorage } from '../demo/mode';
import type { UnitArrearsRow, UnitMeta } from './arrears';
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
  FeeChange,
  FeeDecision,
  FinalAccount,
  ItemExemption,
  MaintenanceTicket,
  MeetingDecision,
  PaymentMethod,
  PaymentRequest,
  RecurringExpense,
  ServiceContact,
  SpecialAssessment,
  Transaction,
  TxMeta,
  UnionRegistry,
  UnitGroup,
  VaultTransfer,
  VaultType,
} from '../types';
import { MAINT_STATUS_LABEL } from '../types';

type AppLang = 'ar' | 'en';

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
  /** In the demo, the whole log. On Supabase only lines added since the last read: useAuditLogs reads the log itself. */
  auditLogs: AuditLogEntry[];
  vaultTransfers: VaultTransfer[];
  cashCounts: CashCount[];
  budgets: Budget[];
  recurringExpenses: RecurringExpense[];
  /** Expenses signed off by a second admin. Read-only here: written by the server. */
  approvals: Record<string, ExpenseApproval>;
  unitGroups: UnitGroup[];
  itemExemptions: ItemExemption[];
  /** Fees that units had before a change. Written by services/fees and the server only. */
  feeHistory: FeeChange[];
  /** These three are written by services/decisions and services/fees only. */
  feeDecisions: FeeDecision[];
  finalAccounts: FinalAccount[];
  registry: UnionRegistry;
  /** Per-unit details (owner/tenant, fees, opening arrears, access code). */
  unitMeta: Record<string, UnitMeta>;
  /** Main contact phone per unit (WhatsApp reminders). */
  unitPhones: Record<string, string>;
  /** First billing month (yyyy-mm) or ''. */
  billingStart: string;
}

const OPS_KEY = 'union-ops-data-v1';
const LANG_KEY = 'union-app-lang';

const DEFAULT_FINANCE_CONFIG: BuildingFinanceConfig = {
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
    unitGroups: [],
    itemExemptions: [],
    feeHistory: [],
    feeDecisions: [],
    finalAccounts: [],
    registry: {},
    unitMeta: {},
    unitPhones: {},
    billingStart: '',
  };
}

/** The demo's records, parsed again only when what is stored has changed. */
let parsed: { raw: string; all: Record<string, BuildingOpsData> } = { raw: '{}', all: {} };

function readAllOps(): Record<string, BuildingOpsData> {
  const raw = appStorage().getItem(OPS_KEY) || '{}';
  if (raw === parsed.raw) return parsed.all;
  try {
    parsed = { raw, all: JSON.parse(raw) as Record<string, BuildingOpsData> };
  } catch {
    parsed = { raw, all: {} };
  }
  return parsed.all;
}

function writeAllOps(all: Record<string, BuildingOpsData>) {
  try {
    appStorage().setItem(OPS_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage quota errors */
  }
  emitOpsChanged();
}

/** Redraws what shows these records. The demo's other answers are made from them too, so there it also reads those again. */
function emitOpsChanged() {
  window.dispatchEvent(new Event('union-ops-changed'));
  redraw();
  if (!opsAreRemote) invalidate();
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
    const prev = remoteCache.get(buildingId);
    if (!prev) {
      // Without the saved records we can't tell what changed, and saving would put zeros over real figures.
      window.alert(OPS_NOT_LOADED);
      assertOpsLoaded(buildingId);
      return;
    }
    const next = updater(prev);
    bumpEpoch(buildingId);
    remoteCache.set(buildingId, next);
    emitOpsChanged();
    queueRemoteSave(buildingId, prev, next, onSaved);
    return;
  }
  writeAllOps({ ...readAllOps(), [buildingId]: updater(getBuildingOps(buildingId)) });
  onSaved?.();
}

/** Throws unless the building's records are on screen. For forms that save everything they show. */
export function assertOpsLoaded(buildingId: string) {
  if (!opsAreRemote || remoteCache.has(buildingId)) return;
  void loadRemoteOps(buildingId);
  throw new Error(OPS_NOT_LOADED);
}

/** Waits for the building's records before a change made of several steps. Throws when they can't be read. */
export async function requireOps(buildingId: string) {
  if (!opsAreRemote || remoteCache.has(buildingId)) return;
  await loadRemoteOps(buildingId);
  assertOpsLoaded(buildingId);
}

export function useBuildingOps(buildingId: string): BuildingOpsData {
  const [data, setData] = useState<BuildingOpsData>(() => getBuildingOps(buildingId));
  useEffect(() => {
    const sync = () => setData(getBuildingOps(buildingId));
    sync();
    window.addEventListener('union-ops-changed', sync);
    const unwatch = watchBuilding(buildingId);
    return () => {
      window.removeEventListener('union-ops-changed', sync);
      unwatch();
    };
  }, [buildingId]);
  return data;
}

/** True when the building's records could not be read, so its figures on screen are not real. */
export function useOpsFailed(buildingId: string): boolean {
  useRedraw();
  return remoteFailed.has(buildingId) && !remoteCache.has(buildingId);
}

/* ---------- Keeping the screen up to date ---------- */
const REFRESH_MS = 60_000;
const watched = new Map<string, number>();
let timer = 0;

/** Every minute, and when the user comes back to the tab: new payment proofs, tickets and transactions from other phones. */
function refreshWatched() {
  if (document.visibilityState !== 'visible') return;
  for (const id of watched.keys()) void loadRemoteOps(id, true);
  invalidate();
}

/** One refresh for the whole page, however many parts of it show the building. */
function watchBuilding(buildingId: string): () => void {
  if (!opsAreRemote || !buildingId) return () => {};
  void loadRemoteOps(buildingId, true);
  if (!watched.size) {
    timer = window.setInterval(refreshWatched, REFRESH_MS);
    document.addEventListener('visibilitychange', refreshWatched);
  }
  watched.set(buildingId, (watched.get(buildingId) ?? 0) + 1);
  return () => {
    const left = watched.get(buildingId)! - 1;
    if (left) watched.set(buildingId, left);
    else watched.delete(buildingId);
    if (!watched.size) {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWatched);
    }
  };
}

/* ---------- Supabase storage for ops data ---------- */
const OPS_NOT_LOADED = 'بيانات العمارة لسه ما اتحملتش، فمحفظناش حاجة. اتأكد من النت وحاول تاني.';
/** Moving between pages this soon after a read uses what we have. */
const FRESH_MS = 20_000;
const remoteCache = new Map<string, BuildingOpsData>();
const remoteLoads = new Map<string, { epoch: number; done: Promise<void> }>();
const remoteLoadedAt = new Map<string, number>();
const remoteFailed = new Set<string>();
/** Buildings whose units are known to have their access codes. */
/** Resolves to whether the save reached the server. */
const remoteSaves = new Map<string, Promise<boolean>>();
/** Goes up with every change, so an answer that was on its way when the change was made is not shown over it. */
const epochs = new Map<string, number>();
let accountEpoch = 0;
const epochOf = (buildingId: string) => accountEpoch + (epochs.get(buildingId) ?? 0);
const bumpEpoch = (buildingId: string) => void epochs.set(buildingId, (epochs.get(buildingId) ?? 0) + 1);

/** Forget everything cached (on sign-in / sign-out). */
export function resetRemoteOps() {
  accountEpoch += 1;
  remoteCache.clear();
  remoteLoadedAt.clear();
  remoteFailed.clear();
  clearSignedUrls();
}

type Row = Record<string, unknown>;
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const DATE_KEYS = new Set(['date', 'sinceDate', 'meetingDate', 'decidedOn', 'dueDate', 'endedOn']);

/**
 * App object -> table row (camelCase -> snake_case; drops undefined and empty dates).
 * With `old`, a field that had a value and was emptied is sent as null, so it is emptied on the server too.
 */
export function toRow(obj: object, omit: string[] = [], old?: object): Row {
  const row: Row = {};
  const now = obj as Row;
  for (const [k, v] of Object.entries(old ?? {})) {
    if (omit.includes(k) || v === undefined || v === null || v === '') continue;
    if (now[k] === undefined || (now[k] === '' && DATE_KEYS.has(k))) row[snake(k)] = null;
  }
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
  | 'unitGroups'
  | 'itemExemptions'
  | 'paymentRequests'
  | 'specialAssessments'
  | 'maintenanceTickets'
  | 'serviceContacts'
  | 'boardMembers'
  | 'meetingDecisions'
  | 'announcementComments'
  | 'vaultTransfers'
  | 'cashCounts'
  | 'budgets'
  | 'recurringExpenses';

/** Decisions of the assembly are recorded one at a time, by services/decisions. */
const DECISION_KEYS = ['voteId', 'decidedOn', 'decisionNote', 'inForce', 'approvedOn', 'approvalNote', 'changedAt'];

const LIST_TABLES: { key: ListKey; table: string; omit?: string[] }[] = [
  // First, because announcements and claims point to a group.
  { key: 'unitGroups', table: 'unit_groups', omit: ['createdAt'] },
  { key: 'itemExemptions', table: 'item_exemptions', omit: ['createdAt', ...DECISION_KEYS] },
  { key: 'paymentRequests', table: 'payment_requests', omit: ['proofDataUrl'] },
  { key: 'specialAssessments', table: 'special_assessments' },
  { key: 'maintenanceTickets', table: 'maintenance_tickets', omit: ['photoDataUrl'] },
  { key: 'serviceContacts', table: 'service_contacts', omit: ['userId'] },
  { key: 'boardMembers', table: 'board_members' },
  { key: 'meetingDecisions', table: 'meeting_decisions', omit: ['votes', 'sentOn', 'sentNote'] },
  { key: 'announcementComments', table: 'announcement_comments' },
  // Who and when are stamped by the server.
  { key: 'vaultTransfers', table: 'vault_transfers', omit: ['createdAt', 'createdByName', 'createdBy'] },
  { key: 'cashCounts', table: 'cash_counts', omit: ['createdAt', 'createdByName', 'createdBy'] },
  { key: 'budgets', table: 'budgets', omit: DECISION_KEYS },
  { key: 'recurringExpenses', table: 'recurring_expenses', omit: ['createdAt'] },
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

const isUuid = (id: unknown) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** Loads all ops data of a building from Supabase into the cache (once, or again when `force`). */
function loadRemoteOps(buildingId: string, force = false): Promise<void> {
  if (!opsAreRemote || !buildingId) return Promise.resolve();
  const epoch = epochOf(buildingId);
  const running = remoteLoads.get(buildingId);
  if (running?.epoch === epoch) return running.done;
  if (!force && remoteCache.has(buildingId)) return Promise.resolve();
  if (force && Date.now() - (remoteLoadedAt.get(buildingId) ?? 0) < FRESH_MS) return Promise.resolve();
  const current = () => epochOf(buildingId) === epoch;
  const load = {
    epoch,
    done: fetchRemoteOps(buildingId)
      .then((data) => {
        // Changes made meanwhile win; they read everything again once they are saved.
        if (!current() || remoteSaves.has(buildingId)) return;
        remoteCache.set(buildingId, data);
        remoteLoadedAt.set(buildingId, Date.now());
        remoteFailed.delete(buildingId);
        emitOpsChanged();
        addPictureLinks(buildingId).catch((e) => console.error('picture links', e));
      })
      .catch((e) => {
        console.error('ops load failed', e);
        if (!current()) return;
        remoteFailed.add(buildingId);
        redraw();
      })
      .finally(() => {
        if (remoteLoads.get(buildingId) === load) remoteLoads.delete(buildingId);
      }),
  };
  remoteLoads.set(buildingId, load);
  return load.done;
}

async function fetchRemoteOps(buildingId: string): Promise<BuildingOpsData> {
  // Everything in one answer. Payer names, receipts and transfer numbers of other people's units are left out.
  const all = check(await supabase!.rpc('building_ops', { p_building: buildingId })) as Record<string, Row[]> & { is_admin: boolean; building_settings: Row | null; union_registry: Row | null };
  const { is_admin: isAdmin, building_settings: s, unit_details: details, tx_meta: meta, decision_votes: votes, expense_approvals: approvals } = all;
  const data = emptyBuildingOps();
  for (const t of LIST_TABLES) (data[t.key] as unknown[]) = all[t.table].map((r) => fromRow(r));
  data.feeHistory = all.unit_fee_history.map((r) => fromRow<FeeChange>(r));
  data.feeDecisions = all.fee_decisions.map((r) => ({
    ...fromRow<FeeDecision>(r),
    units: all.fee_decision_units.filter((u) => u.decision_id === r.id).map((u) => fromRow<FeeDecision['units'][number]>(u, ['decision_id'])),
  }));
  data.finalAccounts = all.final_accounts.map((r) => fromRow<FinalAccount>(r));
  data.registry = all.union_registry ? fromRow<UnionRegistry>(all.union_registry) : {};
  data.meetingDecisions = data.meetingDecisions.map((d) => ({
    ...d,
    votes: Object.fromEntries(
      votes.filter((v) => v.decision_id === d.id).map((v) => [String(v.voter_key), v.choice as 'yes' | 'no' | 'abstain']),
    ),
  }));
  for (const a of approvals) data.approvals[String(a.tx_id)] = fromRow<ExpenseApproval>(a, ['tx_id', 'building_id', 'approved_by']);
  for (const r of meta) {
    const m = fromRow<TxMeta>(r, ['building_id']);
    data.txMeta[m.txId] = m;
  }
  for (const r of details) {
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
/** Links to the pictures come after the records, so the screen doesn't wait for them. */
async function addPictureLinks(buildingId: string) {
  const now = remoteCache.get(buildingId);
  if (!now) return;
  const epoch = epochOf(buildingId);
  const paths = [...now.paymentRequests.map((r) => r.proofPath), ...now.maintenanceTickets.map((m) => m.photoPath)].filter((p): p is string => !!p);
  if (!paths.length) return;
  const urls = await signedUrls(supabase!, paths);
  const cur = remoteCache.get(buildingId);
  if (!cur || epochOf(buildingId) !== epoch) return;
  const link = (path?: string) => (path ? urls.get(path) : undefined);
  remoteCache.set(buildingId, {
    ...cur,
    paymentRequests: cur.paymentRequests.map((r) => ({ ...r, proofDataUrl: link(r.proofPath) ?? r.proofDataUrl })),
    maintenanceTickets: cur.maintenanceTickets.map((m) => ({ ...m, photoDataUrl: link(m.photoPath) ?? m.photoDataUrl })),
  });
  emitOpsChanged();
}

/** `forOwner`: about the owner's share, so in a rented unit it goes to the owner and not to the tenant. */
async function saveNotifications(rows: { buildingId: string; unitNumber?: string; forOwner?: boolean; title: string; body: string }[]) {
  if (supabase) check(await supabase.from('notifications').insert(rows.map((r) => ({ building_id: r.buildingId, unit_number: r.unitNumber || null, for_owner: !!r.forOwner, title: r.title, body: r.body }))));
  else (await import('../demo/store')).addDemoNotifications(rows);
  invalidate();
}

/** An in-app notification to one unit (or the whole building when unitNumber is empty). */
const sendInAppNotification = (buildingId: string, unitNumber: string | undefined, forOwner: boolean, title: string, body: string) =>
  saveNotifications([{ buildingId, unitNumber, forOwner, title, body }]);

/** One reminder per unit that owes money, or in a rented unit one for each side that owes. Returns how many were sent. */
export async function sendArrearsReminders(
  buildingId: string,
  rows: Pick<UnitArrearsRow, 'unitNumber' | 'occupancy' | 'residencyArrears' | 'ownerArrears' | 'cumulativeArrears' | 'overdueMonths'>[],
): Promise<number> {
  const note = (unitNumber: string, forOwner: boolean, what: string, amount: number, extra = '') => ({
    buildingId,
    unitNumber,
    forOwner,
    title: 'تذكير بسداد المستحقات',
    body: `على وحدتك رقم ${unitNumber} ${what} ${amount.toLocaleString('ar-EG')} ج.م${extra}. يمكنك السداد وإرسال إثبات التحويل من صفحة «بيتي».`,
  });
  const notes = rows.flatMap((r) => {
    if (r.cumulativeArrears <= 0) return [];
    if (r.occupancy !== 'rented')
      return [note(r.unitNumber, false, 'مستحقات متأخرة قدرها', r.cumulativeArrears, r.overdueMonths > 0 ? ` عن ${r.overdueMonths} شهر` : '')];
    return [
      ...(r.residencyArrears > 0 ? [note(r.unitNumber, false, 'اشتراكات متأخرة قدرها', r.residencyArrears)] : []),
      ...(r.ownerArrears > 0 ? [note(r.unitNumber, true, 'مساهمة مالك متأخرة قدرها', r.ownerArrears)] : []),
    ];
  });
  if (notes.length) await saveNotifications(notes);
  return notes.length;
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
      bumpEpoch(buildingId);
      remoteCache.delete(buildingId);
      return false;
    })
    .finally(() => {
      if (remoteSaves.get(buildingId) === p) {
        remoteSaves.delete(buildingId);
        // Re-read so codes, server timestamps and other people's changes show up.
        remoteLoadedAt.delete(buildingId);
        void loadRemoteOps(buildingId, true);
        // The database may have changed other things in turn (notifications, for one).
        invalidate();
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
        ...toRow(pick(a), [], pick(b)),
        phone: next.unitPhones[u] || null,
      });
    }
  }
  if (unitRows.length) check(await sb.from('unit_details').upsert(unitRows, { onConflict: 'building_id,unit_number' }));

  // Lists: insert new, update changed, delete removed.
  for (const t of LIST_TABLES) {
    const before = new Map((prev[t.key] as { id: string }[]).map((x) => [x.id, x]));
    const after = next[t.key] as { id: string }[];
    const strip = (x: object, old?: object) => toRow(x, t.omit, old);
    const inserts: Row[] = [];
    for (const item of after) {
      const old = before.get(item.id);
      if (!old) inserts.push({ ...strip(item), building_id: buildingId });
      else {
        // Only what changed: the rest may have been changed by someone else since it was read.
        const was = strip(old);
        const now = Object.entries(strip(item, old)).filter(([k, v]) => changed(v, was[k]));
        if (now.length) check(await sb.from(t.table).update(Object.fromEntries(now)).eq('id', item.id));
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
    const keep = new Set(after.map((x) => x.id));
    const removed = [...before.keys()].filter((id) => !keep.has(id));
    if (removed.length) check(await sb.from(t.table).delete().in('id', removed));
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
    else if (changed(old, m)) check(await sb.from('tx_meta').update(toRow(m, [], old)).eq('tx_id', txId));
  }
  const removedMeta = Object.keys(prev.txMeta).filter((id) => !(id in next.txMeta));
  if (removedMeta.length) check(await sb.from('tx_meta').delete().in('tx_id', removedMeta));

  // The log is append-only, and written last: it tells only what was really saved.
  const logged = new Set(prev.auditLogs.map((l) => l.id));
  const lines = next.auditLogs.filter((l) => !logged.has(l.id)).map((l) => ({ ...toRow(l, ['createdAt']), building_id: buildingId }));
  if (lines.length) check(await sb.from('audit_logs').insert(lines));
}

/* ---------- Language Toggle (Optional AR / EN) ---------- */
const getAppLang = (): AppLang => (localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ar');

function setAppLang(lang: AppLang) {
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
const MAX_LOG = 500;
type LogLine = Omit<AuditLogEntry, 'id' | 'buildingId' | 'createdAt'>;
interface Actor {
  name: string;
  role: string;
}
const by = (actor: Actor) => ({ actorName: actor.name || 'مدير الاتحاد', actorRole: actor.role });

/** The database writes these lines by itself (0022_server_checks.sql), so they are only added here when there is no server. */
const SERVER_LOGS = new Set([
  'تعديل معاملة مالية',
  'حذف معاملة مالية',
  'تغيير حالة سداد معاملة',
  'تحديث الأرصدة الافتتاحية وقنوات السداد',
  'تحديث بيانات العمارة',
  'إرسال إثبات سداد للمراجعة',
  'اعتماد تحويل وإصدار إيصال',
  'رفض إثبات سداد',
  'إلغاء مطالبة استثنائية',
  'فتح بلاغ صيانة جديد',
  'تحديث بلاغ صيانة',
  'حذف نقل فلوس',
  'إضافة جهة خدمة لدليل العمارة',
]);
const loggedByServer = (line: LogLine) => opsAreRemote && SERVER_LOGS.has(line.action);

/** The records with one more line in the log. */
const withLog = (cur: BuildingOpsData, buildingId: string, line: LogLine): BuildingOpsData =>
  loggedByServer(line)
    ? cur
    : {
        ...cur,
        auditLogs: [{ ...line, id: crypto.randomUUID(), buildingId, createdAt: new Date().toISOString() }, ...cur.auditLogs].slice(0, MAX_LOG),
      };

/** Applies a change together with its line in the log. */
export function changeWithLog(
  buildingId: string,
  line: LogLine | ((cur: BuildingOpsData) => LogLine),
  change: (cur: BuildingOpsData) => BuildingOpsData,
  onSaved?: () => void,
) {
  updateBuildingOps(buildingId, (cur) => withLog(change(cur), buildingId, typeof line === 'function' ? line(cur) : line), onSaved);
}

/** A line about something already saved elsewhere, so it is written even when the building's records aren't loaded. */
export function appendAuditLog(buildingId: string, line: LogLine) {
  if (loggedByServer(line)) return;
  if (!opsAreRemote || remoteCache.has(buildingId)) return changeWithLog(buildingId, line, (cur) => cur);
  void supabase!
    .from('audit_logs')
    .insert({ ...toRow(line), building_id: buildingId })
    .then(({ error }) => error && console.error('audit log', error.message));
}

/** The building's log, newest first. Read only where it is shown: it is the longest list we keep. */
export function useAuditLogs(buildingId: string, enabled: boolean): AuditLogEntry[] {
  const local = useBuildingOps(buildingId).auditLogs;
  const remote = useSharedQuery(
    ['audit', buildingId, enabled],
    async () => {
      if (!opsAreRemote || !enabled || !buildingId) return [];
      const q = supabase!.from('audit_logs').select('*').eq('building_id', buildingId);
      const rows = check(await q.order('created_at', { ascending: false }).order('id').limit(MAX_LOG)) as Row[];
      return rows.map((r) => fromRow<AuditLogEntry>(r));
    },
    [] as AuditLogEntry[],
  );
  if (!opsAreRemote) return local;
  const have = new Set(remote.map((l) => l.id));
  return [...local.filter((l) => !have.has(l.id)), ...remote].slice(0, MAX_LOG);
}

/* ---------- Finance Config & Opening Balances ---------- */
export function saveBuildingFinanceConfig(buildingId: string, config: BuildingFinanceConfig, actor: Actor) {
  changeWithLog(
    buildingId,
    {
      ...by(actor),
      action: 'تحديث الأرصدة الافتتاحية وقنوات السداد',
      target: 'الخزينة والإعدادات المالية',
      details: `افتتاحي الإقامة ${config.residencyOpeningBalance} ج.م · الملاك ${config.buildingOpeningBalance} ج.م`,
    },
    (cur) => ({ ...cur, financeConfig: config }),
  );
}

/* ---------- Transaction Metadata & Receipt Numbers ---------- */
/** Next receipt number, e.g. REC-2026-0007. On Supabase the server hands out the number, so two admins never get the same one. */
export async function nextReceiptNumber(buildingId: string): Promise<string> {
  const year = new Date().getFullYear();
  let nextNum = 1;
  if (opsAreRemote) {
    nextNum = Number(check(await supabase!.rpc('next_receipt_number', { p_building: buildingId })));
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
  bumpEpoch(buildingId);
  remoteLoadedAt.delete(buildingId);
  await loadRemoteOps(buildingId, true);
}

export function setTxMeta(buildingId: string, txId: string, meta: Omit<TxMeta, 'txId'>) {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    txMeta: { ...cur.txMeta, [txId]: { ...cur.txMeta[txId], ...meta, txId } },
  }));
}

/** After a transaction is deleted. The server drops its details by itself, so this only clears our copy. */
export function forgetTx(buildingId: string, txId: string) {
  const drop = (cur: BuildingOpsData): BuildingOpsData => {
    const { [txId]: _meta, ...txMeta } = cur.txMeta;
    const { [txId]: _approval, ...approvals } = cur.approvals;
    return { ...cur, txMeta, approvals };
  };
  if (!opsAreRemote) return updateBuildingOps(buildingId, drop);
  const cur = remoteCache.get(buildingId);
  if (cur) remoteCache.set(buildingId, drop(cur));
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
) {
  const item: PaymentRequest = { ...req, id: crypto.randomUUID(), buildingId, status: 'pending', createdAt: new Date().toISOString() };
  changeWithLog(
    buildingId,
    {
      actorName: req.submittedBy || `شقة ${req.unitNumber}`,
      actorRole: 'ساكن',
      action: 'إرسال إثبات سداد للمراجعة',
      target: `شقة ${req.unitNumber}`,
      details: `${req.amount} ج.م · ${req.paymentMethod}${req.referenceCode ? ` · مرجع ${req.referenceCode}` : ''}`,
    },
    (cur) => ({ ...cur, paymentRequests: [item, ...cur.paymentRequests] }),
  );
}

/** A review that was started and never finished (the phone closed) is open to others again after this long. */
const CLAIM_MS = 2 * 60_000;

/**
 * Takes a pending request for review, so one transfer can't be recorded twice (a double tap, or both admins at once).
 * Throws when it was already reviewed or someone is on it. Give it back with releasePaymentRequest if the review fails.
 */
export async function claimPaymentRequest(buildingId: string, reqId: string) {
  await requireOps(buildingId);
  if (opsAreRemote) {
    // Two plain filters, one after the other: the API refuses an "or" on a column that the update doesn't return.
    const claim = () => supabase!.from('payment_requests').update({ reviewed_at: new Date().toISOString() }).eq('id', reqId).eq('status', 'pending');
    if (check(await claim().is('reviewed_at', null).select('id')).length) return;
    if (check(await claim().lt('reviewed_at', new Date(Date.now() - CLAIM_MS).toISOString()).select('id')).length) return;
    void reloadOps(buildingId);
  } else if (getBuildingOps(buildingId).paymentRequests.some((r) => r.id === reqId && r.status === 'pending')) return;
  throw new Error('التحويل ده اتراجع قبل كده أو المدير التاني بيراجعه دلوقتي.');
}

export async function releasePaymentRequest(reqId: string) {
  if (opsAreRemote) await supabase!.from('payment_requests').update({ reviewed_at: null }).eq('id', reqId).eq('status', 'pending');
}

/** Saves the outcome of a review and tells the unit about it. */
function reviewPaymentRequest(
  buildingId: string,
  reqId: string,
  patch: Partial<PaymentRequest>,
  line: (req?: PaymentRequest) => LogLine,
  message: (req: PaymentRequest) => [title: string, body: string],
) {
  const find = (ops: BuildingOpsData) => ops.paymentRequests.find((r) => r.id === reqId);
  const req = find(getBuildingOps(buildingId));
  changeWithLog(
    buildingId,
    (cur) => line(find(cur)),
    (cur) => ({
      ...cur,
      paymentRequests: cur.paymentRequests.map((r) => (r.id === reqId ? { ...r, ...patch, reviewedAt: new Date().toISOString() } : r)),
    }),
    () => {
      if (req) void sendInAppNotification(buildingId, req.unitNumber, req.fundKey === 'building_obligations', ...message(req)).catch((e) => console.error(e));
    },
  );
}

export function markPaymentRequestApproved(buildingId: string, reqId: string, receiptNumber: string, transactionId: string, actor: Actor) {
  reviewPaymentRequest(
    buildingId,
    reqId,
    { status: 'approved', receiptNumber, transactionId },
    (req) => ({
      ...by(actor),
      action: 'اعتماد تحويل وإصدار إيصال',
      target: `شقة ${req?.unitNumber ?? ''}`,
      details: `إيصال ${receiptNumber} بمبلغ ${req?.amount ?? 0} ج.م`,
    }),
    (req) => ['تم اعتماد دفعتك ✅', `تم اعتماد تحويل بمبلغ ${req.amount} ج.م عن شهر ${req.month}، ورقم الإيصال ${receiptNumber}.`],
  );
}

export function rejectPaymentRequest(buildingId: string, reqId: string, reason: string, actor: Actor) {
  const why = reason.trim() || 'لم يتم التحقق من التحويل';
  reviewPaymentRequest(
    buildingId,
    reqId,
    { status: 'rejected', rejectionReason: why },
    (req) => ({
      ...by(actor),
      action: 'رفض إثبات سداد',
      target: `شقة ${req?.unitNumber ?? ''}`,
      details: reason.trim() || 'بيانات غير مطابقة',
    }),
    (req) => [
      'لم يتم اعتماد التحويل',
      `تحويل بمبلغ ${req.amount} ج.م عن شهر ${req.month} لم يُعتمد: ${why}. تواصل مع إدارة العمارة أو أرسل إثباتًا جديدًا.`,
    ],
  );
}

/* ---------- Special Assessments (Emergency Building Obligations) ---------- */
export function addSpecialAssessment(
  buildingId: string,
  assessment: Omit<SpecialAssessment, 'id' | 'buildingId' | 'createdAt'>,
  actor: Actor,
) {
  const item: SpecialAssessment = { ...assessment, id: crypto.randomUUID(), buildingId, createdAt: new Date().toISOString() };
  changeWithLog(
    buildingId,
    {
      ...by(actor),
      action: 'اعتماد مطالبة مالية على الملاك',
      target: item.title,
      details: `إجمالي ${item.totalAmount} ج.م موزع على ${Object.keys(item.perUnit).length} وحدة`,
    },
    (cur) => ({ ...cur, specialAssessments: [item, ...cur.specialAssessments] }),
  );
}

export function deleteSpecialAssessment(buildingId: string, id: string, actor: Actor) {
  changeWithLog(
    buildingId,
    (cur) => {
      const item = cur.specialAssessments.find((a) => a.id === id);
      return { ...by(actor), action: 'إلغاء مطالبة استثنائية', target: item?.title ?? id, details: `مبلغ ${item?.totalAmount ?? 0} ج.م` };
    },
    (cur) => ({ ...cur, specialAssessments: cur.specialAssessments.filter((a) => a.id !== id) }),
  );
}

/* ---------- Groups of units, and units left out of an item ---------- */
const put = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);

/** Adds the group, or changes it when it exists. */
export const saveUnitGroup = (buildingId: string, group: UnitGroup) =>
  updateBuildingOps(buildingId, (cur) => ({ ...cur, unitGroups: put(cur.unitGroups, group) }));
/** The server refuses to delete a group that an announcement or a claim uses. */
export const deleteUnitGroup = (buildingId: string, id: string) =>
  updateBuildingOps(buildingId, (cur) => ({ ...cur, unitGroups: cur.unitGroups.filter((g) => g.id !== id) }));

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Other units or other items need a decision of their own, so the old one goes, here and on the server. */
export const saveExemption = (buildingId: string, x: Pick<ItemExemption, 'id' | 'items' | 'unitNumbers' | 'reason'>) =>
  updateBuildingOps(buildingId, (cur) => {
    const old = cur.itemExemptions.find((o) => o.id === x.id);
    const covered = !!old && sameSet(old.items, x.items) && sameSet(old.unitNumbers, x.unitNumbers);
    return { ...cur, itemExemptions: put(cur.itemExemptions, covered ? { ...old, ...x } : { ...x, buildingId, inForce: false }) };
  });
export const deleteExemption = (buildingId: string, id: string) =>
  updateBuildingOps(buildingId, (cur) => ({ ...cur, itemExemptions: cur.itemExemptions.filter((x) => x.id !== id) }));

/* ---------- Maintenance Tickets ---------- */
export function addMaintenanceTicket(
  buildingId: string,
  ticket: Omit<MaintenanceTicket, 'id' | 'buildingId' | 'status' | 'createdAt' | 'updatedAt'>,
) {
  const now = new Date().toISOString();
  const item: MaintenanceTicket = { ...ticket, id: crypto.randomUUID(), buildingId, status: 'new', createdAt: now, updatedAt: now };
  changeWithLog(
    buildingId,
    {
      actorName: ticket.reportedBy || 'عضو',
      actorRole: 'بلاغ صيانة',
      action: 'فتح بلاغ صيانة جديد',
      target: ticket.title,
      details: ticket.unitNumber ? `وحدة ${ticket.unitNumber}` : 'المرافق العامة',
    },
    (cur) => ({ ...cur, maintenanceTickets: [item, ...cur.maintenanceTickets] }),
  );
}

export function updateMaintenanceTicket(buildingId: string, id: string, patch: Partial<MaintenanceTicket>, actor: Actor) {
  changeWithLog(
    buildingId,
    (cur) => ({
      ...by(actor),
      action: 'تحديث بلاغ صيانة',
      target: cur.maintenanceTickets.find((t) => t.id === id)?.title ?? id,
      details: `${patch.status ? `الحالة: ${MAINT_STATUS_LABEL[patch.status]}` : ''}${patch.expenseTxId ? ' · تم ترحيل التكلفة لمصروف' : ''}`,
    }),
    (cur) => ({
      ...cur,
      maintenanceTickets: cur.maintenanceTickets.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t)),
    }),
  );
}

export function deleteMaintenanceTicket(buildingId: string, id: string) {
  updateBuildingOps(buildingId, (cur) => ({ ...cur, maintenanceTickets: cur.maintenanceTickets.filter((t) => t.id !== id) }));
}

/* ---------- Service & Emergency Directory ---------- */
export function addServiceContact(buildingId: string, contact: Omit<ServiceContact, 'id' | 'buildingId'>, actor: Actor) {
  changeWithLog(
    buildingId,
    { ...by(actor), action: 'إضافة جهة خدمة لدليل العمارة', target: contact.name, details: `${contact.specialty} · ${contact.phone}` },
    (cur) => ({ ...cur, serviceContacts: [{ ...contact, id: crypto.randomUUID(), buildingId }, ...cur.serviceContacts] }),
  );
}

export function updateServiceContact(buildingId: string, id: string, patch: Partial<ServiceContact>) {
  updateBuildingOps(buildingId, (cur) => ({ ...cur, serviceContacts: cur.serviceContacts.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
}

export function deleteServiceContact(buildingId: string, id: string) {
  updateBuildingOps(buildingId, (cur) => ({ ...cur, serviceContacts: cur.serviceContacts.filter((c) => c.id !== id) }));
}

/* ---------- Board Structure & Max 3 Auditors ---------- */
function checkAuditorLimit(buildingId: string, title: BoardTitle, exceptId?: string) {
  if (title !== 'auditor') return;
  const others = getBuildingOps(buildingId).boardMembers.filter((m) => m.id !== exceptId && m.title === 'auditor').length;
  if (others >= 3) throw new Error('الحد الأقصى لمراجعي الحسابات هو 3 مراجعين للعمارة');
}

export function addBoardMember(buildingId: string, member: Omit<BoardMemberRecord, 'id' | 'buildingId'>, actor: Actor) {
  checkAuditorLimit(buildingId, member.title);
  changeWithLog(
    buildingId,
    { ...by(actor), action: 'تعيين عضو مجلس إدارة / مراجع', target: member.name, details: member.title },
    (cur) => ({ ...cur, boardMembers: [...cur.boardMembers, { ...member, id: crypto.randomUUID(), buildingId }] }),
  );
}

export function updateBoardMemberTitle(buildingId: string, id: string, title: BoardTitle) {
  checkAuditorLimit(buildingId, title, id);
  updateBuildingOps(buildingId, (cur) => ({ ...cur, boardMembers: cur.boardMembers.map((m) => (m.id === id ? { ...m, title } : m)) }));
}

export function deleteBoardMember(buildingId: string, id: string) {
  updateBuildingOps(buildingId, (cur) => ({ ...cur, boardMembers: cur.boardMembers.filter((m) => m.id !== id) }));
}

/* ---------- Meeting Minutes & Voting ---------- */
export function addMeetingDecision(
  buildingId: string,
  decision: Omit<MeetingDecision, 'id' | 'buildingId' | 'votes' | 'createdAt'>,
  actor: Actor,
) {
  changeWithLog(
    buildingId,
    { ...by(actor), action: 'نشر محضر اجتماع / قرار جمعية', target: decision.title, details: decision.meetingDate },
    (cur) => ({
      ...cur,
      meetingDecisions: [{ ...decision, id: crypto.randomUUID(), buildingId, votes: {}, createdAt: new Date().toISOString() }, ...cur.meetingDecisions],
    }),
  );
}

export function castDecisionVote(buildingId: string, decisionId: string, voterKey: string, choice: 'yes' | 'no' | 'abstain') {
  updateBuildingOps(buildingId, (cur) => ({
    ...cur,
    meetingDecisions: cur.meetingDecisions.map((d) => (d.id === decisionId ? { ...d, votes: { ...d.votes, [voterKey]: choice } } : d)),
  }));
}

export function deleteMeetingDecision(buildingId: string, id: string) {
  updateBuildingOps(buildingId, (cur) => ({ ...cur, meetingDecisions: cur.meetingDecisions.filter((d) => d.id !== id) }));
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
  feeHistory?: FeeChange[];
  /** Only the ones this unit is in. */
  exemptions?: ItemExemption[];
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
    feeHistory: st.feeHistory ?? [],
    itemExemptions: st.exemptions ?? [],
    billingStart: st.settings?.billingStart ?? '',
  };
}
