import { useEffect } from 'react';
import { invalidate, useSharedQuery } from '../data';
import { check } from '../data/fetchAll';
import { signedUrls } from '../data/signedUrls';
import { supabase } from '../data/supabase';
import { linkOrigin } from '../demo/mode';
import { useBuilding } from '../hooks';
import { shrinkImage } from '../lib/image';
import { useSession } from '../store/session';
import type { Budget, JobUpdate, MaintenancePriority, MaintenanceStatus, MaintenanceTicket, ProviderKind, ServiceContact, Transaction, TxStatus } from '../types';
import { buildingUrl } from './compounds';
import { round2 } from './reports';
import { reloadOps } from './unionOps';

/** Most pressing first. */
export const PRIORITIES: { key: MaintenancePriority; title: string; hint: string }[] = [
  { key: 'urgent', title: 'عاجل', hint: 'خطر أو ضرر بيزيد كل يوم' },
  { key: 'normal', title: 'متوسط', hint: 'محتاج يتعمل قريب' },
  { key: 'low', title: 'غير عاجل', hint: 'تحسين، أو ينفع يستنى' },
];

/** A report from a resident that no admin has decided on yet. */
export const isWaitingReport = (t: MaintenanceTicket) => !t.isJob && t.status !== 'resolved';
export const isOpenJob = (t: MaintenanceTicket) => !!t.isJob && t.status !== 'resolved';
/** Urgent work was done without asking anyone first, so the owners are told about it at their next assembly. */
export const isForAssembly = (t: MaintenanceTicket) => t.approval === 'urgent';

