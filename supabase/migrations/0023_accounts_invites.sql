-- Joining takes the person's own consent, codes are long and expire, and site staff need a second step to sign in.

-- ---------- Codes ----------
-- 10 characters of 32 (50 bits), without the look-alikes I, O, 0 and 1.
create or replace function public.new_invite_code() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(r.b, i) % 32 + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(10) b) r, generate_series(0, 9) i
$$;

create or replace function public.clean_code(c text) returns text
language sql immutable set search_path = '' as $$ select upper(regexp_replace(coalesce(c, ''), '[^0-9A-Za-z]', '', 'g')) $$;

alter table public.invites add column expires_at timestamptz not null default now() + interval '30 days';

create or replace function public.stamp_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := public.new_invite_code();
  new.created_by := (select auth.uid());
  new.created_at := now();
  new.expires_at := now() + interval '30 days';
  return new;
end $$;
create trigger invites_stamp before insert on public.invites
  for each row when (current_user = 'authenticated') execute function public.stamp_invite();

-- ---------- Guessing ----------
create table public.code_failures (bucket text not null, at timestamptz not null default now());
create index code_failures_idx on public.code_failures (bucket, at);
alter table public.code_failures enable row level security;
revoke all on public.code_failures from anon, authenticated;

-- The caller's address and account. Kept for an hour.
create or replace function public.code_buckets() returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    'ip:' || coalesce(h ->> 'cf-connecting-ip', btrim(split_part(h ->> 'x-forwarded-for', ',', 1)), '?'),
    'user:' || (select auth.uid())], null)
  from (select nullif(current_setting('request.headers', true), '')::jsonb h) x
$$;

create or replace function public.check_code_guessing() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.code_failures f where f.bucket = any (public.code_buckets()) and f.at > now() - interval '10 minutes'
             group by f.bucket having count(*) >= 60) then
    raise exception 'جربت أكواد غلط كتير. استنى 10 دقايق وجرّب تاني';
  end if;
end $$;

create or replace function public.note_code_failure() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.code_failures where at < now() - interval '1 hour';
  insert into public.code_failures (bucket) select unnest(public.code_buckets());
end $$;

-- ---------- Invites to a building ----------
create or replace function public.invite_info(p_code text)
returns table(building_name text, name text, unit_number text, occupant_type public.occupant_type, role public.user_role)
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.check_code_guessing();
  return query select b.name, i.name, i.unit_number, i.occupant_type, i.role
    from public.invites i join public.buildings b on b.id = i.building_id
    where i.code = public.clean_code(p_code) and i.used_at is null and i.expires_at > now();
  if not found then perform public.note_code_failure(); end if;
end $$;

