-- Weekly backup to the owner's Dropbox: the "backup" edge function uploads one SQL file that rebuilds the database
-- (tables, rules, data, sign-in accounts) plus a copy of every uploaded file. How to restore: docs/backup.md.
-- Nothing runs until backup_config.url is set and site staff connect Dropbox from /platform (clearing url turns it off).
create extension if not exists pg_cron;

create table public.backup_config (
  only_row boolean primary key default true check (only_row),
  url text,
  secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  app_key text,
  refresh_token text,
  connected_at timestamptz,
  alerted_at timestamptz
);
insert into public.backup_config default values;

create table public.backup_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean not null default false,
  db_bytes bigint,
  files int,
  error text not null default ''
);
create index backup_runs_started_idx on public.backup_runs (started_at desc);

-- Which version of each uploaded file Dropbox already has.
create table public.backup_files (
  bucket_id text not null,
  name text not null,
  version text not null,
  primary key (bucket_id, name)
);
alter table public.backup_config enable row level security;
alter table public.backup_runs enable row level security;
alter table public.backup_files enable row level security;
revoke all on public.backup_config, public.backup_runs, public.backup_files from anon, authenticated;

-- ---------- 1) The backup file ----------
-- "stable" gives every table in it the same moment in time.
create or replace function public.backup_dump() returns text
language plpgsql stable security definer set search_path = '' set timezone = 'UTC' as $$
declare
  parts text[] := '{}';
  chunks text[];
  t record;
  cols text;
  part text;
begin
  parts := parts || format($f$-- Backup of the occupants' union tool, %s UTC. Holds private data and password hashes: keep it private.
-- Restore into a NEW, EMPTY Supabase project only: psql "<connection string>" -f this-file.sql   (see docs/backup.md)
\set ON_ERROR_STOP on
do $guard$ begin
  if to_regclass('public.buildings') is not null then raise exception 'This database is not empty. Restore into a new project.'; end if;
end $guard$;
$f$, now());

  -- Tables, functions and rules: every migration as it was applied.
  select parts || coalesce(array_agg(format(E'-- migration %s %s\n%s\n;\n', m.version, m.name, array_to_string(m.statements, E'\n;\n')) order by m.version), '{}')
    into parts from supabase_migrations.schema_migrations m;

  select string_agg(format('public.%I', c.relname), ', ') into part from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('backup_config', 'backup_runs', 'backup_files');
  parts := parts || format(E'begin;\nset local session_replication_role = replica;\ntruncate %s;\n', part);

  -- Sessions and one-time codes are left out: people sign in again after a restore, with the same password.
  for t in
    select c.oid, n.nspname, c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and ((n.nspname = 'public' and c.relname not in ('backup_config', 'backup_runs', 'backup_files'))
      or (n.nspname = 'auth' and c.relname in ('users', 'identities', 'mfa_factors'))
      or (n.nspname = 'storage' and c.relname = 'buckets')
      or (n.nspname = 'supabase_migrations' and c.relname = 'schema_migrations'))
    order by n.nspname, c.relname
  loop
    select string_agg(format('%I', a.attname), ', ' order by a.attnum) into cols from pg_catalog.pg_attribute a
      where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    execute format('select array_agg(rows order by g) from (select g, json_agg(r)::text as rows from
        (select (row_number() over () - 1) / 1000 as g, r from (select %s from %I.%I) r) x group by g) y', cols, t.nspname, t.relname) into chunks;
    if t.nspname = 'supabase_migrations' then
      parts := parts || E'create schema if not exists supabase_migrations;\ncreate table if not exists supabase_migrations.schema_migrations (version text primary key);\n'::text;
      select parts || array_agg(format(E'alter table supabase_migrations.schema_migrations add column if not exists %I %s;\n', a.attname,
          pg_catalog.format_type(a.atttypid, a.atttypmod)) order by a.attnum) into parts
        from pg_catalog.pg_attribute a where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped;
    end if;
    foreach part in array coalesce(chunks, '{}') loop
      parts := parts || format(E'insert into %1$I.%2$I (%3$s) overriding system value select %3$s from json_populate_recordset(null::%1$I.%2$I, %4$L)%5$s;\n',
        t.nspname, t.relname, cols, part, case when t.nspname in ('storage', 'supabase_migrations') then ' on conflict do nothing' else '' end);
    end loop;
  end loop;

  select parts || coalesce(array_agg(format(E'select setval(%L, %s);\n', format('%I.%I', s.schemaname, s.sequencename), s.last_value)), '{}') into parts
    from pg_catalog.pg_sequences s where s.schemaname = 'public' and s.last_value is not null and s.sequencename not like 'backup\_%';
  -- The address belongs to the old project; docs/backup.md says how to set the new one.
  parts := parts || E'update public.push_config set url = null;\ncommit;\n'::text;

  -- Who may use what, exactly as it is now: a new project's defaults can be wider or narrower.
  parts := parts || E'begin;\nrevoke all on all tables in schema public from anon, authenticated, service_role;\nrevoke all on all sequences in schema public from anon, authenticated, service_role;\nrevoke all on all functions in schema public from public, anon, authenticated, service_role;\n'::text;
  select parts || coalesce(array_agg(g.line order by g.line), '{}') into parts from (
    select format(E'grant %s on %s public.%I to %I;\n', a.privilege_type, case c.relkind when 'S' then 'sequence' else 'table' end, c.relname, r.rolname) as line
      from pg_catalog.pg_class c cross join lateral pg_catalog.aclexplode(c.relacl) a join pg_catalog.pg_roles r on r.oid = a.grantee
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'S') and r.rolname in ('anon', 'authenticated', 'service_role')
    union all
    select format(E'grant %s (%I) on public.%I to %I;\n', a.privilege_type, col.attname, c.relname, r.rolname)
      from pg_catalog.pg_class c join pg_catalog.pg_attribute col on col.attrelid = c.oid cross join lateral pg_catalog.aclexplode(col.attacl) a
      join pg_catalog.pg_roles r on r.oid = a.grantee
      where c.relnamespace = 'public'::regnamespace and not col.attisdropped and r.rolname in ('anon', 'authenticated', 'service_role')
    union all
    select format(E'grant execute on function %s to %s;\n', format('public.%I(%s)', p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)), coalesce(quote_ident(r.rolname), 'public'))
      from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
      left join pg_catalog.pg_roles r on r.oid = a.grantee
      where p.pronamespace = 'public'::regnamespace and (a.grantee = 0 or r.rolname in ('anon', 'authenticated', 'service_role'))
  ) g;
  return array_to_string(parts || E'commit;\nnotify pgrst, ''reload schema'';\n-- end of backup\n'::text, '');
