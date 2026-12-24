// The format of locked backup files, shared with supabase/functions/backup and scripts/open-backup.mjs:
// "ETB1", 384 bytes (a random AES-256 key locked with RSA-OAEP), 12 bytes (iv), then the file locked with AES-GCM.
const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;

const toBase64 = (b: ArrayBuffer) => btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join(''));
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The first 8 characters of the public key's SHA-256: tells one key from another without revealing anything. */
export async function keyId(publicKey: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', fromBase64(publicKey));
  return Array.from(new Uint8Array(hash).slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A new pair: the public half goes to the server, the file with the private half stays with the site owner only. */
export async function newBackupKey(): Promise<{ publicKey: string; id: string; file: string }> {
  const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
  const publicKey = toBase64(await crypto.subtle.exportKey('spki', pair.publicKey));
  const secret = toBase64(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  return { publicKey, id: await keyId(publicKey), file: `-----BEGIN PRIVATE KEY-----\n${secret.replace(/(.{64})/g, '$1\n').trimEnd()}\n-----END PRIVATE KEY-----\n` };
}

/** The id of the key in a saved file, or an empty string when the file isn't a key. */
export async function savedKeyId(text: string): Promise<string> {
  try {
    const body = text.match(/-----BEGIN PRIVATE KEY-----([\s\S]+)-----END PRIVATE KEY-----/)![1].replace(/\s/g, '');
    const { kty, n, e } = await crypto.subtle.exportKey('jwk', await crypto.subtle.importKey('pkcs8', fromBase64(body), RSA, true, ['decrypt']));
    const open = await crypto.subtle.importKey('jwk', { kty, n, e }, RSA, true, ['encrypt']);
    return await keyId(toBase64(await crypto.subtle.exportKey('spki', open)));
  } catch {
    return '';
  }
}
