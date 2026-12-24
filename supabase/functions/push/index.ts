// Sends notifications to phones. Called by the database only (public.call_push), which proves itself with a secret.
// The keys that sign the messages are made here on the first call and kept in the database.
import * as webpush from 'npm:web-push@4.0.0';

interface Message {
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string;
  body: string;
  url: string;
  tag: string | null;
}
interface Job {
  public: string | null;
  private: string | null;
  messages: Message[];
}

const SITE = 'https://union-expenses.vercel.app';
const THREE_DAYS = 3 * 24 * 60 * 60;
const AT_ONCE = 20;

/** Newer projects get a list of secret keys, older ones a single service key. */
function apiHeaders(): Record<string, string> {
  const listed = Deno.env.get('SUPABASE_SECRET_KEYS');
  const key = listed ? (JSON.parse(listed).default as string | undefined) : undefined;
  if (key) return { apikey: key };
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return { apikey: legacy, authorization: `Bearer ${legacy}` };
}

async function rpc<T>(name: string, args: object): Promise<T> {
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...apiHeaders(), 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

Deno.serve(async (req) => {
  const secret = req.headers.get('x-push-secret');
  if (req.method !== 'POST' || !secret) return new Response('not allowed', { status: 401 });
  const { ids = [], test = null } = (await req.json().catch(() => ({}))) as { ids?: string[]; test?: string | null };

  const load = () => rpc<Job | null>('push_job', { p_secret: secret, p_ids: ids, p_test: test });
  let job = await load();
  if (!job) return new Response('not allowed', { status: 401 });
  if (!job.public) {
    const made = webpush.generateVAPIDKeys();
    await rpc('push_save_keys', { p_secret: secret, p_public: made.publicKey, p_private: made.privateKey });
    job = (await load())!; // another call may have saved its keys first
  }

  const vapidDetails = { subject: SITE, publicKey: job.public!, privateKey: job.private! };
  const gone: string[] = [];
  let sent = 0;
  const send = async (m: Message) => {
    try {
      await webpush.sendNotification(
        { endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
        JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.tag }),
        { vapidDetails, TTL: THREE_DAYS, urgency: 'high', timeout: 10_000 },
      );
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) gone.push(m.endpoint);
      else console.error('push failed', new URL(m.endpoint).host, status ?? (e as Error).message);
    }
  };
  for (let i = 0; i < job.messages.length; i += AT_ONCE) await Promise.all(job.messages.slice(i, i + AT_ONCE).map(send));
  if (gone.length) await rpc('push_forget', { p_secret: secret, p_endpoints: gone });
  return Response.json({ sent, gone: gone.length, failed: job.messages.length - sent - gone.length });
});