end $$;

-- ---------- 2) For the edge function only ----------
create or replace function public.backup_secret_ok(p_secret text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.backup_config where secret = p_secret)
$$;
create or replace function public.backup_connection() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('app_key', app_key, 'refresh_token', refresh_token) from public.backup_config where refresh_token is not null
$$;
-- Another Dropbox account starts empty, so every file is copied again.
create or replace function public.backup_connect(p_app_key text, p_refresh_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.backup_config set app_key = p_app_key, refresh_token = p_refresh_token, connected_at = now(), alerted_at = null where only_row;
  delete from public.backup_files where true;
end $$;
-- Null while another run is still going.
create or replace function public.backup_start() returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  perform 1 from public.backup_config for update;
  if exists (select 1 from public.backup_runs where finished_at is null and started_at > now() - interval '5 minutes') then return null; end if;
  delete from public.backup_runs where started_at < now() - interval '200 days';
  insert into public.backup_runs default values returning id into v;
  return v;
end $$;
create or replace function public.backup_finish(p_id bigint, p_ok boolean, p_bytes bigint, p_files int, p_error text) returns void
language sql security definer set search_path = '' as $$
  update public.backup_runs set finished_at = now(), ok = p_ok, db_bytes = p_bytes, files = p_files, error = left(p_error, 500) where id = p_id
$$;
create or replace function public.backup_pending_files(p_limit int) returns table (bucket_id text, name text, version text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name, coalesce(o.version, o.updated_at::text, '') from storage.objects o
    where not exists (select 1 from public.backup_files f
      where f.bucket_id = o.bucket_id and f.name = o.name and f.version = coalesce(o.version, o.updated_at::text, ''))
    order by o.created_at limit p_limit
$$;
create or replace function public.backup_file_saved(p_bucket text, p_name text, p_version text) returns void
language sql security definer set search_path = '' as $$
  insert into public.backup_files values (p_bucket, p_name, p_version) on conflict (bucket_id, name) do update set version = excluded.version
$$;
-- What scripts/restore-files.mjs needs to put the files back.
create or replace function public.backup_files_index() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'name', name, 'type', metadata ->> 'mimetype', 'cache', metadata ->> 'cacheControl') order by bucket_id, name), '[]')
    from storage.objects
$$;

-- ---------- 3) Schedule ----------
-- Late: a week and a day without a good copy.
create or replace function public.backup_is_late() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.backup_config c where c.refresh_token is not null
    and greatest(c.connected_at, (select max(r.started_at) from public.backup_runs r where r.ok)) < now() - interval '8 days')
