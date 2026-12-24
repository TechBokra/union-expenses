import type { SupabaseClient } from '@supabase/supabase-js';

const BUCKET = 'attachments';
const LIFE_S = 3600;
/** Asked for again a little before they end, so a page left open never shows a dead one. */
const KEEP_MS = 50 * 60_000;
const known = new Map<string, { url: string; at: number }>();

/**
 * Links to stored pictures, by path. The same link is handed out while it lasts: a new one on every refresh
 * would make the phone download the same picture again.
 */
export async function signedUrls(sb: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const missing = [...new Set(paths)].filter((p) => now - (known.get(p)?.at ?? 0) > KEEP_MS);
  if (missing.length) {
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(missing, LIFE_S);
    for (const s of data ?? []) if (s.path && s.signedUrl) known.set(s.path, { url: s.signedUrl, at: now });
  }
  return new Map(paths.flatMap((p) => (known.has(p) ? [[p, known.get(p)!.url] as const] : [])));
}

export const clearSignedUrls = () => known.clear();
