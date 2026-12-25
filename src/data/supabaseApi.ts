import type { SupabaseClient } from '@supabase/supabase-js';
import type { Announcement, Attachment, Building, ExpenseCategory, Transaction, Unit } from '../types';
import { shrinkImage } from '../lib/image';
import { check, fetchAll } from './fetchAll';
import { signedUrls } from './signedUrls';
import { applyFilters, attachmentType, validateTx, type Api, type TxInput } from './api';

const BUCKET = 'attachments';

/* eslint-disable @typescript-eslint/no-explicit-any */
const toTx = (r: any): Transaction => ({
  id: r.id,
  buildingId: r.building_id,
  categoryId: r.category_id,
  type: r.type,
  date: r.date,
  description: r.description,
  amount: Number(r.amount),
  status: r.status,
  unitNumber: r.unit_number ?? undefined,
  providerId: r.provider_id ?? undefined,
  createdBy: r.created_by ?? '',
  createdAt: r.created_at,
});
const fromTx = (t: TxInput) => ({
  building_id: t.buildingId,
  category_id: t.categoryId,
  type: t.type,
  date: t.date,
  description: t.description,
  amount: t.amount,
  status: t.status,
  unit_number: t.unitNumber ?? null,
  provider_id: (t.type === 'expense' && t.providerId) || null,
});
const toBuilding = (r: any): Building => ({
  id: r.id,
  name: r.name,
  address: r.address,
  unitCount: r.unit_count,
  adminContact: r.admin_contact,
  photoPath: r.photo_path ?? undefined,
  area: r.area ?? '',
  linkCode: r.link_code,
  searchable: r.searchable,
  staffHidden: r.staff_hidden,
  compoundId: r.compound_id ?? undefined,
});
const toAtt = (r: any): Attachment => ({
  id: r.id,
  transactionId: r.transaction_id,
  type: r.type,
  fileName: r.file_name,
  mime: r.mime,
  storagePath: r.storage_path,
});

const rows = <T,>(res: { data: T[] | null; error: { message: string } | null }): T[] => check(res) ?? [];

