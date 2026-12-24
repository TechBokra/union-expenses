import { supabase } from '../data/supabase';
import { isDemo } from '../demo/mode';

// A dropped connection, a file of an older version, or something added by the browser: not a fault of the app.
const NOT_OURS = /failed to fetch|load failed|networkerror|network request failed|dynamically imported|preload|importing a module|resizeobserver|aborted|extension:\/\/|script error/i;
const seen = new Set<string>();

/** Takes out what could point to a person: addresses, emails, long numbers and codes. */
export const scrub = (s: string) =>
  s
    .replace(/https?:\/\/[^\s)]*?(\/assets\/[^\s):?#]+|(?=[\s):]|$))/g, '$1')
    .replace(/[^\s@"'(]+@[^\s@"')]+/g, '…')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '…')
    .replace(/[\d٠-٩]{6,}/g, '…');

/** The screen only. What follows it in the address can be a private code. */
export const placeOf = (path: string) => '/' + (path.split('/')[1] ?? '') + (path.split('/')[2] ? '/…' : '');

const version = () => document.querySelector('script[type=module][src]')?.getAttribute('src')?.replace(/^.*\//, '') ?? '';

/** Tells site staff that something broke. Never throws, and sends each fault once per visit. */
export function reportError(error: unknown) {
  try {
    if (isDemo || !supabase || !import.meta.env.PROD || seen.size >= 5) return;
    const e = error instanceof Error ? error : new Error(String(error ?? ''));
    const message = scrub(`${e.name}: ${e.message}`).slice(0, 300);
    if (NOT_OURS.test(`${message} ${e.stack ?? ''}`) || seen.has(message)) return;
    seen.add(message);
    void supabase
      .rpc('report_error', { p_version: version(), p_place: placeOf(location.pathname), p_message: message, p_stack: scrub(e.stack ?? '').slice(0, 2000) })
      .then(() => {}, () => {});
  } catch {
    /* reporting must never break anything itself */
  }
}

export function watchErrors() {
  window.addEventListener('error', (e) => e.error && reportError(e.error));
  window.addEventListener('unhandledrejection', (e) => e.reason instanceof Error && reportError(e.reason));
}

export interface AppError {
  id: number;
  version: string;
  place: string;
  message: string;
  stack: string;
  times: number;
  last_at: string;
}
export async function siteErrors(): Promise<AppError[]> {
  const { data, error } = await supabase!.rpc('site_errors');
  if (error) throw new Error(error.message);
  return data as AppError[];
}
export async function clearErrors() {
  const { error } = await supabase!.rpc('site_clear_errors');
  if (error) throw new Error(error.message);
}
