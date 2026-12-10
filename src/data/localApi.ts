import { db } from '../db';
import type { Attachment, Transaction } from '../types';
import { applyFilters, attachmentType, validateTx, type Api } from './api';

const toAtts = (transactionId: string, files: File[]): Attachment[] =>
  files.map((f) => ({
    id: crypto.randomUUID(),
    transactionId,
    type: attachmentType(f),
    fileName: f.name,
    mime: f.type || 'application/octet-stream',
    blob: f,
  }));

export const localApi: Api = {
  mode: 'local',
  getBuilding: (id) => db.buildings.get(id),
  updateBuilding: async (b) => void (await db.buildings.put(b)),
  listCategories: () => db.categories.toArray(),
  async listTransactions(buildingId, f) {
    return applyFilters(await db.transactions.where('buildingId').equals(buildingId).toArray(), f);
  },
  async addTransaction(input, files = []) {
    validateTx(input, files);
    const tx: Transaction = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    const atts = toAtts(tx.id, files);
    await db.transaction('rw', db.transactions, db.attachments, async () => {
      await db.transactions.add(tx);
      if (atts.length) await db.attachments.bulkAdd(atts);
    });
    return tx;
  },
  async updateTransaction(id, input, files = []) {
    validateTx(input, files);
    const atts = toAtts(id, files);
    await db.transaction('rw', db.transactions, db.attachments, async () => {
      await db.transactions.update(id, input);
      if (atts.length) await db.attachments.bulkAdd(atts);
    });
  },
  async deleteTransaction(id) {
    await db.transaction('rw', db.transactions, db.attachments, async () => {
      await db.attachments.where('transactionId').equals(id).delete();
      await db.transactions.delete(id);
    });
  },
  setStatus: async (id, status) => void (await db.transactions.update(id, { status })),
  listAttachments: (transactionId) => db.attachments.where('transactionId').equals(transactionId).toArray(),
  deleteAttachment: (a) => db.attachments.delete(a.id),
  attachmentUrl: async (a) => (a.blob ? URL.createObjectURL(a.blob) : undefined),
  listAnnouncements: (buildingId) => db.announcements.where('buildingId').equals(buildingId).reverse().sortBy('date'),
  addAnnouncement: async (a) => void (await db.announcements.add({ ...a, id: crypto.randomUUID() })),
  deleteAnnouncement: (id) => db.announcements.delete(id),
  listUnits: (buildingId) => db.units.where('buildingId').equals(buildingId).toArray(),
  async saveUnits(units) {
    await db.transaction('rw', db.units, async () => {
      for (const u of units) {
        const cur = await db.units.where('[buildingId+unitNumber]').equals([u.buildingId, u.unitNumber]).first();
        await db.units.put({ ...u, id: cur?.id ?? crypto.randomUUID() });
      }
    });
  },
};
