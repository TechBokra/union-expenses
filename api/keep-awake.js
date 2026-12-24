// Supabase pauses a free project that gets too few requests in a week. vercel.json calls this a few times a day
// to read one public row, like a visitor opening the home page. The address and key are the public ones in .env.production.
const URL = 'https://kgreugzekrewewnfdlme.supabase.co/rest/v1/site_content?select=key&limit=1';
const KEY = 'sb_publishable_3ruyaa1QzFtQLyvk0Y_DRQ_VqrUwOko';

export async function GET() {
  const res = await fetch(URL, { headers: { apikey: KEY }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return Response.json({ awake: !!res?.ok }, { status: res?.ok ? 200 : 502 });
}
