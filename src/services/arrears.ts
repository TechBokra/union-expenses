import type { ExpenseCategory, SpecialAssessment, Transaction, Unit, UnitOccupancy, UnitType } from '../types';
import { getBuildingOps, opsAreRemote, updateBuildingOps } from './unionOps';

export type MonthPayState = 'paid' | 'partial' | 'unpaid' | 'unset';

export interface UnitMeta {
  ownerFee: number;
  occupancy: UnitOccupancy;
  unitType?: UnitType;
  residencyOpeningArrears?: number; // + = prior debt, - = advance credit
  ownerOpeningArrears?: number; // + = prior debt, - = advance credit
  ownerName?: string;
  tenantName?: string;
  ownerPhone?: string;
  tenantPhone?: string;
  accessCode?: string;
}

export interface ArrearsUnitInput extends Omit<Unit, 'id'> {
  ownerFee?: number;
  occupancy?: UnitOccupancy;
  unitType?: UnitType;
  residencyOpeningArrears?: number;
  ownerOpeningArrears?: number;
  ownerName?: string;
  tenantName?: string;
  ownerPhone?: string;
  tenantPhone?: string;
  accessCode?: string;
}

export interface UnitArrearsRow {
  unitNumber: string;
  areaM2: number;
  occupancy: UnitOccupancy;
  unitType: UnitType;
  monthlyFee: number; // residency monthly fee
  ownerFee: number; // owner building/capital monthly fee
  residencyOpeningArrears: number;
  ownerOpeningArrears: number;
  specialAssessmentsDue: number;
  residencyPaidThisMonth: number;
  ownerPaidThisMonth: number;
  paidThisMonth: number;
  monthRemaining: number;
  totalExpected: number;
  totalPaid: number;
  residencyArrears: number;
  ownerArrears: number;
  cumulativeArrears: number;
  overdueMonths: number;
  monthState: MonthPayState;
  ownerName?: string;
  tenantName?: string;
  ownerPhone?: string;
  tenantPhone?: string;
  accessCode: string;
}

export interface ArrearsSummary {
  startMonth: string;
  targetMonth: string;
  monthsCount: number;
  expectedThisMonth: number;
  collectedThisMonth: number;
  totalExpectedAllMonths: number;
  totalCollectedAllMonths: number;
  totalResidencyArrears: number;
  totalOwnerArrears: number;
  totalCumulativeArrears: number;
  delinquentUnitsCount: number;
  paidThisMonthCount: number;
  collectionRateThisMonth: number;
  rows: UnitArrearsRow[];
}

export function isValidMonth(ym?: string): ym is string {
  return Boolean(ym && /^\d{4}-\d{2}$/.test(ym));
}

export function monthDiffInclusive(startYm: string, endYm: string): number {
  if (!isValidMonth(startYm) || !isValidMonth(endYm) || endYm < startYm) return 0;
  const [sy, sm] = startYm.split('-').map(Number);
  const [ey, em] = endYm.split('-').map(Number);
  return (ey - sy) * 12 + (em - sm) + 1;
}

export function inferBillingStartMonth(
  transactions: Transaction[],
  targetMonth: string,
  explicitStartMonth?: string,
): string {
  if (isValidMonth(explicitStartMonth)) {
    return explicitStartMonth <= targetMonth ? explicitStartMonth : targetMonth;
  }
  let earliest = targetMonth;
  for (const t of transactions) {
    const m = t.date.slice(0, 7);
    if (isValidMonth(m) && m < earliest) earliest = m;
  }
  return earliest;
}

