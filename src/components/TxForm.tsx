import { useState, type FormEvent } from 'react';
import { useAttachments, useCategories, useContractors, useUnits } from '../hooks';
import { ALL_ITEMS, guessItem, itemInfo, itemOf } from '../services/expenseItems';
import { addTransaction, deleteAttachment, updateTransaction, type TxInput } from '../services/transactions';
import { defaultVaultForMethod, getBuildingOps } from '../services/unionOps';
import { localDate } from '../lib/today';
import { useSession } from '../store/session';
import {
  PAYMENT_METHOD_LABEL,
  VAULT_LABEL,
  type PaymentMethod,
  type Transaction,
  type TxStatus,
  type TxType,
  type VaultType,
} from '../types';
import { Choice, FilePick } from './Choice';
import { Sheet } from './Sheet';
import { errorText } from '../lib/errors';

interface Props {
  initial?: Transaction;
  defaultType?: TxType;
  onClose: () => void;
}

/** One tap fills the description for the expenses every building has. */
const COMMON_EXPENSES = ['كهرباء السلم', 'مياه', 'نظافة', 'أجر البواب', 'صيانة المصعد'];

export function TxForm({ initial, defaultType = 'expense', onClose }: Props) {
  const { list, idOf } = useCategories();
  const { buildingId, userId } = useSession();
  const existing = useAttachments().get(initial?.id ?? '') ?? [];
  const contractors = useContractors();
  const units = useUnits();
  const initialMeta = initial ? getBuildingOps(buildingId).txMeta[initial.id] : undefined;

  const [form, setForm] = useState<TxInput>(
    initial ?? {
      buildingId,
      categoryId: '',
      type: defaultType,
      date: localDate(),
      description: '',
      amount: 0,
      status: defaultType === 'income' ? 'Paid' : 'Unpaid',
      createdBy: userId,
    },
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initialMeta?.paymentMethod ?? 'cash');
  const [vault, setVault] = useState<VaultType>(initialMeta?.vault ?? 'cash_drawer');
  const [referenceCode, setReferenceCode] = useState(initialMeta?.referenceCode ?? '');
  // Until an item is picked by hand it follows the description.
  const [pickedItem, setPickedItem] = useState(initial ? itemOf(initial, initialMeta) : '');
  const [supplier, setSupplier] = useState(initialMeta?.supplier ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<TxInput>) => setForm((f) => ({ ...f, ...p }));

  const isIncome = form.type === 'income';
  const item = pickedItem || guessItem(form.description);
  const categoryId = form.categoryId || idOf(isIncome ? 'internal_residents' : itemInfo(item).fund);
  const ops = getBuildingOps(buildingId);
  const suppliers = [...new Set([...ops.serviceContacts.map((c) => c.name), ...Object.values(ops.txMeta).map((m) => m.supplier ?? '')])].filter(Boolean);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const meta = {
        paymentMethod,
        vault,
        referenceCode: referenceCode.trim() || undefined,
        // Income has neither.
        item: isIncome ? undefined : item,
        supplier: isIncome ? undefined : supplier.trim(),
      };
      if (initial) {
        const { id: _id, createdAt: _c, ...rest } = form as Transaction;
        await updateTransaction(initial.id, rest, files, meta);
      } else {
        await addTransaction(
          {
            ...form,
            categoryId,
          },
          files,
          meta,
        );
      }
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={initial ? 'تعديل معاملة' : isIncome ? 'إيراد جديد' : 'مصروف جديد'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label>
          المبلغ (ج.م)
          <input
            className="amount"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            required
            autoFocus={!initial}
            value={form.amount || ''}
            onChange={(e) => patch({ amount: Number(e.target.value) })}
          />
        </label>
        <label>
          {isIncome ? 'جاي منين؟' : 'اتصرف على إيه؟'}
          <input required value={form.description} onChange={(e) => patch({ description: e.target.value })} />
        </label>
        {!isIncome && !initial && (
          <div className="chips">
            {COMMON_EXPENSES.map((d) => (
              <button key={d} type="button" className={form.description === d ? 'on' : ''} onClick={() => patch({ description: d })}>
                {d}
              </button>
            ))}
          </div>
        )}
        {!isIncome && (
          <label>
            البند
            <select value={item} onChange={(e) => setPickedItem(e.target.value)}>
              {ALL_ITEMS.map((i) => (
                <option key={i.key} value={i.key}>
                  {i.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <Choice
          label={isIncome ? 'يتحسب لمين؟' : 'على مين؟'}
          value={categoryId}
          onChange={(v) => patch({ categoryId: v })}
          options={list.map((c) => ({
            value: c.id,
            label: c.key === 'internal_residents' ? 'السكان' : 'أصحاب الشقق',
            hint: c.key === 'internal_residents' ? 'تشغيل يومي ونظافة' : 'صيانة المبنى والمصعد',
          }))}
        />
        <Choice
          label={isIncome ? 'وصل؟' : 'اتدفع؟'}
          value={form.status}
          onChange={(v: TxStatus) => patch({ status: v })}
          options={[
            { value: 'Paid', label: isIncome ? 'وصل' : 'اتدفع' },
            { value: 'Unpaid', label: 'لسه' },
          ]}
        />
        <FilePick
          label="صوّر الفاتورة أو أرفق ملف PDF"
          multiple
          accept="image/*,application/pdf"
          fileNames={files.map((f) => f.name)}
          onPick={setFiles}
        />
        {existing.length > 0 && (
          <ul className="att-list">
            {existing.map((a) => (
              <li key={a.id}>
                {a.fileName}
                <button type="button" className="link danger" onClick={() => deleteAttachment(a)}>
                  حذف
                </button>
              </li>
            ))}
          </ul>
        )}
        <details className="more" open={!!initial}>
          <summary>التاريخ وطريقة الدفع وتفاصيل تانية</summary>
          <div className="grid2">
            {!isIncome && (
              <label>
                المورد أو الصنايعي
                <input list="tx-suppliers-list" maxLength={120} value={supplier} onChange={(e) => setSupplier(e.target.value)} />
                <datalist id="tx-suppliers-list">
                  {suppliers.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
            )}
            <label>
              التاريخ
              <input type="date" required value={form.date} onChange={(e) => patch({ date: e.target.value })} />
            </label>
            <label>
              طريقة الدفع
              <select
                value={paymentMethod}
                onChange={(e) => {
                  const m = e.target.value as PaymentMethod;
                  setPaymentMethod(m);
                  if (!initial) setVault(defaultVaultForMethod(m));
                }}
              >
                {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((k) => (
                  <option key={k} value={k}>
                    {PAYMENT_METHOD_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {isIncome ? 'الفلوس اتحطت فين؟' : 'اتدفع منين؟'}
              <select value={vault} onChange={(e) => setVault(e.target.value as VaultType)}>
                {(Object.keys(VAULT_LABEL) as VaultType[]).map((k) => (
                  <option key={k} value={k}>
                    {VAULT_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              رقم الوحدة
              <input list="tx-units-list" value={form.unitNumber ?? ''} onChange={(e) => patch({ unitNumber: e.target.value || undefined })} />
              <datalist id="tx-units-list">
                {units.map((u) => (
                  <option key={u.unitNumber} value={u.unitNumber} />
                ))}
              </datalist>
            </label>
            <label>
              رقم العملية
              <input dir="ltr" value={referenceCode} onChange={(e) => setReferenceCode(e.target.value)} />
            </label>
            {contractors.length > 0 && (
              <label>
                المقاول المسؤول
                <select value={form.contractorId ?? ''} onChange={(e) => patch({ contractorId: e.target.value || undefined })}>
                  <option value="">بدون</option>
                  {contractors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              النوع
              <select value={form.type} onChange={(e) => patch({ type: e.target.value as TxType })}>
                <option value="expense">مصروف</option>
                <option value="income">إيراد</option>
              </select>
            </label>
          </div>
        </details>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary large" disabled={busy}>
          {busy ? 'جارٍ الحفظ...' : 'حفظ'}
        </button>
      </form>
    </Sheet>
  );
}
