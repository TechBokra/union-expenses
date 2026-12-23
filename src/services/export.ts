import Papa from 'papaparse';
import type { AuditLogEntry, Transaction } from '../types';
import type { ExtendedUnit } from '../hooks';
import { PAYMENT_METHOD_LABEL, STATUS_LABEL, TYPE_LABEL, UNIT_OCCUPANCY_LABEL, UNIT_TYPE_LABEL, VAULT_LABEL } from '../types';
import { itemInfo, itemOf } from './expenseItems';
import { UNIT_COLUMNS } from './unitsImport';
import { getBuildingOps } from './unionOps';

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
