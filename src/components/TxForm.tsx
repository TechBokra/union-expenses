import { useState, type FormEvent } from 'react';
import { useAttachments, useCategories, useContractors, useUnits } from '../hooks';
import { addTransaction, deleteAttachment, updateTransaction, type TxInput } from '../services/transactions';
import { defaultVaultForMethod, getBuildingOps } from '../services/unionOps';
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

interface Props {
  initial?: Transaction;
  defaultType?: TxType;
  onClose: () => void;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export function TxForm({ initial, defaultType = 'expense', onClose }: Props) {
  const { list, idOf } = useCategories();
  const { buildingId, userId } = useSession();
  const existing = useAttachments(initial?.id ?? '');
  const contractors = useContractors();
  const units = useUnits();
  const initialMeta = initial ? getBuildingOps(buildingId).txMeta[initial.id] : undefined;

  const [form, setForm] = useState<TxInput>(
    initial ?? {
      buildingId,
      categoryId: '',
      type: defaultType,
      date: todayIso(),
      description: '',
      amount: 0,
      status: defaultType === 'income' ? 'Paid' : 'Unpaid',
      createdBy: userId,
    },
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initialMeta?.paymentMethod ?? 'cash');
  const [vault, setVault] = useState<VaultType>(initialMeta?.vault ?? 'cash_drawer');
  const [referenceCode, setReferenceCode] = useState(initialMeta?.referenceCode ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<TxInput>) => setForm((f) => ({ ...f, ...p }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const meta = {
        paymentMethod,
        vault,
        referenceCode: referenceCode.trim() || undefined,
      };
      if (initial) {
        const { id: _id, createdAt: _c, ...rest } = form as Transaction;
        await updateTransaction(initial.id, rest, files, meta);
      } else {
        await addTransaction(
          {
            ...form,
            categoryId: form.categoryId || idOf(defaultType === 'income' ? 'internal_residents' : 'building_obligations'),
          },
          files,
          meta,
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" onClick={onClose}>
      <form className="panel" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{initial ? 'تعديل معاملة' : form.type === 'income' ? 'إضافة إيراد' : 'إضافة مصروف'}</h2>
        <div className="grid2">
          <label>
            النوع
            <select value={form.type} onChange={(e) => patch({ type: e.target.value as TxType })}>
              <option value="expense">مصروف</option>
              <option value="income">إيراد</option>
            </select>
          </label>
          <label>
            التاريخ
            <input type="date" required value={form.date} onChange={(e) => patch({ date: e.target.value })} />
          </label>
          <label className="span2">
            الوصف
            <input required value={form.description} onChange={(e) => patch({ description: e.target.value })} />
          </label>
          <label>
            المبلغ (ج.م)
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={form.amount || ''}
              onChange={(e) => patch({ amount: Number(e.target.value) })}
            />
          </label>
          <label>
            الفئة / الصندوق
            <select
              value={form.categoryId || idOf(defaultType === 'income' ? 'internal_residents' : 'building_obligations')}
              onChange={(e) => patch({ categoryId: e.target.value })}
            >
              {list.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            الحالة
            <select value={form.status} onChange={(e) => patch({ status: e.target.value as TxStatus })}>
              <option value="Paid">مدفوع</option>
              <option value="Unpaid">غير مدفوع</option>
            </select>
          </label>
          <label>
            رقم الوحدة (اختياري)
            <input list="tx-units-list" value={form.unitNumber ?? ''} onChange={(e) => patch({ unitNumber: e.target.value || undefined })} />
            <datalist id="tx-units-list">
              {units.map((u) => (
                <option key={u.unitNumber} value={u.unitNumber} />
              ))}
            </datalist>
          </label>
          <label>
            طريقة الدفع / الصرف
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
            الخزينة / الوعاء المالي
            <select value={vault} onChange={(e) => setVault(e.target.value as VaultType)}>
              {(Object.keys(VAULT_LABEL) as VaultType[]).map((k) => (
                <option key={k} value={k}>
                  {VAULT_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            رقم المرجع البنكي / التحويل (اختياري)
            <input dir="ltr" placeholder="مثال: IP-123456" value={referenceCode} onChange={(e) => setReferenceCode(e.target.value)} />
          </label>
          {contractors.length > 0 && (
            <label>
              المقاول المسؤول (اختياري)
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
          <label className="span2">
            المرفقات (فاتورة أو صورة، حتى 5 ميجابايت للملف)
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
        </div>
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
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'جارٍ الحفظ...' : 'حفظ'}
          </button>
          <button type="button" onClick={onClose}>
            إلغاء
          </button>
        </div>
      </form>
    </div>
  );
}
