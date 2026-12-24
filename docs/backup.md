# Backup and restore

## What is in Dropbox

In the app's own folder (`Apps/<app name>/`):

- `database/ettehad-<date>.sql.gz`: one file per week, the last 26 kept. It rebuilds the whole database in an empty project: every migration as applied, all data, sign-in accounts with their password hashes, and who may use what.
- `database/ettehad-<date>.files.json`: the uploaded files that belong to that copy.
- `files/`: every uploaded picture and document. New and changed files are added; files deleted from the app stay here.

Not included: open sessions and one-time codes (people sign in again, same password), the project's Auth settings (Site URL, email confirmation off), API keys, and the Dropbox link itself.

The files are not encrypted beyond what Dropbox does. Anyone who can open that folder can read them.

## Restore

Always into a **new, empty** Supabase project. The file refuses to run on a database that already has the tool's tables.

1. Create a project with the same Postgres major version (17) and copy its connection string (Connect, Session pooler).
2. `gunzip ettehad-<date>.sql.gz`, then `psql "<connection string>" -f ettehad-<date>.sql`. It must end without an error.
3. Files: download the `files` folder, then `SUPABASE_URL=... SUPABASE_SECRET_KEY=... node scripts/restore-files.mjs ettehad-<date>.files.json <folder>`, with the `.files.json` of the same date.
4. Deploy the edge functions `push` and `backup` (both without JWT verification: they check their own callers).
5. In the SQL editor, with the new project's address:
   ```sql
   update public.push_config set url = 'https://<ref>.supabase.co/functions/v1/push';
   update public.backup_config set url = 'https://<ref>.supabase.co/functions/v1/backup';
   ```
6. Auth settings: set Site URL and turn email confirmation off.
7. Put the new address and publishable key in `.env.production` and `api/keep-awake.js`, and deploy the site.
8. Link Dropbox again from `/platform`, tab «النسخ الاحتياطي».

## How it runs

`public.backup_tick()` runs every hour through `pg_cron` and calls the `backup` edge function when no good copy exists since Friday 01:00 UTC, so a failed copy is retried hourly. After 8 days without a good copy, site staff see a warning beside the building list and get a phone notification (if turned on).

Off switch: `update public.backup_config set url = null;`

A new table is included by itself. A change made directly in the database instead of through a migration is not: always use migrations.
