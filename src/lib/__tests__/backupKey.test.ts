import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { newBackupKey, savedKeyId } from '../backupKey';

it('a saved key is recognised, and opens what was locked for it', async () => {
  const key = await newBackupKey();
  expect(await savedKeyId(key.file)).toBe(key.id);
  expect(await savedKeyId('something else')).toBe('');

  // The edge function's own code, so the three places can't drift apart.
  const source = readFileSync('supabase/functions/backup/index.ts', 'utf8').match(/async function lock\([\s\S]+?\n}\n/)![0];
  const js = source.replace(/: Promise<[^{]+> {/, ' {').replace('(publicKey: string, data: Uint8Array<ArrayBuffer>)', '(publicKey, data)');
  const lock = new Function(`${js}; return lock;`)() as (k: string, d: Uint8Array) => Promise<Uint8Array>;

  const dir = mkdtempSync(join(tmpdir(), 'backup-'));
  writeFileSync(join(dir, 'key.pem'), key.file);
  writeFileSync(join(dir, 'a.txt.enc'), await lock(key.publicKey, new TextEncoder().encode('حساب العمارة')));
  execFileSync('node', ['scripts/open-backup.mjs', join(dir, 'key.pem'), dir, join(dir, 'out')]);
  expect(readFileSync(join(dir, 'out/a.txt'), 'utf8')).toBe('حساب العمارة');
});
