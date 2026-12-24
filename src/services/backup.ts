import { supabase } from '../data/supabase';

export interface BackupRun {
  id: number;
  started_at: string;
  finished_at: string | null;
  ok: boolean;
  db_bytes: number | null;
  files: number | null;
  error: string;
}
export interface BackupStatus {
  /** The site's own side is switched on. */
  ready: boolean;
  /** Dropbox is linked. */
  connected: boolean;
  late: boolean;
  /** Names the key that locks the copies; null while they are not locked. */
  key_id: string | null;
  last_ok: string | null;
  runs: BackupRun[];
}

export async function backupStatus(): Promise<BackupStatus> {
  const { data, error } = await supabase!.rpc('site_backup_status');
  if (error) throw new Error(error.message);
  return data as BackupStatus;
}
/** Always false for anyone who isn't site staff. */
export const backupLate = async () => !!(await supabase!.rpc('site_backup_late')).data;

async function ask(body: Record<string, string>): Promise<void> {
  const { data, error } = await supabase!.functions.invoke('backup', { body });
  if (error) throw new Error('تعذّر الاتصال. حاول تاني بعد شوية.');
  if (data?.error) throw new Error(data.error);
}
export async function setBackupKey(publicKey: string): Promise<void> {
  const { error } = await supabase!.rpc('site_set_backup_key', { p_key: publicKey });
  if (error) throw new Error(error.message);
}
export const backupNow = () => ask({ action: 'run' });
/** Trades the code Dropbox showed for a lasting link, then makes the first copy. */
export const connectDropbox = (appKey: string, code: string, verifier: string) =>
  ask({ action: 'connect', app_key: appKey.trim(), code: code.trim(), verifier });

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** A random secret that proves the code is used by whoever asked for it, so no Dropbox app secret is needed (OAuth PKCE). */
export const newVerifier = () => base64url(crypto.getRandomValues(new Uint8Array(48)));
export async function dropboxLink(appKey: string, verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const query = new URLSearchParams({
    client_id: appKey.trim(),
    response_type: 'code',
    token_access_type: 'offline',
    code_challenge_method: 'S256',
    code_challenge: base64url(new Uint8Array(hash)),
  });
  return `https://www.dropbox.com/oauth2/authorize?${query}`;
}
