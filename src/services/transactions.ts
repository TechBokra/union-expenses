import { api, mutate } from '../data';
import type { TxInput } from '../data/api';
import type { Attachment, Transaction } from '../types';

export type { TxInput };
export { MAX_FILE_BYTES } from '../data/api';

export const addTransaction = (input: TxInput, files: File[] = []) => mutate(() => api.addTransaction(input, files));
export const updateTransaction = (id: string, input: TxInput, files: File[] = []) =>
  mutate(() => api.updateTransaction(id, input, files));
export const deleteTransaction = (id: string) => mutate(() => api.deleteTransaction(id));
export const deleteAttachment = (a: Attachment) => mutate(() => api.deleteAttachment(a));
export const togglePaid = (t: Transaction) => mutate(() => api.setStatus(t.id, t.status === 'Paid' ? 'Unpaid' : 'Paid'));

/** Records a resident's monthly payment as a paid income transaction. */
export function addPayment(
  p: { buildingId: string; unitNumber: string; amount: number; month: string; categoryId: string; userId: string },
  receipt?: File,
) {
  return addTransaction(
    {
      buildingId: p.buildingId,
      categoryId: p.categoryId,
      type: 'income',
      date: `${p.month}-01`,
      description: `اشتراك شقة ${p.unitNumber} عن ${p.month}`,
      amount: p.amount,
      status: 'Paid',
      unitNumber: p.unitNumber,
      createdBy: p.userId,
    },
    receipt ? [receipt] : [],
  );
}

export async function openAttachment(a: Attachment) {
  // open the tab synchronously so popup blockers allow it, then point it at the file
  const w = window.open('', '_blank');
  const url = await api.attachmentUrl(a);
  if (!url) return w?.close();
  if (w) w.location.href = url;
  else window.location.href = url;
}
