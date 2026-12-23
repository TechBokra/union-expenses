import { useRef, useState } from 'react';
import { buildWhatsAppReminderUrl, unitPublicUrl, type UnitArrearsRow } from '../services/arrears';
import { fmtDay } from '../lib/dates';
import { money } from '../services/export';
import { elementToPdf } from '../services/pdf';
import {
  PAYMENT_METHOD_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type Building,
  type ExpenseCategory,
  type SpecialAssessment,
  type Transaction,
  type TxMeta,
} from '../types';

interface Props {
  row: UnitArrearsRow;
  building?: Building;
  transactions: Transaction[];
  categories: ExpenseCategory[];
  txMeta: Record<string, TxMeta>;
  specialAssessments: SpecialAssessment[];
  startMonth: string;
  targetMonth: string;
  monthsCount: number;
  onOpenReceipt?: (tx: Transaction) => void;
  onClose: () => void;
}

export function UnitStatementModal({
  row,
  building,
  transactions,
  categories,
  txMeta,
  specialAssessments,
  startMonth,
  targetMonth,
  monthsCount,
  onOpenReceipt,
  onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? '—';
  const unitTx = transactions
    .filter((t) => t.type === 'income' && t.unitNumber === row.unitNumber)
    .sort((a, b) => b.date.localeCompare(a.date));

  const unitSpecials = specialAssessments.filter((sa) => (sa.perUnit[row.unitNumber] ?? 0) > 0);
  const paymentLink = building ? unitPublicUrl(building.id, row.unitNumber, row.accessCode) : '';

  const waUrl = buildWhatsAppReminderUrl({
    buildingName: building?.name ?? 'العمارة',
    unitNumber: row.unitNumber,
    month: targetMonth,
    monthlyFee: row.monthlyFee,
    ownerFee: row.ownerFee,
    paidThisMonth: row.paidThisMonth,
    residencyArrears: row.residencyArrears,
    ownerArrears: row.ownerArrears,
    cumulativeArrears: row.cumulativeArrears,
    overdueMonths: row.overdueMonths,
    phone: row.tenantPhone || row.ownerPhone,
    paymentLink,
  });

  async function downloadPdf() {
    if (!ref.current) return;
    setBusy(true);
    try {
      await elementToPdf(ref.current, `كشف-حساب-وحدة-${row.unitNumber}.pdf`, false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="panel modal-wide" onClick={(e) => e.stopPropagation()}>
        <div ref={ref} className="statement-sheet">
          <div className="section-head" style={{ marginTop: 0 }}>
            <div>
              <span className="small muted">كشف حساب تفصيلي للوحدة</span>
              <h2 style={{ margin: '0.1rem 0' }}>
                {building?.name ?? 'العمارة'} — {UNIT_TYPE_LABEL[row.unitType]} رقم {row.unitNumber}
              </h2>
              <p className="small muted" style={{ margin: 0 }}>
                {UNIT_OCCUPANCY_LABEL[row.occupancy]} · المساحة: {row.areaM2 || '—'} م² · الفترة: {startMonth} إلى {targetMonth} (
                {monthsCount} {monthsCount === 1 ? 'شهر' : 'شهور'})
              </p>
            </div>
            <div className="actions no-print">
              {paymentLink && (
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(paymentLink);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                >
                  {copied ? 'تم نسخ رابط الوحدة ✓' : 'نسخ رابط السداد العام'}
                </button>
              )}
            </div>
          </div>

          <div className="two-col even" style={{ marginTop: '1rem', marginBottom: '1rem' }}>
            <div className="panel" style={{ background: 'var(--bg)' }}>
              <h4 style={{ marginTop: 0 }}>حساب الإقامة والتشغيل (الشاغل)</h4>
              <p className="small num">
                الاشتراك الشهري: <strong>{money(row.monthlyFee)}</strong> × {monthsCount} شهر
              </p>
              <p className="small num">
                الرصيد الافتتاحي السابق: <strong>{money(row.residencyOpeningArrears)}</strong>
              </p>
              <p className="small num" style={{ marginTop: '0.4rem' }}>
                المتبقي المستحق:{' '}
                <strong className={row.residencyArrears > 0 ? 'bad-text' : 'ok'}>
                  {money(row.residencyArrears)}
                </strong>
              </p>
            </div>
            <div className="panel" style={{ background: 'var(--bg)' }}>
              <h4 style={{ marginTop: 0 }}>حساب العمارة والأصول (المالك)</h4>
              <p className="small num">
                المساهمة الشهرية: <strong>{money(row.ownerFee)}</strong> × {monthsCount} شهر
              </p>
              <p className="small num">
                رصيد افتتاحي: <strong>{money(row.ownerOpeningArrears)}</strong> · مطالبات طارئة:{' '}
                <strong>{money(row.specialAssessmentsDue)}</strong>
              </p>
              <p className="small num" style={{ marginTop: '0.4rem' }}>
                المتبقي المستحق:{' '}
                <strong className={row.ownerArrears > 0 ? 'warn-text' : 'ok'}>{money(row.ownerArrears)}</strong>
              </p>
            </div>
          </div>

          <div className="receipt-total" style={{ marginBottom: '1rem' }}>
            <span>إجمالي المديونية المستحقة على الوحدة</span>
            <strong className={`num ${row.cumulativeArrears > 0 ? 'bad-text' : 'ok'}`}>
              {money(row.cumulativeArrears)}
            </strong>
          </div>

          {unitSpecials.length > 0 && (
            <>
              <h4>المطالبات الاستثنائية المعتمدة على المالك</h4>
              <div className="table-wrap" style={{ marginBottom: '1rem' }}>
                <table>
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>البيان</th>
                      <th className="num">النصيب المستحق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unitSpecials.map((sa) => (
                      <tr key={sa.id}>
                        <td className="num">{sa.date}</td>
                        <td>{sa.title}</td>
                        <td className="num">{money(sa.perUnit[row.unitNumber] ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h4>سجل المدفوعات المسجّلة ({unitTx.length})</h4>
          {unitTx.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>رقم الإيصال</th>
                    <th>البيان</th>
                    <th>الصندوق</th>
                    <th>الطريقة</th>
                    <th className="num">المبلغ</th>
                    {onOpenReceipt && <th className="no-print">الإيصال</th>}
                  </tr>
                </thead>
                <tbody>
                  {unitTx.map((t) => {
                    const m = txMeta[t.id];
                    return (
                      <tr key={t.id}>
                        <td className="num">{fmtDay(t.date)}</td>
                        <td dir="ltr" className="mono small">
                          {m?.receiptNumber ?? '—'}
                        </td>
                        <td>{t.description}</td>
                        <td>{catName(t.categoryId)}</td>
                        <td className="small">
                          {m?.paymentMethod ? PAYMENT_METHOD_LABEL[m.paymentMethod] : 'كاش'}
                        </td>
                        <td className="num">{money(t.amount)}</td>
                        {onOpenReceipt && (
                          <td className="no-print">
                            <button type="button" className="link" onClick={() => onOpenReceipt(t)}>
                              إيصال QR
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">لم تُسجَّل دفعات لهذه الوحدة بعد.</p>
          )}
        </div>

        <div className="actions no-print" style={{ marginTop: '1.1rem' }}>
          <button type="button" className="primary" onClick={downloadPdf} disabled={busy}>
            {busy ? 'جارٍ التجهيز...' : 'تصدير PDF'}
          </button>
          <a className="wa-btn" href={waUrl} target="_blank" rel="noreferrer">
            مشاركة الكشف على واتساب
          </a>
          <button type="button" onClick={() => window.print()}>
            طباعة
          </button>
          <button type="button" onClick={onClose} style={{ marginInlineStart: 'auto' }}>
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