export function makeSupabaseApi(sb: SupabaseClient): Api {
  async function upload(buildingId: string, transactionId: string, files: File[]) {
    for (const f of files) {
      // From the type, not the name: storage refuses Arabic letters in a path.
      const ext = f.type === 'application/pdf' ? '.pdf' : '.jpg';
      const path = `${buildingId}/${transactionId}/${crypto.randomUUID()}${ext}`;
      check(await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type }));
      const res = await sb.from('attachments').insert({
        transaction_id: transactionId,
        type: attachmentType(f),
        file_name: f.name,
        mime: f.type || 'application/octet-stream',
        storage_path: path,
      });
      if (res.error) {
        await sb.storage.from(BUCKET).remove([path]);
        throw new Error(res.error.message);
      }
    }
  }

  return {
    mode: 'supabase',
    async getBuilding(id) {
      const r = check(await sb.from('buildings').select('id, name, address, unit_count, admin_contact, photo_path, area, link_code, searchable, staff_hidden, compound_id').eq('id', id).maybeSingle());
      return r ? toBuilding(r) : undefined;
    },
    async updateBuilding(b) {
      check(
        await sb
          .from('buildings')
          .update({ name: b.name, address: b.address, unit_count: b.unitCount, admin_contact: b.adminContact, area: b.area?.trim() ?? '', searchable: b.searchable ?? true })
          .eq('id', b.id),
      );
    },
    async listCategories() {
      return rows(await sb.from('expense_categories').select('id, key, name').order('key', { ascending: false })) as ExpenseCategory[];
    },
    async listTransactions(buildingId) {
      const all = check(await sb.rpc('building_transactions', { p_building: buildingId })) as any[];
      return applyFilters(all.map(toTx));
    },
    async addTransaction(input, files = []) {
      validateTx(input, files);
      const row = check(await sb.from('transactions').insert(fromTx(input)).select().single());
      const tx = toTx(row);
      try {
        await upload(tx.buildingId, tx.id, files);
      } catch (e) {
        // keep it atomic from the user's point of view
        await sb.from('transactions').delete().eq('id', tx.id);
        throw e;
      }
      return tx;
    },
    async addTransactions(inputs) {
      for (const x of inputs) validateTx(x, []);
      check(await sb.from('transactions').insert(inputs.map(fromTx)));
    },
    async updateTransaction(id, input, files = []) {
      validateTx(input, files);
      check(await sb.from('transactions').update(fromTx(input)).eq('id', id));
      await upload(input.buildingId, id, files);
    },
    async deleteTransaction(id) {
      const atts = rows(await sb.from('attachments').select('storage_path').eq('transaction_id', id));
      if (atts.length) await sb.storage.from(BUCKET).remove(atts.map((a: any) => a.storage_path));
      check(await sb.from('transactions').delete().eq('id', id));
    },
    async setStatus(id, status) {
      check(await sb.from('transactions').update({ status }).eq('id', id));
    },
    async listAttachments(buildingId) {
      const all = await fetchAll((from, to) =>
        sb.from('attachments').select('*, transactions!inner(building_id)').eq('transactions.building_id', buildingId).order('created_at').order('id').range(from, to),
      );
      return all.map(toAtt);
    },
    async deleteAttachment(a) {
      if (a.storagePath) await sb.storage.from(BUCKET).remove([a.storagePath]);
      check(await sb.from('attachments').delete().eq('id', a.id));
    },
    async attachmentUrl(a) {
      if (!a.storagePath) return undefined;
      return check(await sb.storage.from(BUCKET).createSignedUrl(a.storagePath, 300)).signedUrl;
    },
    async listAnnouncements(buildingId) {
      return rows(
        await sb.from('announcements').select('id, building_id, title, body, date, group_id').eq('building_id', buildingId).order('date', { ascending: false }),
      ).map((r: any): Announcement => ({ id: r.id, buildingId: r.building_id, title: r.title, body: r.body, date: r.date, groupId: r.group_id ?? undefined }));
    },
    async addAnnouncement(a) {
      check(await sb.from('announcements').insert({ building_id: a.buildingId, title: a.title, body: a.body, date: a.date, group_id: a.groupId ?? null }));
    },
    async deleteAnnouncement(id) {
      check(await sb.from('announcements').delete().eq('id', id));
    },
    async buildingPhotoUrl(path) {
      return (await signedUrls(sb, [path])).get(path);
    },
    async uploadBuildingPhoto(buildingId, file) {
      const picture = await shrinkImage(file);
      const old = (await sb.from('buildings').select('photo_path').eq('id', buildingId).maybeSingle()).data;
      const path = `${buildingId}/_photo/${crypto.randomUUID()}`;
      check(await sb.storage.from(BUCKET).upload(path, picture, { contentType: 'image/jpeg' }));
      check(await sb.from('buildings').update({ photo_path: path }).eq('id', buildingId));
      if (old?.photo_path) await sb.storage.from(BUCKET).remove([old.photo_path]);
    },
    async listUnits(buildingId) {
      return rows(await sb.from('units').select('*').eq('building_id', buildingId)).map(
        (r: any): Unit => ({ id: r.id, buildingId: r.building_id, unitNumber: r.unit_number, areaM2: Number(r.area_m2), monthlyFee: Number(r.monthly_fee) }),
      );
    },
    async saveUnits(units) {
      if (!units.length) return;
      check(
        await sb.from('units').upsert(
          units.map((u) => ({ building_id: u.buildingId, unit_number: u.unitNumber, area_m2: u.areaM2, monthly_fee: u.monthlyFee })),
          { onConflict: 'building_id,unit_number' },
        ),
      );
    },
  };
}
