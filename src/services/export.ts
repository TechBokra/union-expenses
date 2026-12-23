import Papa from 'papaparse';
import type { Announcement, AuditLogEntry, Building, ExpenseCategory, Transaction, Unit, User } from '../types';
import type { ExtendedUnit } from '../hooks';
import { PAYMENT_METHOD_LABEL, STATUS_LABEL, TYPE_LABEL, UNIT_OCCUPANCY_LABEL, UNIT_TYPE_LABEL, VAULT_LABEL } from '../types';
import { itemInfo, itemOf } from './expenseItems';
import { UNIT_COLUMNS } from './unitsImport';
import { exportUnitStorageSnapshot, importUnitStorageSnapshot } from './arrears';
import { exportAllOpsData, getBuildingOps, importAllOpsData, type BuildingOpsData } from './unionOps';

export function exportCsv(
  rows: Transaction[],
  catName: (id: string) => string,
  fileName = 'تقرير-المصروفات.csv',
  buildingId?: string,
) {
  const txMeta = buildingId ? getBuildingOps(buildingId).txMeta : {};
  const csv = Papa.unparse(
    rows.map((t) => {
      const m = txMeta[t.id];
      return {
        التاريخ: t.date,
        الوصف: t.description,
        النوع: TYPE_LABEL[t.type],
        الفئة: catName(t.categoryId),
        البند: t.type === 'expense' ? itemInfo(itemOf(t, m)).label : '',
        المورد: m?.supplier ?? '',
        الشقة: t.unitNumber ?? '',
        'المبلغ (ج.م)': t.amount,
        الحالة: STATUS_LABEL[t.status],
        'رقم الإيصال': m?.receiptNumber ?? '',
        'طريقة الدفع': m?.paymentMethod ? PAYMENT_METHOD_LABEL[m.paymentMethod] : '',
        'الخزينة / الوعاء': m?.vault ? VAULT_LABEL[m.vault] : '',
        'المرجع': m?.referenceCode ?? '',
      };
    }),
  );
  // BOM so Excel opens Arabic text correctly
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function exportAuditLogCsv(logs: AuditLogEntry[], fileName = 'سجل-الأحداث.csv') {
  const csv = Papa.unparse(
    logs.map((l) => ({
      التوقيت: new Date(l.createdAt).toLocaleString('ar-EG'),
      المنفذ: l.actorName,
      الصفة: l.actorRole,
      الحدث: l.action,
      الهدف: l.target,
      التفاصيل: l.details,
    })),
  );
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** PDF via the browser's print dialog ("Save as PDF"): renders Arabic + RTL correctly with no font embedding. */
export function exportPdf() {
  window.print();
}

interface JsonBackup {
  exportedAt?: string;
  buildings?: Building[];
  categories?: ExpenseCategory[];
  users?: User[];
  transactions?: Transaction[];
  announcements?: Announcement[];
  units?: Unit[];
  opsData?: Record<string, BuildingOpsData>;
  unitStorage?: ReturnType<typeof exportUnitStorageSnapshot>;
}

/** Full JSON backup (without file blobs) to restore locally or migrate. */
export async function exportJsonBackup() {
  const { db } = await import('../db');
  const data = {
    exportedAt: new Date().toISOString(),
    buildings: await db.buildings.toArray(),
    categories: await db.categories.toArray(),
    users: await db.users.toArray(),
    transactions: await db.transactions.toArray(),
    announcements: await db.announcements.toArray(),
    units: await db.units.toArray(),
    attachments: (await db.attachments.toArray()).map(({ blob: _b, ...rest }) => rest),
    opsData: exportAllOpsData(),
    unitStorage: exportUnitStorageSnapshot(),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'نسخة-احتياطية.json' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Restores a JSON backup into the local IndexedDB database and operational store. */
export async function importJsonBackup(file: File): Promise<{ transactions: number; units: number }> {
  const { db } = await import('../db');
  const raw = await file.text();
  const parsed = JSON.parse(raw) as JsonBackup;
  if (!parsed || !Array.isArray(parsed.buildings) || !Array.isArray(parsed.transactions)) {
    throw new Error('صيغة ملف النسخة الاحتياطية غير صالحة');
  }
  await db.transaction(
    'rw',
    [db.buildings, db.categories, db.users, db.transactions, db.announcements, db.units],
    async () => {
      if (parsed.buildings?.length) {
        await db.buildings.clear();
        await db.buildings.bulkAdd(parsed.buildings);
      }
      if (parsed.categories?.length) {
        await db.categories.clear();
        await db.categories.bulkAdd(parsed.categories);
      }
      if (parsed.users?.length) {
        await db.users.clear();
        await db.users.bulkAdd(parsed.users);
      }
      await db.transactions.clear();
      if (parsed.transactions?.length) await db.transactions.bulkAdd(parsed.transactions);
      await db.announcements.clear();
      if (parsed.announcements?.length) await db.announcements.bulkAdd(parsed.announcements);
      if (parsed.units) {
        await db.units.clear();
        if (parsed.units.length) await db.units.bulkAdd(parsed.units);
      }
    },
  );
  if (parsed.opsData) importAllOpsData(parsed.opsData);
  if (parsed.unitStorage) importUnitStorageSnapshot(parsed.unitStorage);
  return { transactions: parsed.transactions.length, units: parsed.units?.length ?? 0 };
}

export const money = (n: number) => `${n.toLocaleString('ar-EG')} ج.م`;

/** Units sheet the admin fills in Excel and imports back (current values pre-filled). */
export function exportUnitsTemplateCsv(units: ExtendedUnit[], fileName = 'جدول-الوحدات.csv') {
  const csv = Papa.unparse(
    units.map((u) => ({
      'الوحدة': u.unitNumber,
      'المساحة': u.areaM2 || '',
      'اشتراك الإقامة': u.monthlyFee || '',
      'مساهمة الملاك': u.ownerFee || '',
      'النوع': UNIT_TYPE_LABEL[u.unitType],
      'الإشغال': UNIT_OCCUPANCY_LABEL[u.occupancy],
      'اسم المالك': u.ownerName,
      'تليفون المالك': u.ownerPhone,
      'اسم المستأجر': u.tenantName,
      'تليفون المستأجر': u.tenantPhone,
    })),
    { columns: [...UNIT_COLUMNS] },
  );
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
