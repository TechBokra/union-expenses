-- Backup files are locked with a public key; only the site owner holds the private one, so neither Dropbox nor this
-- database can open them. Plus a short list of faults that happened on people's devices, for site staff.

alter table public.backup_config add column public_key text, add column key_id text;

create or replace function public.backup_connection() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('app_key', app_key, 'refresh_token', refresh_token, 'public_key', public_key) from public.backup_config where refresh_token is not null
$$;

-- key_id: the start of the key's SHA-256, which the owner also sees in the name of their key file.
create or replace function public.site_set_backup_key(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare raw bytea;
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  begin
    raw := decode(p_key, 'base64');
  exception when others then raw := null;
  end;
  if raw is null or length(raw) not between 400 and 600 then raise exception 'المفتاح مش سليم'; end if;
  update public.backup_config set public_key = p_key, key_id = left(encode(sha256(raw), 'hex'), 8) where only_row;
  -- Every file is copied again, locked this time.
  delete from public.backup_files where true;
end $$;

create or replace function public.site_backup_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return (select jsonb_build_object('ready', c.url is not null, 'connected', c.refresh_token is not null, 'late', public.backup_is_late(), 'key_id', c.key_id,
      'last_ok', (select max(started_at) from public.backup_runs where ok),
      'runs', (select coalesce(jsonb_agg(r order by r.started_at desc), '[]') from
        (select id, started_at, finished_at, ok, db_bytes, files, error from public.backup_runs order by started_at desc limit 8) r))
    from public.backup_config c);
end $$;

-- ---------- Faults ----------
-- No person, building or address is kept: only what broke, where in the app, and how often.
create table public.app_errors (
  id bigint generated always as identity primary key,
  version text not null,
  place text not null,
  message text not null,
  stack text not null default '',
  times int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (version, place, message)
);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;

create or replace function public.report_error(p_version text, p_place text, p_message text, p_stack text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := left(coalesce(p_version, ''), 40); p text := left(coalesce(p_place, ''), 60); m text := left(coalesce(p_message, ''), 300);
begin
  if m = '' then return; end if;
  update public.app_errors set times = least(times + 1, 1000000), last_at = now() where version = v and place = p and message = m;
  if found then return; end if;
  delete from public.app_errors where last_at < now() - interval '30 days';
  -- Anyone can call this, so the list can't be used to fill the database.
  if (select count(*) >= 300 or count(*) filter (where first_at > now() - interval '1 hour') >= 40 from public.app_errors) then return; end if;
  insert into public.app_errors (version, place, message, stack) values (v, p, m, left(coalesce(p_stack, ''), 2000)) on conflict do nothing;
end $$;

create or replace function public.site_errors() returns setof public.app_errors
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query select * from public.app_errors where last_at > now() - interval '30 days' order by last_at desc limit 100;
end $$;
create or replace function public.site_clear_errors() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  delete from public.app_errors where true;
end $$;

revoke all on function public.site_set_backup_key(text), public.report_error(text, text, text, text), public.site_errors(), public.site_clear_errors() from public, anon, authenticated;
grant execute on function public.site_set_backup_key(text), public.site_errors(), public.site_clear_errors() to authenticated;
grant execute on function public.report_error(text, text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';
