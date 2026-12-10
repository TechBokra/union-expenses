import Papa from 'papaparse';
import { db } from '../db';
import type { Transaction } from '../types';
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
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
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

/** Full JSON backup (without file blobs) to migrate into Supabase in phase 2. */
export async function exportJsonBackup() {
  const data = {
    exportedAt: new Date().toISOString(),
    buildings: await db.buildings.toArray(),
    categories: await db.categories.toArray(),
    users: await db.users.toArray(),
    transactions: await db.transactions.toArray(),
    announcements: await db.announcements.toArray(),
    attachments: (await db.attachments.toArray()).map(({ blob: _b, ...rest }) => rest),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'نسخة-احتياطية.json' });
  a.click();
  URL.revokeObjectURL(a.href);
}

export const money = (n: number) => `${n.toLocaleString('ar-EG')} ج.م`;
