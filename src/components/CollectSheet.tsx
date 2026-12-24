import { useState, type FormEvent } from 'react';
import { useBuilding, useCategories, useUnits } from '../hooks';
import { fmtMonth } from '../lib/dates';
import type { UnitArrearsRow } from '../services/arrears';
import { money } from '../services/export';
import { addPayment } from '../services/transactions';
import { defaultVaultForMethod, getBuildingOps, hasDuplicateReference } from '../services/unionOps';
import { useSession } from '../store/session';
import { VAULT_LABEL, type CategoryKey, type PaymentMethod, type Transaction, type VaultType } from '../types';
import { Choice, FilePick } from './Choice';
import { ReceiptModal } from './ReceiptModal';
import { Sheet } from './Sheet';
import { UnitWindows } from './UnitWindows';
import { errorText } from '../lib/errors';

const METHOD_SHORT: [PaymentMethod, string][] = [
  ['cash', 'كاش'],
  ['instapay', 'إنستاباي'],
  ['wallet', 'محفظة'],
  ['bank_transfer', 'تحويل بنكي'],
];

const dueOf = (r: UnitArrearsRow | undefined, fund: CategoryKey) =>
  fund === 'building_obligations' ? r?.ownerArrears || r?.ownerFee || 0 : r?.residencyArrears || r?.monthlyFee || 0;

/** Admin: record money received from a unit. Pick the unit, check the amount, save; the receipt is issued right away. */
export function CollectSheet({
  rows,
  month,
  unit: initialUnit = '',
  fund: initialFund,
  onClose,
}: {
  rows: UnitArrearsRow[];
  month: string;
  unit?: string;
  fund?: CategoryKey;
  onClose: () => void;
}) {
  const { buildingId, userId } = useSession();
  const { idOf, name: catName } = useCategories();
  const building = useBuilding();
  const units = useUnits();
  const firstFund = (u: string): CategoryKey => {
    const r = rows.find((x) => x.unitNumber === u);
    return r && r.residencyArrears === 0 && r.ownerArrears > 0 ? 'building_obligations' : 'internal_residents';
  };
  const [unit, setUnit] = useState(initialUnit);
  const [fund, setFund] = useState<CategoryKey>(initialFund ?? firstFund(initialUnit));
  const [amount, setAmount] = useState<number | null>(null); // null = use the suggested amount
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [vault, setVault] = useState<VaultType>('cash_drawer');
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<Transaction | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);

  const row = rows.find((r) => r.unitNumber === unit);
  const due = dueOf(row, fund);
  const oneMonth = fund === 'building_obligations' ? (row?.ownerFee ?? 0) : (row?.monthlyFee ?? 0);
  const value = amount ?? due;

  function pickUnit(u: string) {
    setUnit(u);
    setFund(firstFund(u));
    setAmount(null);
    setErr('');
  }

  function another() {
    setSaved(null);
    setUnit('');
    setAmount(null);
    setReference('');
    setFile(undefined);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    if (!(value > 0)) return setErr('اكتب المبلغ');
    if (reference && hasDuplicateReference(buildingId, reference)) {
      return setErr('رقم العملية ده متسجل قبل كده. راجعه عشان الدفعة ما تتكررش.');
    }
    setBusy(true);
    try {
      setSaved(
        await addPayment(
          {
            buildingId,
            unitNumber: unit,
            amount: value,
            month,
            categoryId: idOf(fund),
            userId,
            paymentMethod: method,
            vault,
            referenceCode: reference.trim() || undefined,
          },
          file,
        ),
      );
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  }

  if (saved && showReceipt) {
    return (
      <ReceiptModal
        tx={saved}
        meta={getBuildingOps(buildingId).txMeta[saved.id]}
        building={building}
        categoryName={catName(saved.categoryId)}
        unitAccessCode={units.find((u) => u.unitNumber === saved.unitNumber)?.accessCode}
        onClose={() => setShowReceipt(false)}
      />
    );
  }

  if (saved) {
    return (
      <Sheet title="اتسجلت الدفعة" onClose={onClose}>
        <div className="done-box">
          <strong className="big-money">{money(saved.amount)}</strong>
          <span>وحدة {saved.unitNumber} · {fmtMonth(month)}</span>
        </div>
        <div className="actions stretch">
          <button type="button" className="primary" onClick={() => setShowReceipt(true)}>
            عرض الإيصال وإرساله
          </button>
          <button type="button" onClick={another}>
            تحصيل من وحدة تانية
          </button>
        </div>
      </Sheet>
    );
  }

  if (!unit) {
    return (
      <Sheet title="هتحصّل من أنهي وحدة؟" onClose={onClose}>
        <UnitWindows rows={rows} onPick={pickUnit} />
      </Sheet>
    );
  }

  return (
    <Sheet title={`تحصيل من وحدة ${unit}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <button type="button" className="link start" onClick={() => setUnit('')}>
          تغيير الوحدة
        </button>
        <Choice
          label="الدفعة دي عن إيه؟"
          value={fund}
          onChange={(v) => {
            setFund(v);
            setAmount(null);
          }}
          options={[
            { value: 'internal_residents', label: 'الاشتراك الشهري', hint: `عليه ${money(row?.residencyArrears ?? 0)}` },
            { value: 'building_obligations', label: 'مساهمة المالك', hint: `عليه ${money(row?.ownerArrears ?? 0)}` },
          ]}
        />
        <label>
          المبلغ (ج.م)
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
        {oneMonth > 0 && due > oneMonth && (
          <div className="chips">
            <button type="button" className={value === due ? 'on' : ''} onClick={() => setAmount(due)}>
              كل المستحق {money(due)}
            </button>
            <button type="button" className={value === oneMonth ? 'on' : ''} onClick={() => setAmount(oneMonth)}>
              شهر واحد {money(oneMonth)}
            </button>
          </div>
        )}
        <Choice
          label="دفع إزاي؟"
          value={method}
          onChange={(m) => {
            setMethod(m);
            setVault(defaultVaultForMethod(m));
          }}
          options={METHOD_SHORT.map(([v, l]) => ({ value: v, label: l }))}
        />
        <details className="more">
          <summary>تفاصيل إضافية (اختياري)</summary>
          <div className="stack">
            <label>
              رقم العملية
              <input dir="ltr" value={reference} onChange={(e) => setReference(e.target.value)} />
            </label>
            <label>
              الفلوس اتحطت فين؟
              <select value={vault} onChange={(e) => setVault(e.target.value as VaultType)}>
                {(Object.keys(VAULT_LABEL) as VaultType[]).map((k) => (
                  <option key={k} value={k}>
                    {VAULT_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <FilePick
              label="إرفاق صورة أو ملف"
              accept="image/*,application/pdf"
              fileNames={file ? [file.name] : []}
              onPick={(f) => setFile(f[0])}
            />
          </div>
        </details>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary large" disabled={busy}>
          {busy ? 'جارٍ الحفظ...' : `تسجيل ${value > 0 ? money(value) : 'الدفعة'}`}
        </button>
        <p className="muted small">هتتسجل على شهر {fmtMonth(month)} ويطلع لها إيصال.</p>
      </form>
    </Sheet>
  );
}
