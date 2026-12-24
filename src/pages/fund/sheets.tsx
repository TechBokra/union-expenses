import { useState, type FormEvent } from 'react';
import { Choice } from '../../components/Choice';
import { Sheet } from '../../components/Sheet';
import { useCategories } from '../../hooks';
import { fmtMonth } from '../../lib/dates';
import { localDate } from '../../lib/today';
import { ALL_ITEMS, itemInfo } from '../../services/expenseItems';
import { money } from '../../services/export';
import type { FundPosition } from '../../services/fund';
import { addCashCount, addTransfer, payBill, recordCountDifference, recordRecurring, saveRecurring } from '../../services/fundActions';
import { round2 } from '../../services/reports';
import { defaultVaultForMethod } from '../../services/unionOps';
import { useSession } from '../../store/session';
import { PAYMENT_METHOD_LABEL, VAULT_LABEL, VAULTS, type PaymentMethod, type RecurringExpense, type Transaction, type VaultType } from '../../types';
import { errorText } from '../../lib/errors';

/** Runs a save, keeps the button busy meanwhile and shows what went wrong. */
function useSave(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr('');
    try {
      await fn();
      onDone();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, err, save };
}

function AmountField({ label = 'المبلغ (ج.م)', value, onChange, min = 0.01 }: { label?: string; value: number | null; onChange: (n: number | null) => void; min?: number }) {
  return (
    <label>
      {label}
      <input
        className="amount"
        type="number"
        inputMode="decimal"
        min={min}
        step="0.01"
        required
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </label>
  );
}

function PlaceSelect({ label, value, onChange }: { label: string; value: VaultType; onChange: (v: VaultType) => void }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as VaultType)}>
        {VAULTS.map((v) => (
          <option key={v} value={v}>
            {VAULT_LABEL[v]}
          </option>
        ))}
      </select>
    </label>
  );
}

function PaidFrom({ method, vault, onChange }: { method: PaymentMethod; vault: VaultType; onChange: (m: PaymentMethod, v: VaultType) => void }) {
  return (
    <div className="grid2">
      <label>
        طريقة الدفع
        <select value={method} onChange={(e) => onChange(e.target.value as PaymentMethod, defaultVaultForMethod(e.target.value as PaymentMethod))}>
          {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((m) => (
            <option key={m} value={m}>
              {PAYMENT_METHOD_LABEL[m]}
            </option>
          ))}
        </select>
      </label>
      <PlaceSelect label="اتدفع منين؟" value={vault} onChange={(v) => onChange(method, v)} />
    </div>
  );
}

const Foot = ({ err, busy, label }: { err: string; busy: boolean; label: string }) => (
  <>
    {err && <p className="error" role="alert">{err}</p>}
    <button className="primary large" disabled={busy}>
      {busy ? 'جارٍ الحفظ...' : label}
    </button>
  </>
);

/** Money moved from one place to another, for example cash put in the bank. */
export function TransferSheet({ position, onClose }: { position: FundPosition; onClose: () => void }) {
  const { buildingId } = useSession();
  const [from, setFrom] = useState<VaultType>('cash_drawer');
  const [to, setTo] = useState<VaultType>('bank_instapay');
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(localDate());
  const [note, setNote] = useState('');
  const { busy, err, save } = useSave(onClose);
  const have = position.places.find((p) => p.vault === from)!.balance;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(async () => addTransfer(buildingId, { fromVault: from, toVault: to, amount: amount ?? 0, date, note: note.trim() }));
  };
  return (
    <Sheet title="نقل فلوس من مكان لمكان" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p className="muted small">زي إيداع الكاش في البنك. الإجمالي مش بيتغير.</p>
        <AmountField value={amount} onChange={setAmount} />
        <div className="grid2">
          <PlaceSelect
            label="من"
            value={from}
            onChange={(v) => {
              setFrom(v);
              if (v === to) setTo(VAULTS.find((x) => x !== v)!);
            }}
          />
          <PlaceSelect label="إلى" value={to} onChange={setTo} />
          <label>
            التاريخ
            <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            ملاحظة (اختياري)
            <input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        {amount !== null && amount > 0 && amount > have && <p className="warn-text small">المتسجل في {VAULT_LABEL[from]} {money(have)} بس، وكده رصيده هيبقى بالسالب.</p>}
        <Foot err={err} busy={busy} label="تسجيل النقل" />
      </form>
    </Sheet>
  );
}

