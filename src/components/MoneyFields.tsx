import { useState } from 'react';
import { errorText } from '../lib/errors';
import { defaultVaultForMethod } from '../services/unionOps';
import { PAYMENT_METHOD_LABEL, VAULT_LABEL, VAULTS, type PaymentMethod, type VaultType } from '../types';

/** Runs a save, keeps the button busy meanwhile and shows what went wrong. */
export function useSave(onDone: () => void) {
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

export function AmountField({ label = 'المبلغ (ج.م)', value, onChange, min = 0.01 }: { label?: string; value: number | null; onChange: (n: number | null) => void; min?: number }) {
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

export function PlaceSelect({ label, value, onChange }: { label: string; value: VaultType; onChange: (v: VaultType) => void }) {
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

export function PaidFrom({ method, vault, onChange }: { method: PaymentMethod; vault: VaultType; onChange: (m: PaymentMethod, v: VaultType) => void }) {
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

export const Foot = ({ err, busy, label }: { err: string; busy: boolean; label: string }) => (
  <>
    {err && <p className="error" role="alert">{err}</p>}
    <button className="primary large" disabled={busy}>
      {busy ? 'جارٍ الحفظ...' : label}
    </button>
  </>
);
