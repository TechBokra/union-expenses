import { api, mutate } from '../data';
import type { TxInput } from '../data/api';
import { prepareAttachment } from '../lib/image';
import { useSession } from '../store/session';
import type { Attachment, PaymentMethod, Transaction, VaultType } from '../types';
import { PAYMENT_METHOD_LABEL } from '../types';
import { appendAuditLog, defaultVaultForMethod, getBuildingOps, nextReceiptNumber, opsAreRemote, reloadOps, setTxMeta, updateBuildingOps } from './unionOps';

export type { TxInput };
export { MAX_FILE_BYTES } from '../data/api';

function actorInfo() {
  const s = useSession.getState();
  return { name: s.name || 'مدير الاتحاد', role: s.role === 'UnionAdmin' ? 'مدير الاتحاد' : s.role };
}

export interface TxMetaInput {
  paymentMethod?: PaymentMethod;
  vault?: VaultType;
  referenceCode?: string;
  paidByName?: string;
  receiptNumber?: string;
  item?: string;
  supplier?: string;
  recurringId?: string;
  recurringMonth?: string;
}

export async function addTransaction(input: TxInput, files: File[] = [], meta?: TxMetaInput) {
  const ready = await Promise.all(files.map(prepareAttachment));
  const tx = await mutate(() => api.addTransaction(input, ready));
  const method = meta?.paymentMethod ?? 'cash';
  const vault = meta?.vault ?? defaultVaultForMethod(method);
  const receiptNumber =
    meta?.receiptNumber ?? (tx.type === 'income' && tx.status === 'Paid' ? await nextReceiptNumber(tx.buildingId) : undefined);
  setTxMeta(tx.buildingId, tx.id, {
    paymentMethod: method,
    vault,
    referenceCode: meta?.referenceCode,
    paidByName: meta?.paidByName,
    receiptNumber,
    item: meta?.item,
    supplier: meta?.supplier,
    recurringId: meta?.recurringId,
    recurringMonth: meta?.recurringMonth,
  });
  appendAuditLog(tx.buildingId, {
    actorName: actorInfo().name,
    actorRole: actorInfo().role,
    action: tx.type === 'income' ? 'تسجيل إيراد / دفعة' : 'تسجيل مصروف',
    target: tx.unitNumber ? `وحدة ${tx.unitNumber}` : tx.description,
    details: `${tx.amount} ج.م · ${tx.description}${receiptNumber ? ` · ${receiptNumber}` : ''}`,
  });
  return { tx, receiptNumber };
}

export async function updateTransaction(id: string, input: TxInput, files: File[] = [], meta?: TxMetaInput) {
  const ready = await Promise.all(files.map(prepareAttachment));
  await mutate(() => api.updateTransaction(id, input, ready));
  if (meta) {
    setTxMeta(input.buildingId, id, meta);
  }
  appendAuditLog(input.buildingId, {
    actorName: actorInfo().name,
    actorRole: actorInfo().role,
    action: 'تعديل معاملة مالية',
    target: input.unitNumber ? `وحدة ${input.unitNumber}` : input.description,
    details: `${input.amount} ج.م · ${input.date}`,
  });
  // A change can cancel the second admin's sign-off (the server decides), so read it again.
  if (getBuildingOps(input.buildingId).approvals[id]) {
    if (opsAreRemote) await reloadOps(input.buildingId);
    else
      updateBuildingOps(input.buildingId, (cur) => {
        const { [id]: _dropped, ...approvals } = cur.approvals;
        return { ...cur, approvals };
      });
  }
}

export async function deleteTransaction(id: string, buildingId?: string, summaryText?: string) {
  await mutate(() => api.deleteTransaction(id));
  if (buildingId) {
    appendAuditLog(buildingId, {
      actorName: actorInfo().name,
      actorRole: actorInfo().role,
      action: 'حذف معاملة مالية',
      target: summaryText || id,
      details: 'تم الحذف من السجل',
    });
  }
}

export const deleteAttachment = (a: Attachment) => mutate(() => api.deleteAttachment(a));

export async function togglePaid(t: Transaction) {
  const next = t.status === 'Paid' ? 'Unpaid' : 'Paid';
  await mutate(() => api.setStatus(t.id, next));
  appendAuditLog(t.buildingId, {
    actorName: actorInfo().name,
    actorRole: actorInfo().role,
    action: 'تغيير حالة سداد معاملة',
    target: t.description,
    details: `${t.amount} ج.م ← ${next === 'Paid' ? 'مدفوع' : 'غير مدفوع'}`,
  });
}

/** Records a resident's monthly payment as a paid income transaction with sequential receipt & vault metadata. */
export async function addPayment(
  p: {
    buildingId: string;
    unitNumber: string;
    amount: number;
    month: string;
    categoryId: string;
    userId: string;
    paymentMethod?: PaymentMethod;
    vault?: VaultType;
    referenceCode?: string;
    paidByName?: string;
    descriptionOverride?: string;
  },
  receipt?: File,
) {
  const method = p.paymentMethod ?? 'cash';
  const vault = p.vault ?? defaultVaultForMethod(method);
  const receiptNumber = await nextReceiptNumber(p.buildingId);
  const res = await addTransaction(
    {
      buildingId: p.buildingId,
      categoryId: p.categoryId,
      type: 'income',
      date: p.month.length === 7 ? `${p.month}-01` : p.month,
      description: p.descriptionOverride || `اشتراك وحدة ${p.unitNumber} عن ${p.month} (${PAYMENT_METHOD_LABEL[method]})`,
      amount: p.amount,
      status: 'Paid',
      unitNumber: p.unitNumber,
      createdBy: p.userId,
    },
    receipt ? [receipt] : [],
    {
      paymentMethod: method,
      vault,
      referenceCode: p.referenceCode,
      paidByName: p.paidByName,
      receiptNumber,
    },
  );
  return { ...res.tx, receiptNumber };
}

export async function openAttachment(a: Attachment) {
  // open the tab synchronously so popup blockers allow it, then point it at the file
  const w = window.open('', '_blank');
  const url = await api.attachmentUrl(a);
  if (!url) return w?.close();
  if (w) w.location.href = url;
  else window.location.href = url;
}
