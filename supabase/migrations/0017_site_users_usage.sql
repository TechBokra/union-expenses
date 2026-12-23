-- Site staff (platform_admins): manage users (move, suspend, cancel) with the users' own requests, add/edit/delete
-- buildings and compounds, delete handled feedback, and a usage statement.
-- Staff now see users' names, emails and units. They still can't read a building's accounts or payments.
-- Additive: the app version that was live before this migration keeps working on top of it.

-- ---------- 1) Suspended accounts ----------
create table public.account_blocks (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.account_blocks enable row level security;
revoke all on public.account_blocks from anon, authenticated;

-- True for a suspended account, and for a deleted one whose last sign-in has not expired yet.
create or replace function public.is_blocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    not exists (select 1 from public.profiles where id = (select auth.uid()))
    or exists (select 1 from public.account_blocks where user_id = (select auth.uid())))
$$;

-- The API runs this before every request, so a suspended account loses access at once, even with a sign-in
-- that has not expired yet. Files go through storage, which has its own check below.
create or replace function public.check_account() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.is_blocked() then
    raise sqlstate 'PT403' using message = 'ACCOUNT_BLOCKED';
  end if;
end $$;
revoke execute on function public.is_blocked(), public.check_account() from public;
grant execute on function public.is_blocked(), public.check_account() to anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.check_account(), public.is_blocked() to service_role;
  end if;
end $$;
alter role authenticator set pgrst.db_pre_request = 'public.check_account';
notify pgrst, 'reload config';

create policy "blocked accounts reach no files" on storage.objects as restrictive for all to authenticated
  using (not (select public.is_blocked())) with check (not (select public.is_blocked()));

-- ---------- 2) Requests from users, and a log of what staff did ----------
create table public.account_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  building_id uuid references public.buildings (id) on delete set null,
  kind text not null check (kind in ('transfer', 'suspend', 'cancel')),
  details text not null default '' check (length(details) <= 1000 and (kind <> 'transfer' or btrim(details) <> '')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  answer text not null default '' check (length(answer) <= 500),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create unique index account_requests_one_pending on public.account_requests (user_id, kind) where status = 'pending';
create index account_requests_building_idx on public.account_requests (building_id);
create index account_requests_status_idx on public.account_requests (status, created_at);
alter table public.account_requests enable row level security;
create policy "read own requests" on public.account_requests for select to authenticated using (user_id = (select auth.uid()));
create policy "send own request" on public.account_requests for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending' and answer = '' and answered_at is null
    and (building_id is null or public.is_member_of(building_id)));
create policy "withdraw own request" on public.account_requests for delete to authenticated
  using (user_id = (select auth.uid()) and status = 'pending');
revoke all on public.account_requests from anon, authenticated;
grant select, delete on public.account_requests to authenticated;
grant insert (kind, details, building_id) on public.account_requests to authenticated;