$$;
-- Runs every hour. A copy is due from Friday 01:00 UTC; a failed one is tried again the next hour.
create or replace function public.backup_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.backup_config;
  due timestamptz := date_trunc('week', now() - interval '4 days 1 hour', 'UTC') + interval '4 days 1 hour';
begin
  select * into c from public.backup_config;
  if c.url is null or c.refresh_token is null then return; end if;
  if public.backup_is_late() and coalesce(c.alerted_at < now() - interval '1 day', true) then
    update public.backup_config set alerted_at = now() where only_row;
    perform public.call_push('{"test": "staff:backup-late"}');
  end if;
  if not exists (select 1 from public.backup_runs where ok and started_at >= due) then
    perform net.http_post(url := c.url, body := '{"action": "run"}'::jsonb,
      headers := jsonb_build_object('content-type', 'application/json', 'x-backup-secret', c.secret), timeout_milliseconds := 150000);
  end if;
end $$;
select cron.schedule('weekly-backup', '20 * * * *', 'select public.backup_tick()');

-- ---------- 4) For site staff ----------
create or replace function public.site_backup_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return (select jsonb_build_object('ready', c.url is not null, 'connected', c.refresh_token is not null, 'late', public.backup_is_late(),
      'last_ok', (select max(started_at) from public.backup_runs where ok),
      'runs', (select coalesce(jsonb_agg(r order by r.started_at desc), '[]') from
        (select id, started_at, finished_at, ok, db_bytes, files, error from public.backup_runs order by started_at desc limit 8) r))
    from public.backup_config c);
end $$;
-- False for everyone who isn't staff.
create or replace function public.site_backup_late() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() and public.backup_is_late()
$$;

-- As in 0020, plus the "backup is late" message to the phones of site staff.
create or replace function public.push_job(p_secret text, p_ids uuid[], p_test text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('public', c.vapid_public, 'private', c.vapid_private, 'messages', coalesce((
    select jsonb_agg(m) from (
      select s.endpoint, s.p256dh, s.auth, n.title, b.name || case when n.body = '' then '' else E'\n' || left(n.body, 400) end as body,
        coalesce(nullif(n.link, ''), case when n.unit_number is null then '/notifications' else '/' end) || case when n.link like '%?%' then '&b=' else '?b=' end || n.building_id as url, n.id as tag
      from public.notifications n
      join public.buildings b on b.id = n.building_id
      join public.memberships m on m.building_id = n.building_id
      join public.push_subscriptions s on s.user_id = m.user_id
      where n.id = any (p_ids) and m.user_id is distinct from n.actor_id
        and not exists (select 1 from public.account_blocks k where k.user_id = m.user_id)
        and case when n.for_admins then m.role = 'UnionAdmin'
          when n.unit_number is null then true
          else exists (select 1 from public.membership_units x where x.user_id = m.user_id and x.building_id = n.building_id and x.unit_number = n.unit_number) end
      union all
      select s.endpoint, s.p256dh, s.auth, 'الإشعارات شغالة', 'هيوصلك هنا الجديد في عمارتك.', '/', null
      from public.push_subscriptions s where s.endpoint = p_test
      union all
      select s.endpoint, s.p256dh, s.auth, 'النسخ الاحتياطي متأخر', 'بقاله أكتر من أسبوع من غير نسخة سليمة. افتح إدارة الموقع وشوف السبب.', '/platform?tab=backup', null
      from public.push_subscriptions s join public.platform_admins a on a.user_id = s.user_id where p_test = 'staff:backup-late'
    ) m), '[]'))
  from public.push_config c where c.secret = p_secret
$$;

revoke execute on function public.backup_dump(), public.backup_secret_ok(text), public.backup_connection(), public.backup_connect(text, text), public.backup_start(),
  public.backup_finish(bigint, boolean, bigint, int, text), public.backup_pending_files(int), public.backup_file_saved(text, text, text), public.backup_files_index(),
  public.backup_is_late(), public.backup_tick(), public.site_backup_status(), public.site_backup_late() from anon, authenticated, public;
grant execute on function public.backup_dump(), public.backup_secret_ok(text), public.backup_connection(), public.backup_connect(text, text), public.backup_start(),
  public.backup_finish(bigint, boolean, bigint, int, text), public.backup_pending_files(int), public.backup_file_saved(text, text, text), public.backup_files_index() to service_role;
grant execute on function public.site_backup_status(), public.site_backup_late() to authenticated;
notify pgrst, 'reload schema';
