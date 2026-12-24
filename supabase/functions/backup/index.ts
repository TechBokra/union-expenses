// Copies the database and the uploaded files to the owner's Dropbox (an "App folder" app: it sees nothing else there).
// Called every hour by the database (public.backup_tick) with a secret, and by site staff from /platform.
const KEEP = 26; // weekly database copies
const BUDGET_MS = 100_000; // the free plan stops a function after 150 seconds
const CHUNK = 4 * 1024 * 1024;

const base = Deno.env.get('SUPABASE_URL')!;
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST',
};
const answer = (body: object, status = 200) => Response.json(body, { status, headers: cors });

/** Something the owner can fix; its text is shown on the page. */
class Told extends Error {}

/** Newer projects get a list of secret keys, older ones a single service key. */
function adminHeaders(): Record<string, string> {
  const listed = Deno.env.get('SUPABASE_SECRET_KEYS');
  const key = listed ? (JSON.parse(listed).default as string | undefined) : undefined;
  if (key) return { apikey: key };
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return { apikey: legacy, authorization: `Bearer ${legacy}` };
}

async function call(name: string, args: object = {}, headers = adminHeaders()): Promise<Response> {
  const res = await fetch(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`${name}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res;
}
async function rpc<T>(name: string, args?: object, headers?: Record<string, string>): Promise<T> {
  const text = await (await call(name, args, headers)).text();
  return (text ? JSON.parse(text) : null) as T;
}

async function token(params: Record<string, string>) {
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams(params) });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body as { access_token: string; refresh_token?: string; scope?: string };
  if (body.error === 'invalid_grant')
    throw new Told(params.code ? 'الكود غلط أو وقته خلص. افتح Dropbox من الزرار تاني وهات كود جديد.' : 'Dropbox لغى الربط. اربطه من جديد.');
  if (body.error === 'invalid_client' || body.error === 'invalid_client_id') throw new Told('الـ App key مش مظبوط. انسخه تاني من تبويب Settings.');
  throw new Error(`Dropbox token: ${res.status} ${body.error ?? ''}`);
}

async function dropboxError(what: string, res: Response): Promise<Error> {
  const text = (await res.text()).slice(0, 300);
  if (text.includes('insufficient_space')) return new Told('مساحة Dropbox خلصت. فضّي مساحة والنسخة هتتعاد لوحدها.');
  if (text.includes('missing_scope')) return new Told('تطبيق Dropbox ناقصه صلاحية. علّم على files.content.write و files.content.read في Permissions ودوس Save changes، وبعدها اربط من جديد.');
  return new Error(`Dropbox ${what}: ${res.status} ${text}`);
}

async function api<T>(access: string, path: string, body: object): Promise<T> {
  const res = await fetch(`https://api.dropboxapi.com/2/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await dropboxError(path, res);
  return (await res.json()) as T;
}

/** Dropbox's own checksum: SHA-256 over the SHA-256 of every 4 MB block. */
async function contentHash(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const blocks: Uint8Array[] = [];
  for (let i = 0; i < data.length; i += CHUNK) blocks.push(new Uint8Array(await crypto.subtle.digest('SHA-256', data.subarray(i, i + CHUNK))));
  const all = new Uint8Array(blocks.length * 32);
  blocks.forEach((b, i) => all.set(b, i * 32));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', all)), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function upload(access: string, path: string, data: Uint8Array<ArrayBuffer>) {
  // The header may hold plain ASCII only.
  const arg = JSON.stringify({ path, mode: 'overwrite', mute: true }).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: { authorization: `Bearer ${access}`, 'content-type': 'application/octet-stream', 'dropbox-api-arg': arg },
    body: data,
  });
  if (!res.ok) throw await dropboxError('upload', res);
  if ((await res.json()).content_hash !== (await contentHash(data))) throw new Error(`Dropbox upload: ${path} arrived damaged`);
}

/** Locked for the owner's key (format: src/lib/backupKey.ts; opened by scripts/open-backup.mjs). */
async function lock(publicKey: string, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const spki = Uint8Array.from(atob(publicKey), (c) => c.charCodeAt(0));
  const rsa = await crypto.subtle.importKey('spki', spki, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aes = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, data);
  return new Uint8Array(await new Blob(['ETB1', await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa, secret), iv, locked]).arrayBuffer());
}

