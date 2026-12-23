import { supabase } from '../data/supabase';

export type RequestKind = 'transfer' | 'suspend' | 'cancel';
export type RequestStatus = 'pending' | 'approved' | 'rejected';
export const REQUEST_LABEL: Record<RequestKind, string> = { transfer: 'نقل', suspend: 'إيقاف الحساب', cancel: 'إلغاء الحساب' };
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { pending: 'مستني الرد', approved: 'اتنفذ', rejected: 'مرفوض' };

/** What a user asked the site's staff to do with their account. An approved cancel deletes the account, so it is never seen here. */
export interface AccountRequest {
  id: string;
  kind: RequestKind;
  details: string;
  status: RequestStatus;
  answer: string;
  created_at: string;
  answered_at: string | null;
}

export async function myRequests(userId: string): Promise<AccountRequest[]> {
  const { data, error } = await supabase!
    .from('account_requests')
    .select('id, kind, details, status, answer, created_at, answered_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return data as AccountRequest[];
}

export async function sendRequest(kind: RequestKind, details: string, buildingId: string | null) {
  const { error } = await supabase!.from('account_requests').insert({ kind, details: details.trim(), building_id: buildingId });
  if (error) throw new Error(error.code === '23505' ? 'ليك طلب زي ده لسه مستني الرد.' : error.message);
}

export async function withdrawRequest(id: string) {
  const { error } = await supabase!.from('account_requests').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Answers that arrived after the user last opened their requests. */
export const newAnswers = (rows: AccountRequest[], seenAt: string) => rows.filter((r) => r.answered_at && r.answered_at > seenAt).length;