create or replace function public.invite_link(p_code text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare l text;
begin
  perform public.check_code_guessing();
  select b.link_code into l from public.invites i join public.buildings b on b.id = i.building_id
    where i.code = public.clean_code(p_code) and i.used_at is null and i.expires_at > now();
  if not found then perform public.note_code_failure(); end if;
  return l;
end $$;

-- Null means a wrong, used or expired code. It is not an error, because an error would undo the count of failures.
create or replace function public.redeem_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invites; uid uuid := (select auth.uid()); u text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.check_code_guessing();
  select * into inv from public.invites where code = public.clean_code(p_code) and used_at is null and expires_at > now() for update;
  if inv.code is null then
    perform public.note_code_failure();
    return null;
  end if;
  u := nullif(btrim(coalesce(inv.unit_number, '')), '');
  insert into public.memberships as m (user_id, building_id, role, unit_number, occupant_type)
    values (uid, inv.building_id, inv.role, u, inv.occupant_type)
    on conflict (user_id, building_id) do update
      set role = case when m.role = 'UnionAdmin' then m.role else excluded.role end;
  if u is not null then
    insert into public.membership_units (user_id, building_id, unit_number, occupant_type)
      values (uid, inv.building_id, u, inv.occupant_type)
      on conflict (user_id, building_id, unit_number) do update
        set occupant_type = coalesce(excluded.occupant_type, public.membership_units.occupant_type);
  end if;
  update public.invites set used_by = uid, used_at = now() where code = inv.code;
  update public.profiles set name = inv.name where id = uid and name = '' and inv.name <> '';
  return inv.building_id;
end $$;

-- ---------- Invites to manage a compound ----------
-- Adding someone by email trusted whoever had registered that email, and told if an email has an account.
drop function public.assign_member(uuid, text, public.user_role, text);
drop function public.add_compound_admin(uuid, text);

create table public.compound_invites (
  code text primary key,
  compound_id uuid not null references public.compounds (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index compound_invites_compound_idx on public.compound_invites (compound_id);
create index compound_invites_created_by_idx on public.compound_invites (created_by);
alter table public.compound_invites enable row level security;
revoke all on public.compound_invites from anon, authenticated;

-- A new code replaces the last one. The K tells it apart from a building's code.
create or replace function public.new_compound_invite(p_compound uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text := 'K' || public.new_invite_code();
begin
  if not public.is_compound_admin(p_compound) then raise exception 'not allowed'; end if;
  perform 1 from public.compounds where id = p_compound for update;
  if (select count(*) from public.compound_admins where compound_id = p_compound) >= 2 then
    raise exception 'لا يمكن أن يكون للكمبوند أكثر من مديرين اثنين';
  end if;
  delete from public.compound_invites where compound_id = p_compound;
  insert into public.compound_invites (code, compound_id, created_by) values (c, p_compound, (select auth.uid()));
  return c;
end $$;

create or replace function public.compound_invite_info(p_code text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare n text;
begin
  perform public.check_code_guessing();
  select c.name into n from public.compound_invites i join public.compounds c on c.id = i.compound_id
    where i.code = public.clean_code(p_code) and i.expires_at > now();
  if not found then perform public.note_code_failure(); end if;
  return n;
end $$;

create or replace function public.redeem_compound_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare k uuid; uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.check_code_guessing();
  select i.compound_id into k from public.compound_invites i where i.code = public.clean_code(p_code) and i.expires_at > now();
  if k is null then
    perform public.note_code_failure();
    return null;
  end if;
  perform 1 from public.compounds where id = k for update;
  if (select count(*) from public.compound_admins where compound_id = k and user_id <> uid) >= 2 then
    raise exception 'لا يمكن أن يكون للكمبوند أكثر من مديرين اثنين';
  end if;
  delete from public.compound_invites where code = public.clean_code(p_code);
  -- Someone else used the code while this call waited.
  if not found then return null; end if;
  insert into public.compound_admins (compound_id, user_id) values (k, uid) on conflict do nothing;
  return k;
end $$;

-- ---------- Site staff: password and a code from an authenticator app ----------
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
    and exists (select 1 from public.platform_admins where user_id = (select auth.uid()))
$$;

-- What stands between this person and the staff area: none (not staff), enroll, verify or ok.
create or replace function public.staff_access() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.platform_admins where user_id = (select auth.uid())) then 'none'
    when public.is_platform_admin() then 'ok'
    when exists (select 1 from auth.mfa_factors where user_id = (select auth.uid()) and status = 'verified') then 'verify'
    else 'enroll' end
$$;

-- Only a yes or no, so staff see the warning before their second step too.
create or replace function public.site_backup_late() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid())) and public.backup_is_late()
$$;

-- ---------- Passwords ----------
create or replace function public.reset_password(p_email text, p_code text, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare k public.password_codes; c text := public.clean_code(p_code);
begin
  if length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 then raise exception 'كلمة المرور لازم تكون من 8 حروف لـ 72'; end if;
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

-- ---------- Rights ----------
-- new_invite_code() stays open to signed-in people: it is the default of invites.code.
revoke all on function public.clean_code(text), public.stamp_invite(), public.code_buckets(),
  public.check_code_guessing(), public.note_code_failure() from public, anon, authenticated;
revoke all on function public.new_compound_invite(uuid), public.redeem_compound_invite(text), public.staff_access() from public, anon;
grant execute on function public.new_compound_invite(uuid), public.redeem_compound_invite(text), public.staff_access() to authenticated;
revoke all on function public.compound_invite_info(text) from public;
grant execute on function public.compound_invite_info(text) to anon, authenticated;

-- ---------- The log also tells the fund, the item and the supplier ----------
create or replace function public.field_label(c text) returns text language sql immutable set search_path = '' as $$
  select coalesce((jsonb_build_object('amount', 'المبلغ', 'date', 'التاريخ', 'description', 'الوصف', 'status', 'الحالة', 'type', 'النوع',
    'unit_number', 'الوحدة', 'monthly_fee', 'الاشتراك', 'area_m2', 'المساحة', 'role', 'الدور', 'is_auditor', 'مراجع حسابات', 'name', 'الاسم',
    'address', 'العنوان', 'unit_count', 'عدد الوحدات', 'admin_contact', 'رقم الإدارة', 'searchable', 'الظهور في البحث', 'billing_start', 'بداية الحساب',
    'finance_config', 'الأرصدة وقنوات السداد', 'owner_fee', 'اشتراك المالك', 'residency_opening_arrears', 'متأخرات سابقة على الساكن',
    'owner_opening_arrears', 'متأخرات سابقة على المالك', 'total_amount', 'الإجمالي', 'per_unit', 'نصيب الوحدات', 'title', 'العنوان',
    'receipt_number', 'رقم الإيصال', 'reference_code', 'رقم التحويل', 'vault', 'مكان الفلوس', 'payment_method', 'طريقة الدفع',
    'contractor_name', 'الفني', 'rejection_reason', 'سبب الرفض', 'estimated_cost', 'التكلفة المتوقعة', 'fund', 'الصندوق',
    'item', 'البند', 'supplier', 'المورّد', 'recurring_month', 'شهر المصروف المتكرر') ->> c), c)
$$;

create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; r jsonb; b uuid; c text; parts text[] := '{}'; target text; i int;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_table_name = 'transactions' then
    o := o || jsonb_build_object('fund', (select e.name from public.expense_categories e where e.id = (o ->> 'category_id')::uuid));
    n := n || jsonb_build_object('fund', (select e.name from public.expense_categories e where e.id = (n ->> 'category_id')::uuid));
  end if;
  r := coalesce(n, o);
  b := coalesce(r ->> 'building_id', case when tg_table_name = 'buildings' then r ->> 'id' end)::uuid;
  -- The building itself is going away, and its log with it.
  if b is null or not exists (select 1 from public.buildings where id = b) then return null; end if;
  for i in 2 .. tg_nargs - 1 loop
    c := tg_argv[i];
    if tg_op = 'UPDATE' then
      if o -> c is distinct from n -> c then
        parts := parts || case when jsonb_typeof(coalesce(nullif(n -> c, 'null'), o -> c)) = 'object' then public.field_label(c) || ': اتغيّرت'
          else public.field_label(c) || ': ' || coalesce(left(public.value_label(o ->> c), 120), 'فاضي') || ' ← ' || coalesce(left(public.value_label(n ->> c), 120), 'فاضي') end;
      end if;
    elsif jsonb_typeof(r -> c) not in ('null', 'object') then
      parts := parts || (public.field_label(c) || ': ' || left(public.value_label(r ->> c), 120));
    end if;
  end loop;
  if tg_op = 'UPDATE' and cardinality(parts) = 0 then return null; end if;
  target := case when tg_table_name = 'memberships' then coalesce((select p.name from public.profiles p where p.id = (r ->> 'user_id')::uuid), 'عضو')
    else coalesce(r ->> tg_argv[1], '') end;
  insert into public.audit_logs (building_id, actor_id, actor_name, actor_role, action, target, details, by_server)
    values (b, (select auth.uid()), public.actor_name(b), public.actor_role(b),
      case tg_op when 'INSERT' then 'إضافة ' when 'UPDATE' then 'تعديل ' else 'حذف ' end || tg_argv[0],
      left(target, 300), left(array_to_string(parts, ' · '), 2000), true);
  return null;
end $$;

drop trigger transactions_log on public.transactions;
create trigger transactions_log after update or delete on public.transactions for each row
  execute function public.log_change('معاملة مالية', 'description', 'amount', 'date', 'description', 'type', 'fund', 'status', 'unit_number');
drop trigger tx_meta_log on public.tx_meta;
create trigger tx_meta_log after update on public.tx_meta for each row
  execute function public.log_change('بيانات سداد', 'receipt_number', 'payment_method', 'vault', 'receipt_number', 'reference_code', 'item', 'supplier', 'recurring_month');