/** As in src/lib/backupKey.ts, and in the name of the owner's key file. */
async function keyId(publicKey: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(atob(publicKey), (c) => c.charCodeAt(0)));
  return Array.from(new Uint8Array(hash).slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function backup(started: number) {
  const link = await rpc<{ app_key: string; refresh_token: string; public_key?: string | null } | null>('backup_connection');
  if (!link) throw new Told('Dropbox لسه مش مربوط.');
  const { access_token: access } = await token({ grant_type: 'refresh_token', refresh_token: link.refresh_token, client_id: link.app_key });

  // Every key has a folder of its own, so a new key never mixes with copies that only the old one opens.
  const key = link.public_key;
  const root = key ? `/encrypted/${await keyId(key)}` : '';
  const put = async (path: string, data: Uint8Array<ArrayBuffer>) => upload(access, `${root}${path}${key ? '.enc' : ''}`, key ? await lock(key, data) : data);

  const sql = await rpc<string>('backup_dump');
  const index = new TextEncoder().encode(await (await call('backup_files_index')).text());
  if (!sql.endsWith('-- end of backup\n')) throw new Error('the database copy is incomplete');
  const zipped = new Uint8Array(await new Response(new Blob([sql]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const stamp = new Date().toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '');
  // Every copy keeps its own list of files: a picture replaced later must still come back with this copy.
  await put(`/database/ettehad-${stamp}.files.json`, index);
  await put(`/database/ettehad-${stamp}.sql.gz`, zipped);

  let files = 0;
  let left = true;
  while (left && Date.now() - started < BUDGET_MS) {
    const list = await rpc<{ bucket_id: string; name: string; version: string }[]>('backup_pending_files', { p_limit: 50 });
    left = list.length > 0;
    for (const f of list) {
      if (Date.now() - started > BUDGET_MS) break;
      const res = await fetch(`${base}/storage/v1/object/${f.bucket_id}/${f.name.split('/').map(encodeURIComponent).join('/')}`, { headers: adminHeaders() });
      if (!res.ok) throw new Error(`file ${f.bucket_id}/${f.name}: ${res.status}`);
      await put(`/files/${f.bucket_id}/${f.name}`, new Uint8Array(await res.arrayBuffer()));
      await rpc('backup_file_saved', { p_bucket: f.bucket_id, p_name: f.name, p_version: f.version });
      files++;
    }
  }
  if (left) throw Object.assign(new Told('البيانات اتنسخت، ولسه فيه ملفات هتكمل في الساعة الجاية.'), { bytes: zipped.length, files });

  // Only after a good copy: drop the oldest ones beyond KEEP.
  let page = await api<{ entries: { name: string; path_lower: string }[]; has_more: boolean; cursor: string }>(access, 'files/list_folder', { path: `${root}/database` });
  const copies = page.entries;
  while (page.has_more) copies.push(...(page = await api(access, 'files/list_folder/continue', { cursor: page.cursor })).entries);
  const stampOf = (name: string) => name.match(/^ettehad-([\d-]+)\.(sql\.gz|files\.json)(\.enc)?$/)?.[1];
  const oldestKept = copies.filter((e) => /\.sql\.gz(\.enc)?$/.test(e.name)).flatMap((e) => stampOf(e.name) ?? []).sort().reverse()[KEEP - 1];
  const old = copies.filter((e) => oldestKept && (stampOf(e.name) ?? oldestKept) < oldestKept);
  for (const e of old) await api(access, 'files/delete_v2', { path: e.path_lower });
  return { bytes: zipped.length, files };
}

async function run(started: number) {
  const id = await rpc<number | null>('backup_start');
  if (id === null) return answer({ error: 'فيه نسخة شغالة دلوقتي. استنى دقيقة.' });
  try {
    const { bytes, files } = await backup(started);
    await rpc('backup_finish', { p_id: id, p_ok: true, p_bytes: bytes, p_files: files, p_error: '' });
    return answer({ ok: true });
  } catch (e) {
    console.error('backup failed', (e as Error).message);
    const { bytes = null, files = null } = e as { bytes?: number; files?: number };
    const error = e instanceof Told ? e.message : `النسخة مكملتش وهتتعاد لوحدها. (${(e as Error).message})`;
    await rpc('backup_finish', { p_id: id, p_ok: false, p_bytes: bytes, p_files: files, p_error: error });
    return answer({ error });
  }
}

async function connect(b: Record<string, string>) {
  const t = await token({ grant_type: 'authorization_code', code: b.code, code_verifier: b.verifier, client_id: b.app_key });
  if (!t.refresh_token) throw new Error('Dropbox gave no refresh token');
  const scopes = (t.scope ?? '').split(' ');
  if (!scopes.includes('files.content.write') || !scopes.includes('files.content.read'))
    throw new Told('التطبيق ناقصه صلاحية. افتح تبويب Permissions، علّم على files.content.write و files.content.read ودوس Save changes، وبعدها هات كود جديد.');
  await rpc('backup_connect', { p_app_key: b.app_key, p_refresh_token: t.refresh_token });
}

Deno.serve(async (req) => {
  const started = Date.now();
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return answer({ error: 'not allowed' }, 405);
  try {
    const secret = req.headers.get('x-backup-secret');
    const user = { apikey: req.headers.get('apikey') ?? '', authorization: req.headers.get('authorization') ?? '' };
    const allowed = secret
      ? await rpc<boolean>('backup_secret_ok', { p_secret: secret })
      : user.apikey && user.authorization && (await rpc<boolean>('is_platform_admin', {}, user).catch(() => false));
    if (allowed !== true) return answer({ error: 'not allowed' }, 401);

    const body = (await req.json().catch(() => ({}))) as Record<string, string>;
    if (body.action === 'connect') await connect(body);
    else if (body.action !== 'run') return answer({ error: 'unknown action' }, 400);
    return await run(started);
  } catch (e) {
    console.error('backup', (e as Error).message);
    return answer({ error: e instanceof Told ? e.message : 'حصل خطأ، حاول تاني.' });
  }
});