create table public.staff_log (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null,
  action text not null,
  detail text not null default '',
  staff_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index staff_log_user_idx on public.staff_log (user_id, created_at desc);
create index staff_log_staff_idx on public.staff_log (staff_id);
alter table public.staff_log enable row level security;
revoke all on public.staff_log from anon, authenticated;

-- Internal: closes the request (if the action answers one) and writes the log.
create or replace function public.finish_staff_action(p_user uuid, p_action text, p_detail text, p_request uuid, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_request is not null then
    update public.account_requests set status = 'approved', answered_at = now()
      where id = p_request and user_id = p_user and kind = p_kind and status = 'pending';
    if not found then raise exception 'الطلب ده اترد عليه قبل كده أو اتسحب'; end if;
  end if;
  insert into public.staff_log (user_id, action, detail, staff_id) values (p_user, p_action, left(coalesce(p_detail, ''), 500), (select auth.uid()));
end $$;
revoke execute on function public.finish_staff_action(uuid, text, text, uuid, text) from anon, authenticated, public;

-- ---------- 3) Managing users ----------
create or replace function public.site_users(p_q text default '')
returns table (id uuid, name text, email text, created_at timestamptz, last_seen timestamptz, state text, is_staff boolean,
  places jsonb, compounds jsonb, log jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare q text := public.ar_norm(p_q);
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select u.id, coalesce(p.name, ''), coalesce(u.email::text, ''), u.created_at, u.last_sign_in_at, case when k.user_id is null then 'active' else 'suspended' end,
      exists (select 1 from public.platform_admins a where a.user_id = u.id),
      coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'role', m.role, 'occupant', m.occupant_type,
          'units', coalesce((select jsonb_agg(x.unit_number order by x.created_at, x.unit_number) from public.membership_units x
            where x.user_id = u.id and x.building_id = b.id), '[]')) order by b.name)
        from public.memberships m join public.buildings b on b.id = m.building_id where m.user_id = u.id), '[]'),
      coalesce((select jsonb_agg(c.name order by c.name) from public.compound_admins a join public.compounds c on c.id = a.compound_id
        where a.user_id = u.id), '[]'),
      coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'detail', l.detail, 'at', l.created_at) order by l.created_at desc)
        from (select * from public.staff_log s where s.user_id = u.id order by s.created_at desc limit 10) l), '[]')
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.account_blocks k on k.user_id = u.id
    where q = '' or strpos(public.ar_norm(coalesce(p.name, '') || ' ' || coalesce(u.email::text, '')), q) > 0
      or exists (select 1 from public.memberships m join public.buildings b on b.id = m.building_id
        where m.user_id = u.id and strpos(public.ar_norm(b.name), q) > 0)
    order by u.created_at desc, u.id limit 100;
end $$;

-- Moves a user: from one unit (p_from_unit), or from the whole building when it is null, to p_to / p_unit.
-- Same building without a unit only changes the role. Payments stay with the unit they were recorded on.
create or replace function public.site_move_user(p_user uuid, p_from uuid, p_from_unit text, p_to uuid, p_unit text,
  p_role public.user_role, p_occupant public.occupant_type, p_request uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare u text := nullif(btrim(coalesce(p_unit, '')), ''); f text := nullif(btrim(coalesce(p_from_unit, '')), ''); src public.memberships; d text;
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.buildings where id = p_to) then raise exception 'اختار العمارة'; end if;
  if u is null and p_role = 'Resident' and p_from is distinct from p_to then raise exception 'اكتب رقم الوحدة الجديدة'; end if;
  if p_from is not null then
    select * into src from public.memberships where user_id = p_user and building_id = p_from for update;
    if src.user_id is null then raise exception 'المستخدم مش عضو في العمارة دي'; end if;
    if f is not null and not exists (select 1 from public.membership_units where user_id = p_user and building_id = p_from and unit_number = f) then
      raise exception 'الوحدة دي مش مربوطة بالمستخدم';
    end if;
  end if;

  insert into public.memberships (user_id, building_id, role) values (p_user, p_to, p_role)
    on conflict (user_id, building_id) do update set role = excluded.role;
  if u is not null then
    insert into public.membership_units (user_id, building_id, unit_number, occupant_type) values (p_user, p_to, u, p_occupant)
      on conflict (user_id, building_id, unit_number) do update set occupant_type = coalesce(excluded.occupant_type, public.membership_units.occupant_type);
  end if;

  if p_from is not null and (p_from <> p_to or u is not null) then
    delete from public.membership_units
      where user_id = p_user and building_id = p_from and (f is null or unit_number = f)
        and not (p_from = p_to and unit_number = u);
    if p_from <> p_to and (f is null or (src.role <> 'UnionAdmin'
        and not exists (select 1 from public.membership_units where user_id = p_user and building_id = p_from))) then
      delete from public.memberships where user_id = p_user and building_id = p_from;
    end if;
  end if;

  select concat_ws(' ', (select b.name from public.buildings b where b.id = p_from), f) || ' ← ' || concat_ws(' ', b.name, u) || ' · '
      || case p_role when 'UnionAdmin' then 'مدير الاتحاد' when 'Contractor' then 'مقاول' else 'عضو' end
    into d from public.buildings b where b.id = p_to;
  perform public.finish_staff_action(p_user, 'move', d, p_request, 'transfer');
  -- Only the unit's people and the building's admins can see a notification that carries a unit.
  if u is not null then
    insert into public.notifications (building_id, unit_number, title, body)
      values (p_to, u, 'مستخدم جديد على الوحدة ' || u, 'إدارة الموقع نقلت مستخدم للوحدة دي. راجعوا قائمة الأعضاء.');
  end if;
