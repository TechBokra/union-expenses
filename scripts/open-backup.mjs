// Opens the locked backup files with the owner's key file. See docs/backup.md.
//   node scripts/open-backup.mjs <ettehad-backup-key-XXXXXXXX.pem> <folder from Dropbox> <new folder for the opened files>
import { createDecipheriv, createPrivateKey, privateDecrypt, constants } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

const [keyFile, from, to] = process.argv.slice(2);
if (!keyFile || !from || !to) {
  console.error('Give the key file, the folder with the .enc files, and a new folder for the opened files.');
  process.exit(1);
}
const key = createPrivateKey(await readFile(keyFile));
let good = 0;
let failed = 0;
for (const entry of await readdir(from, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.enc')) continue;
  const path = join(entry.parentPath, entry.name);
  try {
    const data = await readFile(path);
    if (data.subarray(0, 4).toString() !== 'ETB1') throw new Error('not a locked backup file');
    const aes = privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, data.subarray(4, 388));
    const opener = createDecipheriv('aes-256-gcm', aes, data.subarray(388, 400));
    opener.setAuthTag(data.subarray(-16));
    const out = join(to, relative(from, path).slice(0, -4));
    const plain = Buffer.concat([opener.update(data.subarray(400, -16)), opener.final()]);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, plain);
    good++;
  } catch (e) {
    failed++;
    console.error(`${path}: ${e.message}`);
  }
}
console.log(`${good} files opened, ${failed} failed`);
process.exit(failed || !good ? 1 : 0);
