import { createClient } from '@supabase/supabase-js';
import { isDemo } from '../demo/mode';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** Fired when the server refuses a request because the site's staff suspended or deleted this account. */
export const ACCOUNT_BLOCKED = 'account-blocked';

const watchedFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  if (res.status === 403 && (await res.clone().text()).includes('ACCOUNT_BLOCKED')) window.dispatchEvent(new Event(ACCOUNT_BLOCKED));
  return res;
};

/** null in the demo (see demo/mode.ts), which never talks to the server. */
export const supabase = url && key && !isDemo ? createClient(url, key, { global: { fetch: watchedFetch } }) : null;
