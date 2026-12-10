import Papa from 'papaparse';
import { db } from '../db';
import type { Announcement, Building, ExpenseCategory, Transaction, Unit, User } from '../types';
import { STATUS_LABEL, TYPE_LABEL } from '../types';

export function exportCsv(rows: Transaction[], catName: (id: string) => string, fileName = 'تقرير-المصروفات.csv') {
  const csv = Papa.unparse(
    rows.map((t) => ({
      التاريخ: t.date,
      الوصف: t.description,
      النوع: TYPE_LABEL[t.type],
      الفئة: catName(t.categoryId),
      الشقة: t.unitNumber ?? '',
      'المبلغ (ج.م)': t.amount,
      الحالة: STATUS_LABEL[t.status],
    })),
  );
  // BOM so Excel opens Arabic text correctly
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
}

/** Full JSON backup (without file blobs) to restore locally or migrate. */
export async function exportJsonBackup() {
  const data = {
    exportedAt: new Date().toISOString(),
    buildings: await db.buildings.toArray(),
    categories: await db.categories.toArray(),
    users: await db.users.toArray(),
    transactions: await db.transactions.toArray(),
    announcements: await db.announcements.toArray(),
    units: await db.units.toArray(),
    attachments: (await db.attachments.toArray()).map(({ blob: _b, ...rest }) => rest),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'نسخة-احتياطية.json' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Restores a JSON backup into the local IndexedDB database. */
export async function importJsonBackup(file: File): Promise<{ transactions: number; units: number }> {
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
  return { transactions: parsed.transactions.length, units: parsed.units?.length ?? 0 };
}

export const money = (n: number) => `${n.toLocaleString('ar-EG')} ج.م`;
