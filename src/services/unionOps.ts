import { useEffect, useState } from 'react';
import { invalidate } from '../data';
import type {
  AnnouncementComment,
  AuditLogEntry,
  BoardMemberRecord,
  BoardTitle,
  BuildingFinanceConfig,
  MaintenanceTicket,
  MeetingDecision,
  PaymentMethod,
  PaymentRequest,
  ServiceContact,
  SpecialAssessment,
  TxMeta,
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
  window.dispatchEvent(new Event('union-ops-changed'));
  invalidate();
}

export function getBuildingOps(buildingId: string): BuildingOpsData {
  if (!buildingId) return emptyBuildingOps();
  const all = readAllOps();
  const cur = all[buildingId];
  if (!cur) return emptyBuildingOps();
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

function updateBuildingOps(buildingId: string, updater: (cur: BuildingOpsData) => BuildingOpsData) {
  if (!buildingId) return;
  const all = readAllOps();
  const cur = getBuildingOps(buildingId);
  all[buildingId] = updater(cur);
  writeAllOps(all);
}

export function exportAllOpsData(): Record<string, BuildingOpsData> {
  return readAllOps();
}

export function importAllOpsData(data: Record<string, BuildingOpsData>) {
  if (!data || typeof data !== 'object') return;
  writeAllOps(data);
}

export function useBuildingOps(buildingId: string): BuildingOpsData {
  const [data, setData] = useState<BuildingOpsData>(() => getBuildingOps(buildingId));
  useEffect(() => {
    const sync = () => setData(getBuildingOps(buildingId));
    sync();
    window.addEventListener('union-ops-changed', sync);
    return () => window.removeEventListener('union-ops-changed', sync);
  }, [buildingId]);
  return data;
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
export function nextReceiptNumber(buildingId: string): string {
  const year = new Date().getFullYear();
  let nextNum = 1;
  updateBuildingOps(buildingId, (cur) => {
    nextNum = (cur.receiptSeq || 0) + 1;
    return { ...cur, receiptSeq: nextNum };
  });
  return `REC-${year}-${String(nextNum).padStart(4, '0')}`;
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
  });
}

export function rejectPaymentRequest(
  buildingId: string,
  reqId: string,
  reason: string,
  actor: { name: string; role: string },
) {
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
  });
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

export function fileToDataUrl(file: File, maxBytes = 1_500_000): Promise<string> {
  if (file.size > maxBytes) {
    return Promise.reject(new Error('حجم الصورة كبير (الحد الأقصى 1.5 ميجابايت للرفع السريع)'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذّر قراءة الملف'));
    reader.readAsDataURL(file);
  });
}