end $$;

create or replace function public.site_remove_member(p_user uuid, p_building uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  delete from public.memberships where user_id = p_user and building_id = p_building;
  if not found then raise exception 'المستخدم مش عضو في العمارة دي'; end if;
  perform public.finish_staff_action(p_user, 'remove', (select name from public.buildings where id = p_building), null, null);
end $$;

-- Suspending keeps everything in place for later.
create or replace function public.site_suspend_user(p_user uuid, p_suspended boolean, p_reason text, p_request uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'not found'; end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'مينفعش توقف حساب من فريق الموقع'; end if;
  if p_suspended then
    if btrim(coalesce(p_reason, '')) = '' then raise exception 'اكتب السبب'; end if;
    insert into public.account_blocks (user_id) values (p_user) on conflict do nothing;
    -- Same field the sign-in service checks; a far date, because it can't read 'infinity'.
    update auth.users set banned_until = now() + interval '100 years' where id = p_user;
    delete from auth.sessions where user_id = p_user;
    perform public.finish_staff_action(p_user, 'suspended', p_reason, p_request, 'suspend');
  else
    delete from public.account_blocks where user_id = p_user;
    update auth.users set banned_until = null where id = p_user;
    perform public.finish_staff_action(p_user, 'active', p_reason, null, null);
  end if;
end $$;

-- Cancelling deletes the account for good. A building's payments, proofs and audit log stay, without the link to the account;
-- the person's name is taken off their comments, maintenance tickets and invite.
create or replace function public.site_delete_user(p_user uuid, p_request uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare n text; gone constant text := 'حساب محذوف';
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'مينفعش تلغي حساب من فريق الموقع'; end if;
  if p_request is not null and not exists (
    select 1 from public.account_requests where id = p_request and user_id = p_user and kind = 'cancel' and status = 'pending' for update) then
    raise exception 'الطلب ده اترد عليه قبل كده أو اتسحب';
  end if;
  perform 1 from public.compounds c join public.compound_admins a on a.compound_id = c.id where a.user_id = p_user for update of c;
  select c.name into n from public.compound_admins a join public.compounds c on c.id = a.compound_id
    where a.user_id = p_user and not exists (select 1 from public.compound_admins o where o.compound_id = a.compound_id and o.user_id <> p_user) limit 1;
  if n is not null then raise exception 'ده المدير الوحيد لكمبوند %. لازم يبقى فيه مدير تاني الأول', n; end if;
  select b.name into n from public.memberships m join public.buildings b on b.id = m.building_id
    where m.user_id = p_user and m.role = 'UnionAdmin' and not exists (
      select 1 from public.memberships o where o.building_id = m.building_id and o.role = 'UnionAdmin' and o.user_id <> p_user) limit 1;
  if n is not null then raise exception 'ده المدير الوحيد لعمارة %. انقل الإدارة لحد تاني الأول', n; end if;

  update public.announcement_comments set author_name = gone where author_id = p_user;
  update public.maintenance_tickets set reported_by = gone where reported_by_id = p_user;
  update public.invites set name = '' where used_by = p_user;
  update public.staff_log set detail = '' where user_id = p_user;
  delete from auth.users where id = p_user;
  if not found then raise exception 'not found'; end if;
  insert into public.staff_log (action, staff_id) values ('cancelled', (select auth.uid()));
end $$;

create or replace function public.site_requests()
returns table (id uuid, user_id uuid, name text, email text, building_id uuid, building text, kind text, details text, status text,
  answer text, created_at timestamptz, answered_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select r.id, r.user_id, coalesce(p.name, ''), coalesce(u.email::text, ''), r.building_id, coalesce(b.name, ''), r.kind, r.details,
      r.status, r.answer, r.created_at, r.answered_at
    from public.account_requests r
    join auth.users u on u.id = r.user_id
    left join public.profiles p on p.id = r.user_id
    left join public.buildings b on b.id = r.building_id
    order by (r.status = 'pending') desc, r.created_at desc limit 100;
end $$;

create or replace function public.site_reject_request(p_id uuid, p_answer text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if btrim(coalesce(p_answer, '')) = '' then raise exception 'اكتب سبب الرفض'; end if;
  update public.account_requests set status = 'rejected', answer = btrim(p_answer), answered_at = now() where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب ده اترد عليه قبل كده أو اتسحب'; end if;
end $$;

-- ---------- 4) Adding, editing and deleting buildings and compounds ----------
-- What a building already has in its accounts; those are never deleted from here.
create or replace function public.place_has_records(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_kind = 'building' then
      exists (select 1 from public.transactions where building_id = p_id)
      or exists (select 1 from public.payment_requests where building_id = p_id)
      or exists (select 1 from public.compound_charges where building_id = p_id)
    else exists (select 1 from public.compound_expenses where compound_id = p_id) end
$$;
revoke execute on function public.place_has_records(text, uuid) from anon, authenticated, public;

drop function public.site_places();
create function public.site_places()
returns table (kind text, id uuid, name text, area text, compound_name text, size int, members int,
  created_at timestamptz, own_hidden boolean, staff_hidden boolean, link_code text, own_area text, address text, has_records boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select 'building', b.id, b.name, coalesce(nullif(b.area, ''), c.area, ''), coalesce(c.name, ''), b.unit_count,
      (select count(*)::int from public.memberships m where m.building_id = b.id),
      b.created_at, not b.searchable, b.staff_hidden, b.link_code, b.area, b.address, public.place_has_records('building', b.id)
    from public.buildings b left join public.compounds c on c.id = b.compound_id
    union all
    select 'compound', c.id, c.name, c.area, '', (select count(*)::int from public.buildings b where b.compound_id = c.id),
      (select count(*)::int from public.compound_admins a where a.compound_id = c.id),
      c.created_at, false, c.staff_hidden, null, c.area, c.address, public.place_has_records('compound', c.id)
    from public.compounds c
    order by 8 desc, 2;
end $$;

-- p_id null adds a new one, managed by the account with p_admin_email.
create or replace function public.site_save_place(p_kind text, p_id uuid, p_name text, p_area text, p_address text, p_units int, p_admin_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid; r uuid := p_id; n text := btrim(coalesce(p_name, '')); a text := btrim(coalesce(p_area, '')); ad text := btrim(coalesce(p_address, ''));
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if p_kind is null or p_kind not in ('building', 'compound') then raise exception 'unknown kind'; end if;
  if length(n) not between 1 and 120 then raise exception 'اكتب الاسم'; end if;
  if length(ad) > 300 or length(a) > 120 then raise exception 'العنوان أو الحي طويل زيادة'; end if;
  if p_kind = 'building' and coalesce(p_units, 0) not between 1 and 2000 then raise exception 'اكتب عدد الوحدات'; end if;
  if p_id is null then
    select id into uid from auth.users where lower(email) = lower(btrim(p_admin_email));
    if uid is null then raise exception 'مفيش حساب بإيميل المدير ده. لازم يعمل حساب الأول'; end if;
    if exists (select 1 from public.account_blocks where user_id = uid) then raise exception 'حساب المدير ده موقوف'; end if;
    if p_kind = 'building' then
      insert into public.buildings (name, area, address, unit_count, created_by) values (n, a, ad, p_units, uid) returning id into r;
      insert into public.memberships (user_id, building_id, role) values (uid, r, 'UnionAdmin');
    else
      insert into public.compounds (name, area, address, created_by) values (n, a, ad, uid) returning id into r;
      insert into public.compound_admins (compound_id, user_id) values (r, uid);
    end if;
  elsif p_kind = 'building' then
    update public.buildings set name = n, area = a, address = ad, unit_count = p_units where id = p_id;
    if not found then raise exception 'not found'; end if;
  else
    update public.compounds set name = n, area = a, address = ad where id = p_id;
    if not found then raise exception 'not found'; end if;
  end if;
  return r;
end $$;

create or replace function public.site_delete_place(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if p_kind = 'building' then
    -- Locked first, so nobody records a payment between the check and the delete.
    perform 1 from public.buildings where id = p_id for update;
    if public.place_has_records(p_kind, p_id) then raise exception 'العمارة ليها حسابات مسجلة ومينفعش تتمسح. تقدر تخفيها من البحث'; end if;
    delete from public.buildings where id = p_id;
  elsif p_kind = 'compound' then
    perform 1 from public.compounds where id = p_id for update;
    if public.place_has_records(p_kind, p_id) then raise exception 'الكمبوند ليه مصروفات مسجلة ومينفعش يتمسح. تقدر تخفيه من البحث'; end if;
    delete from public.compounds where id = p_id;
  else
    raise exception 'unknown kind';
  end if;
  if not found then raise exception 'not found'; end if;
end $$;

create policy "platform deletes feedback" on public.feedback for delete to authenticated using ((select public.is_platform_admin()));

-- ---------- 5) Usage statement: counts and sizes only ----------
create or replace function public.site_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare since timestamptz := now() - interval '30 days';
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'buildings', (select count(*) from public.buildings),
    'new_buildings', (select count(*) from public.buildings where created_at > since),
    'active_buildings', (select count(distinct building_id) from (
        select building_id from public.transactions where created_at > since
        union all select building_id from public.payment_requests where created_at > since
        union all select building_id from public.maintenance_tickets where created_at > since
        union all select building_id from public.announcements where created_at > since) x),
    'compounds', (select count(*) from public.compounds),
    'units', (select coalesce(sum(unit_count), 0) from public.buildings),
    'linked_units', (select count(*) from (select distinct building_id, unit_number from public.membership_units) x),
    'users', (select count(*) from auth.users),
    'new_users', (select count(*) from auth.users where created_at > since),
    'signed_in', (select count(*) from auth.users where last_sign_in_at > since),
    'no_building', (select count(*) from auth.users u where not exists (select 1 from public.memberships m where m.user_id = u.id)
        and not exists (select 1 from public.compound_admins a where a.user_id = u.id)),
    'suspended', (select count(*) from public.account_blocks),
    'cancelled', (select count(*) from public.staff_log where action = 'cancelled'),
    'admins', (select count(distinct user_id) from public.memberships where role = 'UnionAdmin'),
    'contractors', (select count(distinct user_id) from public.memberships where role = 'Contractor'),
    'occupants', (select coalesce(jsonb_object_agg(t, n), '{}') from (
        select coalesce(occupant_type::text, 'unknown') t, count(distinct user_id) n from public.membership_units group by 1) x),
    'activity', jsonb_build_object(
        'transactions', (select count(*) from public.transactions where created_at > since),
        'proofs', (select count(*) from public.payment_requests where created_at > since),
        'tickets', (select count(*) from public.maintenance_tickets where created_at > since),
        'announcements', (select count(*) from public.announcements where created_at > since)),
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(g, 'YYYY-MM'),
          'users', (select count(*) from auth.users where created_at >= g and created_at < g + interval '1 month'),
          'buildings', (select count(*) from public.buildings where created_at >= g and created_at < g + interval '1 month')) order by g)
        from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') g),
    'db_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'file_bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects),
    'files', (select count(*) from storage.objects)
  );
end $$;

revoke execute on function public.site_users(text), public.site_move_user(uuid, uuid, text, uuid, text, public.user_role, public.occupant_type, uuid),
  public.site_remove_member(uuid, uuid), public.site_suspend_user(uuid, boolean, text, uuid), public.site_delete_user(uuid, uuid), public.site_requests(),
  public.site_reject_request(uuid, text), public.site_places(), public.site_save_place(text, uuid, text, text, text, int, text),
  public.site_delete_place(text, uuid), public.site_usage() from anon, public;
grant execute on function public.site_users(text), public.site_move_user(uuid, uuid, text, uuid, text, public.user_role, public.occupant_type, uuid),
  public.site_remove_member(uuid, uuid), public.site_suspend_user(uuid, boolean, text, uuid), public.site_delete_user(uuid, uuid), public.site_requests(),
  public.site_reject_request(uuid, text), public.site_places(), public.site_save_place(text, uuid, text, text, text, int, text),
  public.site_delete_place(text, uuid), public.site_usage() to authenticated;