function deterministicUnitCode(buildingId: string, unitNumber: string): string {
  let hash = 0;
  const src = `${buildingId}:${unitNumber}:techbokra`;
  for (let i = 0; i < src.length; i++) {
    hash = (hash * 31 + src.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
}

export function computeUnitArrears(params: {
  units: ArrearsUnitInput[];
  transactions: Transaction[];
  categories?: ExpenseCategory[];
  specialAssessments?: SpecialAssessment[];
  targetMonth: string;
  startMonth?: string;
}): ArrearsSummary {
  const { units, transactions, categories = [], specialAssessments = [], targetMonth } = params;
  const startMonth = inferBillingStartMonth(transactions, targetMonth, params.startMonth);
  const monthsCount = Math.max(1, monthDiffInclusive(startMonth, targetMonth));

  const buildingCatIds = new Set(categories.filter((c) => c.key === 'building_obligations').map((c) => c.id));

  const resMonthMap = new Map<string, number>();
  const ownMonthMap = new Map<string, number>();
  const resCumMap = new Map<string, number>();
  const ownCumMap = new Map<string, number>();

  for (const t of transactions) {
    if (t.type !== 'income' || t.status !== 'Paid' || !t.unitNumber) continue;
    const m = t.date.slice(0, 7);
    const isOwnerFund = buildingCatIds.has(t.categoryId);
    if (m === targetMonth) {
      const target = isOwnerFund ? ownMonthMap : resMonthMap;
      target.set(t.unitNumber, (target.get(t.unitNumber) ?? 0) + t.amount);
    }
    if (m >= startMonth && m <= targetMonth) {
      const target = isOwnerFund ? ownCumMap : resCumMap;
      target.set(t.unitNumber, (target.get(t.unitNumber) ?? 0) + t.amount);
    }
  }

  const specialMap = new Map<string, number>();
  for (const sa of specialAssessments) {
    for (const [unitNum, amt] of Object.entries(sa.perUnit ?? {})) {
      if (amt > 0) specialMap.set(unitNum, (specialMap.get(unitNum) ?? 0) + amt);
    }
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const rows: UnitArrearsRow[] = units.map((u) => {
    const monthlyFee = u.monthlyFee;
    const ownerFee = u.ownerFee ?? 0;
    const occupancy = u.occupancy ?? 'owner_occupied';
    const unitType = u.unitType ?? 'apartment';
    const residencyOpeningArrears = u.residencyOpeningArrears ?? 0;
    const ownerOpeningArrears = u.ownerOpeningArrears ?? 0;
    const specialAssessmentsDue = round2(specialMap.get(u.unitNumber) ?? 0);
    const combinedMonthly = monthlyFee + ownerFee;

    const residencyPaidThisMonth = round2(resMonthMap.get(u.unitNumber) ?? 0);
    const ownerPaidThisMonth = round2(ownMonthMap.get(u.unitNumber) ?? 0);
    const paidThisMonth = round2(residencyPaidThisMonth + ownerPaidThisMonth);

    const totalResPaid = round2(resCumMap.get(u.unitNumber) ?? 0);
    const totalOwnPaid = round2(ownCumMap.get(u.unitNumber) ?? 0);
    const totalPaid = round2(totalResPaid + totalOwnPaid);

    const totalResExpected = round2(monthlyFee * monthsCount + residencyOpeningArrears);
    const totalOwnExpected = round2(ownerFee * monthsCount + ownerOpeningArrears + specialAssessmentsDue);
    const totalExpected = round2(Math.max(0, totalResExpected) + Math.max(0, totalOwnExpected));

    const residencyArrears =
      monthlyFee > 0 || residencyOpeningArrears !== 0 ? Math.max(0, round2(totalResExpected - totalResPaid)) : 0;
    const ownerArrears =
      ownerFee > 0 || ownerOpeningArrears !== 0 || specialAssessmentsDue > 0
        ? Math.max(0, round2(totalOwnExpected - totalOwnPaid))
        : 0;
    const cumulativeArrears = round2(residencyArrears + ownerArrears);

    const monthRemaining = combinedMonthly > 0 ? Math.max(0, round2(combinedMonthly - paidThisMonth)) : 0;
    const overdueMonths =
      combinedMonthly > 0 && cumulativeArrears > 0
        ? Math.max(1, Math.ceil(cumulativeArrears / combinedMonthly))
        : cumulativeArrears > 0
          ? 1
          : 0;

    let monthState: MonthPayState = 'unset';
    if (combinedMonthly > 0 || cumulativeArrears > 0) {
      if (cumulativeArrears === 0 || (combinedMonthly > 0 && paidThisMonth >= combinedMonthly && cumulativeArrears === 0)) {
        monthState = 'paid';
      } else if (paidThisMonth > 0) {
        monthState = 'partial';
      } else {
        monthState = 'unpaid';
      }
    } else if (paidThisMonth > 0) {
      monthState = 'paid';
    }

    return {
      unitNumber: u.unitNumber,
      areaM2: u.areaM2,
      occupancy,
      unitType,
      monthlyFee,
      ownerFee,
      residencyOpeningArrears,
      ownerOpeningArrears,
      specialAssessmentsDue,
      residencyPaidThisMonth,
      ownerPaidThisMonth,
      paidThisMonth,
      monthRemaining,
      totalExpected,
      totalPaid,
      residencyArrears,
      ownerArrears,
      cumulativeArrears,
      overdueMonths,
      monthState,
      ownerName: u.ownerName,
      tenantName: u.tenantName,
      ownerPhone: u.ownerPhone,
      tenantPhone: u.tenantPhone,
      accessCode: u.accessCode || (opsAreRemote ? '' : deterministicUnitCode(u.buildingId, u.unitNumber)),
    };
  });

  const expectedThisMonth = rows.reduce((s, r) => s + r.monthlyFee + r.ownerFee, 0);
  const collectedThisMonth = rows.reduce((s, r) => s + r.paidThisMonth, 0);
  const totalExpectedAllMonths = rows.reduce((s, r) => s + r.totalExpected, 0);
  const totalCollectedAllMonths = rows.reduce((s, r) => s + r.totalPaid, 0);
  const totalResidencyArrears = rows.reduce((s, r) => s + r.residencyArrears, 0);
  const totalOwnerArrears = rows.reduce((s, r) => s + r.ownerArrears, 0);
  const totalCumulativeArrears = rows.reduce((s, r) => s + r.cumulativeArrears, 0);
  const delinquentUnitsCount = rows.filter((r) => r.cumulativeArrears > 0).length;
  const paidThisMonthCount = rows.filter((r) => r.monthState === 'paid').length;
  const collectionRateThisMonth =
    expectedThisMonth > 0 ? Math.min(100, Math.round((collectedThisMonth / expectedThisMonth) * 100)) : 0;

  return {
    startMonth,
    targetMonth,
    monthsCount,
    expectedThisMonth,
    collectedThisMonth,
    totalExpectedAllMonths,
    totalCollectedAllMonths,
    totalResidencyArrears,
    totalOwnerArrears,
    totalCumulativeArrears,
    delinquentUnitsCount,
    paidThisMonthCount,
    collectionRateThisMonth,
    rows,
  };
}

const STORAGE_START_KEY = 'union-billing-start';
const STORAGE_PHONES_KEY = 'union-unit-phones';
const STORAGE_META_KEY = 'union-unit-meta';

export function getBillingStartMonth(buildingId: string): string {
  if (opsAreRemote) {
    const ym = getBuildingOps(buildingId).billingStart;
    return isValidMonth(ym) ? ym : '';
  }
  try {
    const map = JSON.parse(localStorage.getItem(STORAGE_START_KEY) || '{}') as Record<string, string>;
    return isValidMonth(map[buildingId]) ? map[buildingId] : '';
  } catch {
    return '';
  }
}

export function setBillingStartMonth(buildingId: string, ym: string) {
  if (opsAreRemote) {
    updateBuildingOps(buildingId, (cur) => ({ ...cur, billingStart: isValidMonth(ym) ? ym : '' }));
    return;
  }
  try {
    const map = JSON.parse(localStorage.getItem(STORAGE_START_KEY) || '{}') as Record<string, string>;
    if (isValidMonth(ym)) map[buildingId] = ym;
    else delete map[buildingId];
    localStorage.setItem(STORAGE_START_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage errors */
  }
}

export function getUnitMetaMap(buildingId: string): Record<string, UnitMeta> {
  if (opsAreRemote) return getBuildingOps(buildingId).unitMeta;
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_META_KEY) || '{}') as Record<string, Record<string, UnitMeta>>;
    return all[buildingId] ?? {};
  } catch {
    return {};
  }
}

export function saveUnitMetaMap(buildingId: string, meta: Record<string, UnitMeta>) {
  if (opsAreRemote) {
    // Access codes are created by the server; keep the ones we already have.
    updateBuildingOps(buildingId, (cur) => ({
      ...cur,
      unitMeta: Object.fromEntries(
        Object.entries(meta).map(([unit, m]) => [unit, { ...m, accessCode: cur.unitMeta[unit]?.accessCode }]),
      ),
    }));
    return;
  }
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_META_KEY) || '{}') as Record<string, Record<string, UnitMeta>>;
    all[buildingId] = meta;
    localStorage.setItem(STORAGE_META_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage errors */
  }
}

