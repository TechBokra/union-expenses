import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { appUrl } from '../demo/mode';
import { money } from '../services/export';
import { elementToPdf } from '../services/pdf';
import { unitPublicUrl } from '../services/arrears';
import {
  PAYMENT_METHOD_LABEL,
  VAULT_LABEL,
  type Building,
  type Transaction,
  type TxMeta,
} from '../types';

interface Props {
  tx: Transaction;
  meta?: TxMeta;
  building?: Building;
  categoryName: string;
  unitAccessCode?: string;
  onClose: () => void;
}

export function ReceiptModal({ tx, meta, building, categoryName, unitAccessCode, onClose }: Props) {
  const [qrUrl, setQrUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const receiptRef = useRef<HTMLDivElement>(null);

  const receiptNo = meta?.receiptNumber || `REC-${tx.date.slice(0, 4)}-${tx.id.slice(0, 6).toUpperCase()}`;
  const methodLabel = meta?.paymentMethod ? PAYMENT_METHOD_LABEL[meta.paymentMethod] : 'كاش / نقدي';
  const vaultLabel = meta?.vault ? VAULT_LABEL[meta.vault] : 'الخزينة النقدية';
  const verifyLink =
    tx.unitNumber && unitAccessCode
      ? unitPublicUrl(tx.buildingId, tx.unitNumber, unitAccessCode)
      : appUrl('/reports');

  useEffect(() => {
    const payload = [
      `إيصال سداد رقم: ${receiptNo}`,
      `العمارة: ${building?.name ?? 'اتحاد الشاغلين'}`,
      tx.unitNumber ? `الوحدة: ${tx.unitNumber}` : '',
      `المبلغ: ${tx.amount} ج.م`,
      `التاريخ: ${tx.date}`,
      `الطريقة: ${methodLabel}`,
      `التحقق: ${verifyLink}`,
    ]
      .filter(Boolean)
      .join('\n');

    QRCode.toDataURL(payload, { width: 160, margin: 1, color: { dark: '#12292b', light: '#ffffff' } })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [receiptNo, building?.name, tx.unitNumber, tx.amount, tx.date, methodLabel, verifyLink]);

  async function downloadPdf() {
    if (!receiptRef.current) return;
    setBusy(true);
    try {
      await elementToPdf(receiptRef.current, `ايصال-${receiptNo}.pdf`, false);
    } finally {
      setBusy(false);
    }
  }

  const waText = [
    `إيصال سداد إلكتروني (${receiptNo})`,
    `عمارة: ${building?.name ?? 'اتحاد الشاغلين'}`,
    tx.unitNumber ? `الوحدة: ${tx.unitNumber}` : undefined,
    `البيان: ${tx.description}`,
    `الصندوق: ${categoryName}`,
    `المبلغ: ${money(tx.amount)}`,
    `طريقة الدفع: ${methodLabel}`,
    meta?.referenceCode ? `رقم المرجع: ${meta.referenceCode}` : undefined,
    `التاريخ: ${tx.date}`,
    tx.unitNumber && unitAccessCode ? `كشف حساب الوحدة والتحقق: ${verifyLink}` : undefined,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div className="modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div ref={receiptRef} className="receipt-sheet">
          <div className="receipt-head">
            <div>
              <span className="small muted">إيصال تحصيل رسمي — اتحاد الشاغلين</span>
              <h2 style={{ margin: '0.15rem 0' }}>{building?.name ?? 'اتحاد الشاغلين'}</h2>
              <p className="small muted" style={{ margin: 0 }}>
                {building?.address || 'وثيقة سداد إلكترونية'}
              </p>
            </div>
            <div className="receipt-badge">
              <span className="small muted">رقم الإيصال</span>
              <strong dir="ltr" className="mono">
                {receiptNo}
              </strong>
            </div>
          </div>

          <div className="receipt-body">
            <div className="receipt-details">
              <div>
                <span className="muted small">رقم الوحدة</span>
                <strong className="num">{tx.unitNumber ? `وحدة ${tx.unitNumber}` : 'عام'}</strong>
              </div>
              <div>
                <span className="muted small">التاريخ</span>
                <strong className="num">{tx.date}</strong>
              </div>
              <div>
                <span className="muted small">الصندوق / الفئة</span>
                <strong>{categoryName}</strong>
              </div>
              <div>
                <span className="muted small">طريقة الدفع</span>
                <strong>{methodLabel}</strong>
              </div>
              <div>
                <span className="muted small">وعاء الحفظ</span>
                <strong>{vaultLabel}</strong>
              </div>
              {meta?.referenceCode && (
                <div>
                  <span className="muted small">رقم العملية المرجعي</span>
                  <strong dir="ltr" className="mono">
                    {meta.referenceCode}
                  </strong>
                </div>
              )}
              {meta?.paidByName && (
                <div>
                  <span className="muted small">اسم المسدّد</span>
                  <strong>{meta.paidByName}</strong>
                </div>
              )}
              <div>
                <span className="muted small">البيان</span>
                <strong>{tx.description}</strong>
              </div>
            </div>

            <div className="receipt-qr-box">
              {qrUrl ? <img src={qrUrl} alt="رمز التحقق QR" width={132} height={132} /> : <span className="muted small">QR</span>}
              <small className="muted">امسح الرمز للتحقق</small>
            </div>
          </div>

          <div className="receipt-total">
            <span>إجمالي المبلغ المستلم (مدفوع)</span>
            <strong className="num">{money(tx.amount)}</strong>
          </div>
          <p className="small muted" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
            صادر إلكترونياً من منصة اتحاد الشاغلين المجانية · TechBokra
          </p>
        </div>

        <div className="actions no-print" style={{ marginTop: '1.1rem' }}>
          <button type="button" className="primary" onClick={downloadPdf} disabled={busy}>
            {busy ? 'جارٍ التجهيز...' : 'تنزيل PDF'}
          </button>
          <a
            className="wa-btn"
            href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
            target="_blank"
            rel="noreferrer"
          >
            إرسال عبر واتساب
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
