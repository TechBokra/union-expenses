import type { ExtendedUnit } from '../hooks';
import type { UnitOccupancy, UnitType } from '../types';
import { normDigits, pick } from './sheet';

export type UnitPatch = Partial<
  Pick<
    ExtendedUnit,
    'areaM2' | 'monthlyFee' | 'ownerFee' | 'unitType' | 'occupancy' | 'ownerName' | 'ownerPhone' | 'tenantName' | 'tenantPhone'
  >
>;

/** Column headers of the units template, in order. Import also accepts the English names. */
export const UNIT_COLUMNS = [
  'الوحدة',
  'المساحة',
  'اشتراك الإقامة',
  'مساهمة الملاك',
  'النوع',
  'الإشغال',
  'اسم المالك',
  'تليفون المالك',
  'اسم المستأجر',
  'تليفون المستأجر',
] as const;

const num = (s: string) => {
  const n = Number(normDigits(s));
  return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Excel stores phone numbers as numbers and drops the leading 0 of Egyptian mobiles (1012345678). */
function phone(s: string): string | undefined {
  const d = normDigits(s).replace(/[\s-]/g, '');
  if (!d) return undefined;
  return /^1[0125]\d{8}$/.test(d) ? `0${d}` : d;
}

function unitType(s: string): UnitType | undefined {
  if (/محل|تجار|shop/i.test(s)) return 'shop';
  if (/إدار|ادار|مكتب|office/i.test(s)) return 'office';
  if (/شق|سكن|apartment/i.test(s)) return 'apartment';
  return undefined;
}

function occupancy(s: string): UnitOccupancy | undefined {
  if (/مؤجر|موجر|مستأجر|ايجار|إيجار|rent/i.test(s)) return 'rented';
  if (/مغلق|مقفول|فاضي|فارغ|خالي|vacant/i.test(s)) return 'vacant';
  if (/مالك|مقيم|owner/i.test(s)) return 'owner_occupied';
  return undefined;
}

/**
 * Turns spreadsheet rows into per-unit changes. Units are matched by number; empty cells change nothing,
 * so an admin can fill only the columns they have.
 */
export function parseUnitRows(rows: Record<string, string>[], unitNumbers: string[]) {
  const known = new Set(unitNumbers);
  const patches: Record<string, UnitPatch> = {};
  const unknown: string[] = [];
  for (const r of rows) {
    const unit = normDigits(pick(r, 'الوحدة', 'رقم الوحدة', 'الشقة', 'unit')).replace(/^0+(?=\d)/, '');
    if (!unit) continue;
    if (!known.has(unit)) {
      unknown.push(unit);
      continue;
    }
    const p: UnitPatch = {
      areaM2: num(pick(r, 'المساحة', 'area')),
      monthlyFee: num(pick(r, 'اشتراك الإقامة', 'رسوم الإقامة', 'الإقامة', 'monthly')),
      ownerFee: num(pick(r, 'مساهمة الملاك', 'رسوم الملاك', 'owner fee')),
      unitType: unitType(pick(r, 'النوع', 'التصنيف', 'type')),
      occupancy: occupancy(pick(r, 'الإشغال', 'الحالة', 'occupancy')),
      ownerName: pick(r, 'اسم المالك', 'owner name') || undefined,
      ownerPhone: phone(pick(r, 'تليفون المالك', 'موبايل المالك', 'owner phone')),
      tenantName: pick(r, 'اسم المستأجر', 'tenant name') || undefined,
      tenantPhone: phone(pick(r, 'تليفون المستأجر', 'موبايل المستأجر', 'tenant phone')),
    };
    patches[unit] = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as UnitPatch;
  }
  return { patches, unknown };
}
