import type { Filters } from '../store/filters';
import type { Announcement, Attachment, Building, ExpenseCategory, Transaction, Unit } from '../types';

export type TxInput = Omit<Transaction, 'id' | 'createdAt'>;

/** One interface, two backends: the demo's data in this tab and Supabase. */
export interface Api {
  mode: 'local' | 'supabase';
  getBuilding(id: string): Promise<Building | undefined>;
  updateBuilding(b: Building): Promise<void>;
  listCategories(): Promise<ExpenseCategory[]>;
  listTransactions(buildingId: string): Promise<Transaction[]>;
  addTransaction(input: TxInput, files?: File[]): Promise<Transaction>;
  /** Many at once, without files: all of them or none. */
  addTransactions(inputs: TxInput[]): Promise<void>;
  updateTransaction(id: string, input: TxInput, newFiles?: File[]): Promise<void>;
  deleteTransaction(id: string): Promise<void>;
  setStatus(id: string, status: Transaction['status']): Promise<void>;
  /** The files of all the building's transactions. */
  listAttachments(buildingId: string): Promise<Attachment[]>;
  deleteAttachment(a: Attachment): Promise<void>;
  attachmentUrl(a: Attachment): Promise<string | undefined>;
  listAnnouncements(buildingId: string): Promise<Announcement[]>;
  addAnnouncement(a: Omit<Announcement, 'id'>): Promise<void>;
  deleteAnnouncement(id: string): Promise<void>;
  listUnits(buildingId: string): Promise<Unit[]>;
  saveUnits(units: Omit<Unit, 'id'>[]): Promise<void>;
  buildingPhotoUrl(path: string): Promise<string | undefined>;
  uploadBuildingPhoto(buildingId: string, file: File): Promise<void>;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function validateTx(input: TxInput, files: File[]) {
  if (!input.description.trim()) throw new Error('الوصف مطلوب');
  if (!(input.amount > 0)) throw new Error('المبلغ يجب أن يكون أكبر من صفر');
  if (!input.date) throw new Error('التاريخ مطلوب');
  for (const f of files) if (f.size > MAX_FILE_BYTES) throw new Error(`الملف ${f.name} أكبر من 5 ميجابايت`);
}

export const attachmentType = (f: File): Attachment['type'] => (f.type.startsWith('image/') ? 'photo' : 'invoice');

export function applyFilters(rows: Transaction[], f: Filters = {}) {
  const q = f.q?.trim();
  return rows
    .filter(
      (t) =>
        (!f.from || t.date >= f.from) &&
        (!f.to || t.date <= f.to) &&
        (!f.categoryId || t.categoryId === f.categoryId) &&
        (!f.status || t.status === f.status) &&
        (!f.type || t.type === f.type) &&
        (!q || t.description.includes(q) || t.unitNumber === q),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}
