# Backup and restore

## What is in Dropbox

In the app's own folder (`Apps/<app name>/`):

- `database/ettehad-<date>.sql.gz`: one file per week, the last 26 kept. It rebuilds the whole database in an empty project: every migration as applied, all data, sign-in accounts with their password hashes, and who may use what.
- `database/ettehad-<date>.files.json`: the uploaded files that belong to that copy.
- `files/`: every uploaded picture and document. New and changed files are added; files deleted from the app stay here.

Not included: open sessions and one-time codes (people sign in again, same password), the project's Auth settings (Site URL, email confirmation off), API keys, and the Dropbox link itself.

### Locked copies

From the moment site staff make a key in `/platform`, tab «النسخ الاحتياطي», every copy is locked before it leaves the server and goes to `encrypted/<key>/` in the same folder (`<key>` is the 8 letters in the key file's name; a new key starts a new folder), with `.enc` at the end of each name. The key file (`ettehad-backup-key-XXXXXXXX.pem`) is made in the browser and kept by the site owner only: the server has just the public half and can't open old copies. **Without the key file nobody can open them.** Copies made before the key stay readable until they are deleted from Dropbox.

## Restore

Always into a **new, empty** Supabase project. The file refuses to run on a database that already has the tool's tables.

1. Create a project with the same Postgres major version (17) and copy its connection string (Connect, Session pooler).
2. Locked copies first: download the `encrypted/<key>` folder, then `node scripts/open-backup.mjs ettehad-backup-key-<key>.pem <that folder> opened`. The `opened` folder has the plain files for the next steps.
3. `gunzip ettehad-<date>.sql.gz`, then `psql "<connection string>" -f ettehad-<date>.sql`. It must end without an error.
4. Files: `SUPABASE_URL=... SUPABASE_SECRET_KEY=... node scripts/restore-files.mjs ettehad-<date>.files.json <folder>`, with the `.files.json` of the same date.
5. Deploy the edge functions `push` and `backup` (both without JWT verification: they check their own callers).
6. In the SQL editor, with the new project's address:
   ```sql
   update public.push_config set url = 'https://<ref>.supabase.co/functions/v1/push';
   update public.backup_config set url = 'https://<ref>.supabase.co/functions/v1/backup';
   ```
7. Auth settings: set Site URL and turn email confirmation off.
8. Put the new address and publishable key in `.env.production` and `api/keep-awake.js`, and deploy the site.
9. Link Dropbox again from `/platform`, tab «النسخ الاحتياطي», and make a new key there.

Site staff sign in with a second step. If the phone with the authenticator app is lost and the saved setup key too, delete the person's factor in the Supabase dashboard (Authentication, Users, the person, MFA factors); the app then asks to link a new one.

## How it runs

`public.backup_tick()` runs every hour through `pg_cron` and calls the `backup` edge function when no good copy exists since Friday 01:00 UTC, so a failed copy is retried hourly. After 8 days without a good copy, site staff see a warning beside the building list and get a phone notification (if turned on).

Off switch: `update public.backup_config set url = null;`

A new table is included by itself. A change made directly in the database instead of through a migration is not: always use migrations.
