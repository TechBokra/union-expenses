import type { ExpenseCategory, FeeChange, FeeFund, SpecialAssessment, Transaction, Unit, UnitOccupancy, UnitType } from '../types';
import { appUrl } from '../demo/mode';
import { round2 } from './reports';
import { changeWithLog, getBuildingOps, opsAreRemote, updateBuildingOps } from './unionOps';

type MonthPayState = 'paid' | 'partial' | 'unpaid' | 'unset';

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
  /** The unit's share of the land, from the voting weights. */
  landM2?: number;
}

interface ArrearsUnitInput extends Omit<Unit, 'id'> {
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
  monthlyFee: number; // residency monthly fee in the target month
  ownerFee: number; // owner building/capital monthly fee in the target month
  /** The fees of all months in the period together. */
  residencyFees: number;
  ownerFees: number;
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

const nextMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

/** A unit's fee in a month: the one kept from before the next change, or the current one when it hasn't changed since. */
export function feeInMonth(changes: FeeChange[], current: number, month: string): number {
  let hit: FeeChange | undefined;
  for (const c of changes) if (c.untilMonth >= month && (!hit || c.untilMonth < hit.untilMonth)) hit = c;
  return hit ? hit.fee : current;
}

/** The demo's code for a unit that has none saved. On Supabase only the server makes codes. */
export function unitCodeOf(buildingId: string, unitNumber: string): string {
  if (opsAreRemote) return '';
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
  feeHistory?: FeeChange[];
  targetMonth: string;
  startMonth?: string;
}): ArrearsSummary {
  const { units, transactions, categories = [], specialAssessments = [], feeHistory = [], targetMonth } = params;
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

  const changesOf = new Map<string, FeeChange[]>();
  for (const c of feeHistory) {
    const key = `${c.fund}:${c.unitNumber}`;
    changesOf.set(key, [...(changesOf.get(key) ?? []), c]);
  }
  /** The fee in the target month, and the fees of the whole period. */
  const feesOf = (unit: string, fund: FeeFund, current: number) => {
    const changes = changesOf.get(`${fund}:${unit}`);
    if (!changes) return { now: current, total: round2(current * monthsCount) };
    let total = 0;
    for (let m = startMonth, i = 0; i < monthsCount; i++, m = nextMonth(m)) total += feeInMonth(changes, current, m);
    return { now: feeInMonth(changes, current, targetMonth), total: round2(total) };
  };

  const rows: UnitArrearsRow[] = units.map((u) => {
    const { now: monthlyFee, total: residencyFees } = feesOf(u.unitNumber, 'residency', u.monthlyFee);
    const { now: ownerFee, total: ownerFees } = feesOf(u.unitNumber, 'owner', u.ownerFee ?? 0);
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

    const totalResExpected = round2(residencyFees + residencyOpeningArrears);
    const totalOwnExpected = round2(ownerFees + ownerOpeningArrears + specialAssessmentsDue);
    const totalExpected = round2(Math.max(0, totalResExpected) + Math.max(0, totalOwnExpected));

    const residencyArrears = Math.max(0, round2(totalResExpected - totalResPaid));
    const ownerArrears = Math.max(0, round2(totalOwnExpected - totalOwnPaid));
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
      residencyFees,
      ownerFees,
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
      accessCode: u.accessCode || unitCodeOf(u.buildingId, u.unitNumber),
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

export function getBillingStartMonth(buildingId: string): string {
  const ym = getBuildingOps(buildingId).billingStart;
  return isValidMonth(ym) ? ym : '';
}

export const setBillingStartMonth = (buildingId: string, ym: string) =>
  updateBuildingOps(buildingId, (cur) => ({ ...cur, billingStart: isValidMonth(ym) ? ym : '' }));

export const getUnitMetaMap = (buildingId: string): Record<string, UnitMeta> => getBuildingOps(buildingId).unitMeta;
export const getUnitPhones = (buildingId: string): Record<string, string> => getBuildingOps(buildingId).unitPhones;

/** Saves the details and main phone of every unit in one step, with one line in the log. */
export function saveUnitDetails(
  buildingId: string,
  meta: Record<string, UnitMeta>,
  phones: Record<string, string>,
  line: Parameters<typeof changeWithLog>[1],
) {
  changeWithLog(buildingId, line, (cur) => ({
    ...cur,
    // Access codes are never changed from here.
    unitMeta: Object.fromEntries(Object.entries(meta).map(([unit, m]) => [unit, { ...m, accessCode: cur.unitMeta[unit]?.accessCode ?? m.accessCode }])),
    unitPhones: Object.fromEntries(Object.entries(phones).flatMap(([unit, p]) => (p.trim() ? [[unit, p.trim()]] : []))),
  }));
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
  return appUrl(`/unit/${encodeURIComponent(buildingId)}/${encodeURIComponent(unitNumber)}/${encodeURIComponent(accessCode)}`);
}

/** The number of whoever deals with the unit. `main` is the unit's saved contact number. */
export function holderPhone(row: Pick<UnitArrearsRow, 'occupancy' | 'ownerPhone' | 'tenantPhone'>, main?: string): string {
  return (row.occupancy === 'rented' ? row.tenantPhone || main || row.ownerPhone : row.ownerPhone || main || row.tenantPhone) ?? '';
}

type Side = 'all' | FeeFund;

const reminderUrl = (row: UnitArrearsRow, building: { id: string; name: string } | undefined, month: string, phone: string, side: Side) =>
  buildWhatsAppReminderUrl({
    row,
    side,
    buildingName: building?.name ?? 'العمارة',
    month,
    phone,
    paymentLink: building ? unitPublicUrl(building.id, row.unitNumber, row.accessCode) : '',
  });

/** The whole statement as a message to whoever deals with the unit, with the link to it. */
export const unitReminderUrl = (row: UnitArrearsRow, building: { id: string; name: string } | undefined, month: string, main?: string) =>
  reminderUrl(row, building, month, holderPhone(row, main), 'all');

/** The reminders for a unit that owes money: one, or in a rented unit one for each side that owes. */
export function unitReminders(row: UnitArrearsRow, building: { id: string; name: string } | undefined, month: string, main?: string) {
  if (row.cumulativeArrears <= 0) return [];
  if (row.occupancy !== 'rented') return [{ who: '', url: unitReminderUrl(row, building, month, main) }];
  return [
    ...(row.residencyArrears > 0 ? [{ who: 'المستأجر', url: reminderUrl(row, building, month, row.tenantPhone || main || '', 'residency') }] : []),
    ...(row.ownerArrears > 0 ? [{ who: 'المالك', url: reminderUrl(row, building, month, row.ownerPhone ?? '', 'owner') }] : []),
  ];
}

function buildWhatsAppReminderUrl(opts: { row: UnitArrearsRow; side: Side; buildingName: string; month: string; phone?: string; paymentLink?: string }): string {
  const { row, side } = opts;
  const fmt = (n: number) => `${n.toLocaleString('ar-EG')} ج.م`;
  const residency = side === 'owner' ? 0 : row.residencyArrears;
  const owner = side === 'residency' ? 0 : row.ownerArrears;
  const paid = side === 'all' ? row.paidThisMonth : side === 'owner' ? row.ownerPaidThisMonth : row.residencyPaidThisMonth;
  const lines = [`تحية طيبة،`, `تذكير ودي بمستحقات اتحاد الشاغلين — ${opts.buildingName || 'العمارة'} (وحدة ${row.unitNumber}).`];
  if (residency > 0) lines.push(`• متأخرات الإقامة والتشغيل: ${fmt(residency)}`);
  if (owner > 0) lines.push(`• متأخرات صيانة وأصول العمارة${side === 'all' ? ' (تخص المالك)' : ''}: ${fmt(owner)}`);
  lines.push(
    paid > 0 ? `• المدفوع خلال شهر ${opts.month}: ${fmt(paid)}` : `• مستحقات شهر ${opts.month}: لم يُسجَّل سداد بعد`,
    side === 'all'
      ? `• إجمالي المستحق التراكمي (${row.overdueMonths} ${row.overdueMonths === 1 ? 'شهر' : 'شهور'}): ${fmt(row.cumulativeArrears)}`
      : `• إجمالي المستحق عليك: ${fmt(residency + owner)}`,
  );
  if (opts.paymentLink) {
    lines.push(`• كشف حساب الوحدة وبيانات السداد (إنستاباي / المحفظة): ${opts.paymentLink}`);
  }
  lines.push(`برجاء السداد وإرسال صورة الإيصال لتحديث السجل. شكراً لتعاونكم.`);
  const text = encodeURIComponent(lines.join('\n'));
  const phone = normalizeWhatsAppPhone(opts.phone);
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}
