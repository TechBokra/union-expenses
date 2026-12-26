import { useState, type RefObject } from 'react';
import { elementToPdf } from '../services/pdf';
import { errorText } from '../lib/errors';

/** Under a receipt or a statement: download it, send it, print it, close it. */
export function DocActions({
  doc,
  fileName,
  pdfLabel,
  whatsAppUrl,
  whatsAppLabel,
  onClose,
}: {
  doc: RefObject<HTMLElement | null>;
  fileName: string;
  pdfLabel: string;
  whatsAppUrl: string;
  whatsAppLabel: string;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function downloadPdf() {
    if (!doc.current) return;
    setBusy(true);
    setErr('');
    try {
      await elementToPdf(doc.current, fileName);
    } catch (e) {
      setErr('تعذّر إنشاء الملف: ' + errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="actions no-print" style={{ marginTop: '1.1rem' }}>
      <button type="button" className="primary" onClick={downloadPdf} disabled={busy}>
        {busy ? 'جارٍ التجهيز...' : pdfLabel}
      </button>
      <a className="wa-btn" href={whatsAppUrl} target="_blank" rel="noreferrer">
        {whatsAppLabel}
      </a>
      <button type="button" onClick={() => window.print()}>
        طباعة
      </button>
      <button type="button" onClick={onClose} style={{ marginInlineStart: 'auto' }}>
        إغلاق
      </button>
      {err && <p className="error">{err}</p>}
    </div>
  );
}