/** Count the real money and compare it with the records. */
export function CountSheet({ position, onClose }: { position: FundPosition; onClose: () => void }) {
  const { buildingId } = useSession();
  const { idOf } = useCategories();
  const [vault, setVault] = useState<VaultType>('cash_drawer');
  const [actual, setActual] = useState<number | null>(null);
  const [note, setNote] = useState('');
  // Frozen when saved, so the result on screen doesn't move if the records change behind it.
  const [result, setResult] = useState<{ recorded: number; actual: number } | null>(null);
  const saving = useSave(() => undefined);
  const fixing = useSave(onClose);
  const recorded = position.places.find((p) => p.vault === vault)!.balance;

  if (result) {
    const diff = round2(result.actual - result.recorded);
    return (
      <Sheet title="نتيجة الجرد" onClose={onClose}>
        <div className="done-box">
          <strong className="big-money">{diff === 0 ? 'مظبوط' : money(Math.abs(diff))}</strong>
          <span>{diff === 0 ? `الموجود زي المتسجل: ${money(result.actual)}` : diff > 0 ? 'زيادة عن المتسجل' : 'ناقص عن المتسجل'}</span>
        </div>
        {diff !== 0 && (
          <>
            <p>
              راجع الأول لو فيه دفعة أو مصروف ما اتسجلش. لو مش لاقي السبب، سجّل الفرق وهيظهر للسكان {diff > 0 ? 'كإيراد' : 'كمصروف'} اسمه «فرق جرد».
            </p>
            {fixing.err && <p className="error" role="alert">{fixing.err}</p>}
            <div className="actions stretch">
              <button type="button" className="primary" onClick={onClose}>
                هراجع الأول
              </button>
              <button type="button" disabled={fixing.busy} onClick={() => fixing.save(() => recordCountDifference(buildingId, vault, diff, idOf('internal_residents')))}>
                {fixing.busy ? 'جارٍ الحفظ...' : 'سجّل الفرق'}
              </button>
            </div>
          </>
        )}
      </Sheet>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (actual === null) return;
    void saving.save(async () => {
      await addCashCount(buildingId, { vault, recorded, actual, note: note.trim() });
      setResult({ recorded, actual });
    });
  };
  return (
    <Sheet title="جرد الفلوس" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Choice label="هتعد فين؟" value={vault} onChange={setVault} options={VAULTS.map((v) => ({ value: v, label: VAULT_LABEL[v] }))} />
        <AmountField label="لقيت كام فعلًا؟ (ج.م)" value={actual} onChange={setActual} min={0} />
        <p className="muted small">المتسجل عندنا دلوقتي {money(recorded)}.</p>
        <label>
          ملاحظة (اختياري)
          <input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Foot err={saving.err} busy={saving.busy} label="قارن واحفظ الجرد" />
      </form>
    </Sheet>
  );
}

const EVERY: [string, string][] = [
  ['1', 'كل شهر'],
  ['2', 'كل شهرين'],
  ['3', 'كل 3 شهور'],
  ['6', 'كل 6 شهور'],
  ['12', 'كل سنة'],
];
export const everyLabel = (n: number) => EVERY.find(([v]) => v === String(n))?.[1] ?? `كل ${n} شهور`;

export function RecurringSheet({ initial, onClose }: { initial?: RecurringExpense; onClose: () => void }) {
  const { buildingId } = useSession();
  const [f, setF] = useState({
    name: initial?.name ?? '',
    item: initial?.item ?? 'guard',
    categoryKey: initial?.categoryKey ?? itemInfo('guard').fund,
    amount: initial?.amount ?? 0,
    everyMonths: initial?.everyMonths ?? 1,
    startMonth: initial?.startMonth ?? localDate().slice(0, 7),
    supplier: initial?.supplier ?? '',
    active: initial?.active ?? true,
  });
  const patch = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title={initial ? 'تعديل مصروف ثابت' : 'مصروف ثابت جديد'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(async () => saveRecurring(buildingId, { ...f, name: f.name.trim(), supplier: f.supplier.trim() }, initial?.id));
        }}
      >
        <label>
          اسم المصروف
          <input required maxLength={200} placeholder="أجر البواب" value={f.name} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <AmountField value={f.amount || null} onChange={(n) => patch({ amount: n ?? 0 })} />
        <div className="grid2">
          <label>
            البند
            <select value={f.item} onChange={(e) => patch({ item: e.target.value, categoryKey: itemInfo(e.target.value).fund })}>
              {ALL_ITEMS.map((i) => (
                <option key={i.key} value={i.key}>
                  {i.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            بيتكرر
            <select value={String(f.everyMonths)} onChange={(e) => patch({ everyMonths: Number(e.target.value) })}>
              {EVERY.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            أول شهر
            <input type="month" required value={f.startMonth} onChange={(e) => patch({ startMonth: e.target.value })} />
          </label>
          <label>
            بيتدفع لمين؟ (اختياري)
            <input maxLength={120} value={f.supplier} onChange={(e) => patch({ supplier: e.target.value })} />
          </label>
        </div>
        <Choice
          label="على مين؟"
          value={f.categoryKey}
          onChange={(categoryKey) => patch({ categoryKey })}
          options={[
            { value: 'internal_residents', label: 'السكان' },
            { value: 'building_obligations', label: 'أصحاب الشقق' },
          ]}
        />
        {initial && (
          <Choice
            label="شغال؟"
            value={f.active ? 'yes' : 'no'}
            onChange={(v) => patch({ active: v === 'yes' })}
            options={[
              { value: 'yes', label: 'شغال' },
              { value: 'no', label: 'موقوف' },
            ]}
          />
        )}
        <Foot err={err} busy={busy} label="حفظ" />
      </form>
    </Sheet>
  );
}

export function RecordRecurringSheet({ recurring, month, onClose }: { recurring: RecurringExpense; month: string; onClose: () => void }) {
  const { idOf } = useCategories();
  const [amount, setAmount] = useState<number | null>(recurring.amount);
  const [date, setDate] = useState(localDate());
  const [paid, setPaid] = useState<'yes' | 'no'>('yes');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [vault, setVault] = useState<VaultType>('cash_drawer');
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title={`${recurring.name} عن ${fmtMonth(month)}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(() =>
            recordRecurring(recurring, { month, amount: amount ?? 0, date, paid: paid === 'yes', method, vault, categoryId: idOf(recurring.categoryKey) }),
          );
        }}
      >
        <AmountField value={amount} onChange={setAmount} />
        <Choice
          label="اتدفع؟"
          value={paid}
          onChange={setPaid}
          options={[
            { value: 'yes', label: 'اتدفع' },
            { value: 'no', label: 'لسه' },
          ]}
        />
        {paid === 'yes' && (
          <PaidFrom
            method={method}
            vault={vault}
            onChange={(m, v) => {
              setMethod(m);
              setVault(v);
            }}
          />
        )}
        <label>
          التاريخ
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <Foot err={err} busy={busy} label="تسجيل" />
      </form>
    </Sheet>
  );
}

export function PayBillSheet({ bill, onClose }: { bill: Transaction; onClose: () => void }) {
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [vault, setVault] = useState<VaultType>('cash_drawer');
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title="دفع فاتورة" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(() => payBill(bill, method, vault));
        }}
      >
        <div className="done-box">
          <strong className="big-money">{money(bill.amount)}</strong>
          <span>{bill.description}</span>
        </div>
        <PaidFrom
          method={method}
          vault={vault}
          onChange={(m, v) => {
            setMethod(m);
            setVault(v);
          }}
        />
        <Foot err={err} busy={busy} label="اتدفعت" />
      </form>
    </Sheet>
  );
}
