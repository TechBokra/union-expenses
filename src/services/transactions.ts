import { db } from '../db';
import type { Attachment, Transaction } from '../types';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export type TxInput = Omit<Transaction, 'id' | 'createdAt'>;

function validate(input: TxInput, files: File[]) {
  if (!input.description.trim()) throw new Error('الوصف مطلوب');
  if (!(input.amount > 0)) throw new Error('المبلغ يجب أن يكون أكبر من صفر');
  if (!input.date) throw new Error('التاريخ مطلوب');
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) throw new Error(`الملف ${f.name} أكبر من 5 ميجابايت`);
  }
}

function toAttachments(transactionId: string, files: File[]): Attachment[] {
  return files.map((f) => ({
    id: crypto.randomUUID(),
    transactionId,
    type: f.type.startsWith('image/') ? 'photo' : 'invoice',
    fileName: f.name,
    mime: f.type || 'application/octet-stream',
    blob: f,
  }));
}

/** Adds a transaction and its attachments in one atomic write. */
export async function addTransaction(input: TxInput, files: File[] = []) {
  validate(input, files);
  const tx: Transaction = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  const atts = toAttachments(tx.id, files);
  await db.transaction('rw', db.transactions, db.attachments, async () => {
    await db.transactions.add(tx);
    if (atts.length) await db.attachments.bulkAdd(atts);
  });
  return tx;
}

export async function updateTransaction(id: string, input: TxInput, newFiles: File[] = []) {
  validate(input, newFiles);
  const atts = toAttachments(id, newFiles);
  await db.transaction('rw', db.transactions, db.attachments, async () => {
    await db.transactions.update(id, input);
    if (atts.length) await db.attachments.bulkAdd(atts);
  });
}

export async function deleteTransaction(id: string) {
  await db.transaction('rw', db.transactions, db.attachments, async () => {
    await db.attachments.where('transactionId').equals(id).delete();
    await db.transactions.delete(id);
  });
}

export const deleteAttachment = (id: string) => db.attachments.delete(id);

export const togglePaid = async (t: Transaction) =>
  db.transactions.update(t.id, { status: t.status === 'Paid' ? 'Unpaid' : 'Paid' });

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

export function openAttachment(a: Attachment) {
  if (!a.blob) return;
  const url = URL.createObjectURL(a.blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
