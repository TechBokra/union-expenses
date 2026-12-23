-- Forgotten passwords without email: site staff give the user a one-time code, and the user picks the new password.
-- Additive. Needs 0017 (staff log).
create table public.password_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.password_codes enable row level security;
revoke all on public.password_codes from anon, authenticated;

-- Returns a new code, valid for a day; an older one stops working. Only its hash is kept.
create or replace function public.site_password_code(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'not found'; end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'مينفعش تطلع كود لحساب من فريق الموقع'; end if;
  if exists (select 1 from public.account_blocks where user_id = p_user) then raise exception 'الحساب ده موقوف. شغّله الأول'; end if;
  insert into public.password_codes (user_id, code_hash, expires_at)
    values (p_user, encode(sha256(convert_to(c, 'UTF8')), 'hex'), now() + interval '1 day')
    on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, created_at = now();
  perform public.finish_staff_action(p_user, 'password', '', null, null);
  return c;
end $$;

-- False for any wrong email or code, without saying which. It returns instead of raising, so that a wrong try is counted.
create or replace function public.reset_password(p_email text, p_code text, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare k public.password_codes; c text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  if length(coalesce(p_password, '')) < 6 or octet_length(p_password) > 72 then raise exception 'كلمة المرور لازم تكون من 6 حروف لـ 72'; end if;
  select x.* into k from public.password_codes x join auth.users u on u.id = x.user_id
    where lower(u.email) = lower(btrim(p_email)) for update of x;
  if k.user_id is null or k.expires_at < now() or k.attempts >= 10 then return false; end if;
  if k.code_hash <> encode(sha256(convert_to(c, 'UTF8')), 'hex') then
    update public.password_codes set attempts = attempts + 1 where user_id = k.user_id;
    return false;
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = k.user_id;
  delete from auth.sessions where user_id = k.user_id;
  delete from public.password_codes where user_id = k.user_id;
  return true;
end $$;

revoke execute on function public.site_password_code(uuid) from anon, public;
grant execute on function public.site_password_code(uuid) to authenticated;
revoke execute on function public.reset_password(text, text, text) from public;
grant execute on function public.reset_password(text, text, text) to anon, authenticated;

-- Make the new functions and tables visible to the API right away.
notify pgrst, 'reload schema';
