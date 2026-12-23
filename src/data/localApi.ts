import { changeDemo, demoData } from '../demo/store';
import { shrinkImage } from '../lib/image';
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

/** The demo's data layer: the same calls as the server's, answered from this tab. */
export const localApi: Api = {
  mode: 'local',
  getBuilding: async (id) => demoData().buildings.find((b) => b.id === id),
  updateBuilding: async (b) => changeDemo((d) => void (d.buildings = d.buildings.map((x) => (x.id === b.id ? b : x)))),
  listCategories: async () => demoData().categories,
  listTransactions: async (buildingId, f) => applyFilters(demoData().transactions.filter((t) => t.buildingId === buildingId), f),
  async addTransaction(input, files = []) {
    validateTx(input, files);
    const tx: Transaction = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    changeDemo((d) => {
      d.transactions.push(tx);
      d.attachments.push(...toAtts(tx.id, files));
    });
    return tx;
  },
  async updateTransaction(id, input, files = []) {
    validateTx(input, files);
    changeDemo((d) => {
      d.transactions = d.transactions.map((t) => (t.id === id ? { ...t, ...input } : t));
      d.attachments.push(...toAtts(id, files));
    });
  },
  deleteTransaction: async (id) =>
    changeDemo((d) => {
      d.transactions = d.transactions.filter((t) => t.id !== id);
      d.attachments = d.attachments.filter((a) => a.transactionId !== id);
      for (const c of d.compound.charges) if (c.transaction_id === id) c.transaction_id = null;
    }),
  setStatus: async (id, status) => changeDemo((d) => void (d.transactions = d.transactions.map((t) => (t.id === id ? { ...t, status } : t)))),
  listAttachments: async (transactionId) => demoData().attachments.filter((a) => a.transactionId === transactionId),
  deleteAttachment: async (a) => changeDemo((d) => void (d.attachments = d.attachments.filter((x) => x.id !== a.id))),
  attachmentUrl: async (a) => (a.blob ? URL.createObjectURL(a.blob) : undefined),
  listAnnouncements: async (buildingId) =>
    demoData()
      .announcements.filter((a) => a.buildingId === buildingId)
      .sort((a, b) => b.date.localeCompare(a.date)),
  addAnnouncement: async (a) => changeDemo((d) => void d.announcements.unshift({ ...a, id: crypto.randomUUID() })),
  deleteAnnouncement: async (id) => changeDemo((d) => void (d.announcements = d.announcements.filter((a) => a.id !== id))),
  listUnits: async (buildingId) => demoData().units.filter((u) => u.buildingId === buildingId),
  saveUnits: async (units) =>
    changeDemo((d) => {
      for (const u of units) {
        const cur = d.units.find((x) => x.buildingId === u.buildingId && x.unitNumber === u.unitNumber);
        if (cur) Object.assign(cur, u);
        else d.units.push({ ...u, id: crypto.randomUUID() });
      }
    }),
  // The picture itself stands in for its storage path.
  buildingPhotoUrl: async (path) => path,
  async uploadBuildingPhoto(buildingId, file) {
    const photoPath = URL.createObjectURL(await shrinkImage(file));
    changeDemo((d) => void (d.buildings = d.buildings.map((b) => (b.id === buildingId ? { ...b, photoPath } : b))));
  },
};
