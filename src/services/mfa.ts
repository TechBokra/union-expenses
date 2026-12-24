import { supabase } from '../data/supabase';

/** The second step of signing in: a 6-digit code from an authenticator app. */

export const cleanTotp = (v: string) => v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '').slice(0, 6);

async function factors() {
  const { data, error } = await supabase!.auth.mfa.listFactors();
  if (error) throw new Error(error.message);
  return data;
}

export const hasTotp = async () => (await factors()).totp.length > 0;

export interface NewTotp {
  id: string;
  qr: string;
  secret: string;
  uri: string;
}

/** Starts linking an app. Attempts that were never finished are cleared first. */
export async function startTotp(): Promise<NewTotp> {
  const { all } = await factors();
  for (const f of all.filter((x) => x.status === 'unverified')) await supabase!.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase!.auth.mfa.enroll({ factorType: 'totp', issuer: 'ettehad', friendlyName: `app-${Date.now()}` });
  if (error) throw new Error(error.message);
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
}

/** Checks a code. Without an id, against the app that is already linked. */
export async function confirmTotp(code: string, id?: string): Promise<void> {
  const factorId = id ?? (await factors()).totp[0]?.id;
  if (!factorId) throw new Error('مفيش تطبيق أكواد مربوط بالحساب');
  const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'الكود غلط أو انتهى. اكتب الكود اللي ظاهر دلوقتي.' : error.message);
}