export function getUnitPhones(buildingId: string): Record<string, string> {
  if (opsAreRemote) return getBuildingOps(buildingId).unitPhones;
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_PHONES_KEY) || '{}') as Record<string, Record<string, string>>;
    return all[buildingId] ?? {};
  } catch {
    return {};
  }
}

export function setUnitPhone(buildingId: string, unitNumber: string, phone: string) {
  if (opsAreRemote) {
    updateBuildingOps(buildingId, (cur) => {
      const unitPhones = { ...cur.unitPhones };
      if (phone.trim()) unitPhones[unitNumber] = phone.trim();
      else delete unitPhones[unitNumber];
      return { ...cur, unitPhones };
    });
    return;
  }
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_PHONES_KEY) || '{}') as Record<string, Record<string, string>>;
    const current = { ...(all[buildingId] ?? {}) };
    const clean = phone.trim();
    if (clean) current[unitNumber] = clean;
    else delete current[unitNumber];
    all[buildingId] = current;
    localStorage.setItem(STORAGE_PHONES_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage errors */
  }
}

export function exportUnitStorageSnapshot() {
  try {
    return {
      billingStart: JSON.parse(localStorage.getItem(STORAGE_START_KEY) || '{}') as Record<string, string>,
      unitPhones: JSON.parse(localStorage.getItem(STORAGE_PHONES_KEY) || '{}') as Record<string, Record<string, string>>,
      unitMeta: JSON.parse(localStorage.getItem(STORAGE_META_KEY) || '{}') as Record<string, Record<string, UnitMeta>>,
    };
  } catch {
    return { billingStart: {}, unitPhones: {}, unitMeta: {} };
  }
}

