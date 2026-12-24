// Puts the uploaded files of a backup into a new Supabase project. See docs/backup.md.
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SECRET_KEY=... node scripts/restore-files.mjs <ettehad-DATE.files.json> <the "files" folder from Dropbox>
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const { SUPABASE_URL, SUPABASE_SECRET_KEY: key } = process.env;
const [list, folder] = process.argv.slice(2);
if (!SUPABASE_URL || !key || !list || !folder) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY, and give the copy\'s .files.json and the "files" folder.');
  process.exit(1);
}
const auth = key.startsWith('sb_') ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` };

let failed = 0;
const index = JSON.parse(await readFile(list, 'utf8'));
for (const { bucket, name, type, cache } of index) {
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${name.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: { ...auth, 'content-type': type ?? 'application/octet-stream', 'cache-control': cache ?? 'max-age=3600', 'x-upsert': 'true' },
      body: await readFile(join(folder, bucket, name)),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  } catch (e) {
    failed++;
    console.error(`${bucket}/${name}: ${e.message}`);
  }
}
console.log(`${index.length - failed} of ${index.length} files restored`);
process.exit(failed ? 1 : 0);