/** Jobs of one priority: the late and the nearest date first, then the oldest. */
export const byDue = (a: MaintenanceTicket, b: MaintenanceTicket) =>
  (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.createdAt.localeCompare(b.createdAt);

export type JobPlan = Pick<MaintenanceTicket, 'priority' | 'approval' | 'approvalNote' | 'voteId' | 'providerId'>;

/**
 * What stops the job from starting, or '' when it can. The server checks the same (0029_jobs_providers.sql).
 * A job may be written down without an approval; it is needed to start it or give it to someone.
 */
export function approvalProblem(job: JobPlan, budgets: Pick<Budget, 'year' | 'approvedOn'>[], year: number, starting = false): string {
  if (!job.approval) return job.priority !== 'urgent' && (starting || job.providerId) ? 'اختار الأول الشغل ده متوافق عليه إزاي' : '';
  if (job.approval === 'urgent') return job.priority === 'urgent' ? '' : 'الشغل اللي مش عاجل محتاج ميزانية معتمدة أو قرار من الجمعية العمومية';
  if (job.approval === 'budget') return budgets.some((b) => b.year === year && b.approvedOn) ? '' : 'مفيش ميزانية للسنة دي معتمدة من الجمعية العمومية';
  return job.voteId || job.approvalNote?.trim() ? '' : 'اختار التصويت، أو اكتب تاريخ قرار الجمعية ورقم المحضر';
}

export interface Owed {
  owed: number;
  paid: number;
}
/** What the building owes and has paid each provider, from the expenses linked to them. */
export function moneyByProvider(transactions: Transaction[]): Map<string, Owed> {
  const sums = new Map<string, Owed>();
  for (const t of transactions) {
    if (t.type !== 'expense' || !t.providerId) continue;
    const s = sums.get(t.providerId) ?? { owed: 0, paid: 0 };
    s[t.status === 'Paid' ? 'paid' : 'owed'] += t.amount;
    sums.set(t.providerId, s);
  }
  for (const s of sums.values()) Object.assign(s, { owed: round2(s.owed), paid: round2(s.paid) });
  return sums;
}

/* ---------- What happened on the jobs ---------- */
interface UpdateRow {
  id: string;
  ticket_id: string;
  provider_id: string | null;
  author_name: string;
  by_admin: boolean;
  status: MaintenanceStatus | null;
  note: string;
  amount: number | null;
  photo_path: string | null;
  created_at: string;
}
const toUpdate = (r: Omit<UpdateRow, 'ticket_id' | 'provider_id'> & Partial<UpdateRow>, ticketId: string, urls: Map<string, string>): JobUpdate => ({
  id: r.id,
  ticketId,
  providerId: r.provider_id ?? undefined,
  authorName: r.author_name,
  byAdmin: r.by_admin,
  status: r.status ?? undefined,
  note: r.note,
  amount: r.amount === null ? undefined : Number(r.amount),
  photoPath: r.photo_path ?? undefined,
  photoUrl: r.photo_path ? urls.get(r.photo_path) : undefined,
  createdAt: r.created_at,
});
const demo = () => import('../demo/queries');

/** The lines of one job, oldest first. Admins and auditors only: a provider's come with useProviderHome. */
export function useJobUpdates(ticketId: string, enabled: boolean): JobUpdate[] {
  return useSharedQuery(
    ['job-updates', ticketId, enabled],
    async () => {
      if (!enabled) return [];
      if (!supabase) return (await demo()).jobUpdates(ticketId);
      const rows = (check(await supabase.from('job_updates').select('*').eq('ticket_id', ticketId).order('created_at').order('id')) ?? []) as UpdateRow[];
      const urls = await signedUrls(supabase, rows.flatMap((r) => (r.photo_path ? [r.photo_path] : [])));
      return rows.map((r) => toUpdate(r, ticketId, urls));
    },
    [] as JobUpdate[],
  );
}

/** Adds a line to a job, and moves it on when `status` is given. The server decides who may do what. */
export async function sendJobUpdate(
  job: { id: string; buildingId: string },
  u: { note?: string; amount?: number; status?: 'in_progress' | 'review' | 'resolved'; photo?: File },
) {
  if (!supabase) (await demo()).addJobUpdate(job, u);
  else {
    const id = crypto.randomUUID();
    if (u.photo) {
      const picture = await shrinkImage(u.photo);
      check(await supabase.storage.from('attachments').upload(`${job.buildingId}/_jobs/${job.id}/${id}`, picture, { contentType: 'image/jpeg' }));
    }
    check(
      await supabase.rpc('job_update', {
        p_id: id,
        p_ticket: job.id,
        p_note: u.note?.trim() ?? '',
        p_amount: u.amount ?? null,
        p_status: u.status ?? null,
        p_photo: !!u.photo,
      }),
    );
    await reloadOps(job.buildingId);
  }
  invalidate();
}

/* ---------- The provider's own screens ---------- */
export interface ProviderJob {
  id: string;
  title: string;
  description: string;
  category: MaintenanceTicket['category'];
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  dueDate?: string;
  unitNumber?: string;
  photoUrl?: string;
  createdAt: string;
  updatedAt: string;
  updates: JobUpdate[];
}
export interface ProviderHome {
  buildingId: string;
  provider: string;
  kind: ProviderKind;
  owed: number;
  paid: number;
  money: { id: string; date: string; description: string; amount: number; status: TxStatus }[];
  contracts: { id: string; name: string; amount: number; everyMonths: number }[];
  jobs: ProviderJob[];
}

interface HomeRow {
  building_id: string;
  provider: string;
  kind: ProviderKind;
  owed: number;
  paid: number;
  money: ProviderHome['money'];
  contracts: { id: string; name: string; amount: number; every_months: number }[];
  jobs: {
    id: string;
    title: string;
    description: string;
    category: ProviderJob['category'];
    priority: MaintenancePriority;
    status: MaintenanceStatus;
    due_date: string | null;
    unit_number: string | null;
    photo_path: string | null;
    created_at: string;
    updated_at: string;
    updates: Omit<UpdateRow, 'ticket_id' | 'provider_id'>[];
  }[];
}

async function readProviderHome(): Promise<ProviderHome[]> {
  if (!supabase) return (await demo()).providerHome();
  const rows = check(await supabase.rpc('provider_home')) as HomeRow[];
  const paths = rows.flatMap((r) => r.jobs.flatMap((j) => [j.photo_path, ...j.updates.map((u) => u.photo_path)])).filter((p): p is string => !!p);
  const urls = await signedUrls(supabase, paths);
  return rows.map((r) => ({
    buildingId: r.building_id,
    provider: r.provider,
    kind: r.kind,
    owed: Number(r.owed),
    paid: Number(r.paid),
    money: r.money.map((m) => ({ ...m, amount: Number(m.amount) })),
    contracts: r.contracts.map((c) => ({ id: c.id, name: c.name, amount: Number(c.amount), everyMonths: c.every_months })),
    jobs: r.jobs.map((j) => ({
      id: j.id,
      title: j.title,
      description: j.description,
      category: j.category,
      priority: j.priority,
      status: j.status,
      dueDate: j.due_date ?? undefined,
      unitNumber: j.unit_number ?? undefined,
      photoUrl: j.photo_path ? urls.get(j.photo_path) : undefined,
      createdAt: j.created_at,
      updatedAt: j.updated_at,
      updates: j.updates.map((u) => toUpdate(u, j.id, urls)),
    })),
  }));
}

const REFRESH_MS = 60_000;

/** Jobs and money of the signed-in provider in every building they work with; null until known. */
export function useProviderHome(): ProviderHome[] | null {
  const userId = useSession((s) => s.userId);
  useEffect(() => {
    if (!supabase) return;
    const again = () => document.visibilityState === 'visible' && invalidate();
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);
  return useSharedQuery(['provider-home', userId], readProviderHome, null as ProviderHome[] | null);
}

/* ---------- Accounts of the providers ---------- */
export interface ProviderCode {
  code: string;
  providerId: string;
}

/** Codes that were made for providers and not used yet (admins only). */
export function useProviderCodes(enabled: boolean): ProviderCode[] {
  const buildingId = useSession((s) => s.buildingId);
  return useSharedQuery(
    ['provider-codes', buildingId, enabled],
    async () => {
      if (!enabled) return [];
      if (!supabase) return (await demo()).providerCodes();
      const rows = check(
        await supabase
          .from('invites')
          .select('code, provider_id')
          .eq('building_id', buildingId)
          .not('provider_id', 'is', null)
          .is('used_at', null)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false }),
      ) as { code: string; provider_id: string }[];
      return rows.map((r) => ({ code: r.code, providerId: r.provider_id }));
    },
    [] as ProviderCode[],
  );
}

export async function makeProviderCode(c: ServiceContact) {
  if (!supabase) (await demo()).addProviderCode(c.id);
  else check(await supabase.from('invites').insert({ building_id: c.buildingId, name: c.name, role: 'Contractor', provider_id: c.id }));
  invalidate();
}

/** The message that brings the provider in: the code works once, for 30 days. */
export function useCodeMessage() {
  const building = useBuilding();
  return (c: ServiceContact, code: string) => {
    const link = building?.linkCode ? buildingUrl(building.linkCode, code) : `${linkOrigin(location.origin)}/login?code=${code}`;
    return `أهلاً ${c.name}، ده كود دخولك عشان تتابع شغلك وحسابك مع عمارة «${building?.name ?? ''}»: ${code}\nافتح الرابط واعمل حساب، أو ادخل بحسابك لو عندك حساب. الكود لمرة واحدة وشغال 30 يوم: ${link}`;
  };
}

/** Ends the work with a provider: their account loses the building at once, and their jobs and payments stay with it. */
export async function endProvider(c: ServiceContact) {
  if (!supabase) (await demo()).endProvider(c);
  else {
    check(await supabase.rpc('end_provider', { p_provider: c.id }));
    await reloadOps(c.buildingId);
  }
  invalidate();
}