export function importUnitStorageSnapshot(snap?: {
  billingStart?: Record<string, string>;
  unitPhones?: Record<string, Record<string, string>>;
  unitMeta?: Record<string, Record<string, UnitMeta>>;
}) {
  if (!snap) return;
  try {
    if (snap.billingStart) localStorage.setItem(STORAGE_START_KEY, JSON.stringify(snap.billingStart));
    if (snap.unitPhones) localStorage.setItem(STORAGE_PHONES_KEY, JSON.stringify(snap.unitPhones));
    if (snap.unitMeta) localStorage.setItem(STORAGE_META_KEY, JSON.stringify(snap.unitMeta));
  } catch {
    /* ignore */
  }
}

function normalizeWhatsAppPhone(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

export function unitPublicUrl(buildingId: string, unitNumber: string, accessCode: string): string {
  return `${location.origin}/unit/${encodeURIComponent(buildingId)}/${encodeURIComponent(unitNumber)}/${encodeURIComponent(accessCode)}`;
}

export function buildWhatsAppReminderUrl(opts: {
  buildingName: string;
  unitNumber: string;
  month: string;
  monthlyFee: number;
  ownerFee?: number;
  paidThisMonth: number;
  residencyArrears: number;
  ownerArrears: number;
  cumulativeArrears: number;
  overdueMonths: number;
  phone?: string;
  paymentLink?: string;
}): string {
  const fmt = (n: number) => `${n.toLocaleString('ar-EG')} ج.م`;
  const lines = [
    `تحية طيبة،`,
    `تذكير ودي بمستحقات اتحاد الشاغلين — ${opts.buildingName || 'العمارة'} (وحدة ${opts.unitNumber}).`,
  ];
  if (opts.residencyArrears > 0) {
    lines.push(`• متأخرات الإقامة والتشغيل (تخص الشاغل): ${fmt(opts.residencyArrears)}`);
  }
  if (opts.ownerArrears > 0) {
    lines.push(`• متأخرات صيانة وأصول العمارة (تخص المالك): ${fmt(opts.ownerArrears)}`);
  }
  lines.push(
    opts.paidThisMonth > 0
      ? `• المدفوع خلال شهر ${opts.month}: ${fmt(opts.paidThisMonth)}`
      : `• مستحقات شهر ${opts.month}: لم يُسجَّل سداد بعد`,
    `• إجمالي المستحق التراكمي (${opts.overdueMonths} ${opts.overdueMonths === 1 ? 'شهر' : 'شهور'}): ${fmt(opts.cumulativeArrears)}`,
  );
  if (opts.paymentLink) {
    lines.push(`• كشف حساب الوحدة وبيانات السداد (إنستاباي / المحفظة): ${opts.paymentLink}`);
  }
  lines.push(`برجاء السداد وإرسال صورة الإيصال لتحديث السجل. شكراً لتعاونكم.`);
  const text = encodeURIComponent(lines.join('\n'));
  const phone = normalizeWhatsAppPhone(opts.phone);
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}
