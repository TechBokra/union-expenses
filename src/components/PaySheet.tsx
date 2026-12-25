import { useState, type FormEvent } from 'react';
import type { UnitArrearsRow } from '../services/arrears';
import { money } from '../services/export';
import {
  defaultVaultForMethod,
  hasDuplicateReference,
  opsSaved,
  requireOps,
  pictureToDataUrl,
  submitPaymentRequest,
  useBuildingOps,
} from '../services/unionOps';
import { useSession } from '../store/session';
import type { CategoryKey, FeeFund, PaymentMethod } from '../types';
import { Choice, FilePick } from './Choice';
import { Sheet } from './Sheet';
import { errorText } from '../lib/errors';

function CopyRow({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'failed'>('idle');
  return (
    <div className="copy-row">
      <div>
        <small>{label}</small>
        <bdi>{value}</bdi>
      </div>
      <button
        type="button"
        onClick={() =>
          navigator.clipboard
            .writeText(value)
            .then(() => setState('ok'))
            .catch(() => setState('failed'))
        }
      >
        {state === 'ok' ? 'اتنسخ' : state === 'failed' ? 'انسخه بإيدك' : 'نسخ'}
      </button>
    </div>
  );
}

/** Resident: transfer the money, then send a photo of the transfer for the admin to approve. */
export function PaySheet({
  row,
  month,
  side,
  onClose,
  onSent,
}: {
  row: UnitArrearsRow;
  month: string;
  /** What this person answers for in the unit. */
  side: 'all' | FeeFund;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const { buildingId, name } = useSession();
  const cfg = useBuildingOps(buildingId).financeConfig;
  const [fund, setFund] = useState<CategoryKey>(
    side === 'owner' || (side === 'all' && row.residencyArrears === 0 && row.ownerArrears > 0) ? 'building_obligations' : 'internal_residents',
  );
  const [amount, setAmount] = useState<number | null>(null); // null = use the suggested amount
  const [method, setMethod] = useState<PaymentMethod>('instapay');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<{ dataUrl: string; name: string } | null>(null);
  const [busy, setBusy] = useState<'' | 'picture' | 'sending'>('');
  const [err, setErr] = useState('');

  const suggested =
    fund === 'building_obligations' ? row.ownerArrears || row.ownerFee : row.residencyArrears || row.monthlyFee;
  const value = amount ?? suggested;
  const channels = [
    { label: 'إنستاباي', value: cfg.instapayHandle },
    { label: 'محفظة إلكترونية', value: cfg.vodafoneCashNumber },
    { label: 'حساب بنكي', value: cfg.bankAccountInfo },
  ].filter((c) => c.value);

  async function pick(f?: File) {
    setErr('');
    setFile(null);
    if (!f) return;
    setBusy('picture');
    try {
      setFile({ dataUrl: await pictureToDataUrl(f), name: f.name });
    } catch (e) {
      setErr(errorText(e, 'تعذّر قراءة الصورة'));
    } finally {
      setBusy('');
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    if (!(value > 0)) return setErr('اكتب المبلغ اللي حوّلته');
    if (reference.trim() && hasDuplicateReference(buildingId, reference)) {
      return setErr('رقم العملية ده متسجل قبل كده. راجع الرقم.');
    }
    setBusy('sending');
    try {
      await requireOps(buildingId);
    } catch (x) {
      setBusy('');
      return setErr((x as Error).message);
    }
    submitPaymentRequest(buildingId, {
      unitNumber: row.unitNumber,
      fundKey: fund,
      amount: value,
      paymentMethod: method,
      vault: defaultVaultForMethod(method),
      referenceCode: reference.trim(),
      month,
      notes: notes.trim(),
      submittedBy: name || `ساكن وحدة ${row.unitNumber}`,
      proofDataUrl: file?.dataUrl,
      proofName: file?.name,
    });
    // Say it arrived only once it did; on failure the form stays as typed.
    const saved = await opsSaved(buildingId);
    setBusy('');
    if (!saved) return setErr('ما وصلش للإدارة. حاول تاني.');
    onSent(`وصل للإدارة إنك دفعت ${money(value)}. الإيصال هيظهر هنا بعد المراجعة.`);
    onClose();
  }

  return (
    <Sheet title="ادفع اللي عليك" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {(row.ownerArrears > 0 || row.ownerFee > 0 || side === 'owner') && (
          <Choice
            label="هتدفع إيه؟"
            value={fund}
            onChange={(v) => {
              setFund(v);
              setAmount(null);
            }}
            options={[
              { value: 'internal_residents', label: 'الاشتراك الشهري', hint: side === 'owner' ? 'على المستأجر' : `عليك ${money(row.residencyArrears)}` },
              {
                value: 'building_obligations',
                label: 'مساهمة المالك',
                hint: side === 'residency' ? 'على صاحب العقار' : `عليك ${money(row.ownerArrears)}`,
              },
            ]}
          />
        )}
        <h3 className="step">حوّل المبلغ</h3>
        {channels.length ? (
          <div className="copy-list">
            {channels.map((c) => (
              <CopyRow key={c.label} label={c.label} value={c.value!} />
            ))}
          </div>
        ) : (
          <p className="muted">الإدارة لسه ما كتبتش بيانات التحويل. اسألهم يحوّلوا على فين، أو ادفع لهم كاش.</p>
        )}
        <h3 className="step">بلّغ الإدارة إنك دفعت</h3>
        <label>
          المبلغ اللي دفعته (ج.م)
          <input
            className="amount"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            required
            value={value || ''}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </label>
        <Choice
          label="دفعت إزاي؟"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'instapay', label: 'إنستاباي' },
            { value: 'wallet', label: 'محفظة' },
            { value: 'bank_transfer', label: 'تحويل بنكي' },
            { value: 'cash', label: 'كاش' },
          ]}
        />
        <FilePick label="صورة التحويل" accept="image/*" fileNames={file ? [file.name] : []} onPick={(f) => pick(f[0])} />
        <details className="more">
          <summary>رقم العملية أو ملاحظة (اختياري)</summary>
          <div className="stack">
            <label>
              رقم العملية
              <input dir="ltr" value={reference} onChange={(e) => setReference(e.target.value)} />
            </label>
            <label>
              ملاحظة
              <input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>
        </details>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary large" disabled={!!busy}>
          {busy === 'picture' ? 'بنجهّز الصورة...' : busy === 'sending' ? 'جارٍ الإرسال...' : 'إرسال للإدارة'}
        </button>
      </form>
    </Sheet>
  );
}
