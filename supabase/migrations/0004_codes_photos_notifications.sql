-- Join codes, building photo, max two admins, occupant type, in-app notifications.
create type public.occupant_type as enum ('resident', 'owner', 'tenant');

create or replace function public.new_join_code() returns text
language sql volatile set search_path = '' as $$
  select upper(substr(md5(gen_random_uuid()::text), 1, 6))
$$;

alter table public.buildings
  add column join_code text unique default public.new_join_code(),
  add column photo_path text;
update public.buildings set join_code = public.new_join_code() where join_code is null;
alter table public.buildings alter column join_code set not null;

-- Only admins may see the join code (through an RPC); everyone else reads the other columns.
revoke select on public.buildings from authenticated, anon;
grant select (id, name, address, unit_count, admin_contact, photo_path, created_at) on public.buildings to authenticated;
revoke update on public.buildings from authenticated, anon;
grant update (name, address, unit_count, admin_contact, photo_path) on public.buildings to authenticated;

alter table public.memberships
  add column occupant_type public.occupant_type,
  add column notifications_seen_at timestamptz not null default now();

-- At most two union admins per building.
create or replace function public.enforce_two_admins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'UnionAdmin' and (
    select count(*) from public.memberships
    where building_id = new.building_id and role = 'UnionAdmin' and user_id <> new.user_id
  ) >= 2 then
    raise exception 'لا يمكن أن يكون للعمارة أكثر من مديرين اثنين';
  end if;
  return new;
end $$;
create trigger memberships_two_admins before insert or update of role on public.memberships
  for each row execute function public.enforce_two_admins();

-- Keep at least one admin: an admin can't demote themselves if they're the last one.
create or replace function public.keep_one_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'UnionAdmin' and (tg_op = 'DELETE' or new.role <> 'UnionAdmin') and not exists (
    select 1 from public.memberships where building_id = old.building_id and role = 'UnionAdmin' and user_id <> old.user_id
  ) and exists (select 1 from public.buildings where id = old.building_id) then
    raise exception 'لازم يفضل مدير واحد على الأقل للعمارة';
  end if;
  return coalesce(new, old);
end $$;
create trigger memberships_keep_one_admin before update of role or delete on public.memberships
  for each row execute function public.keep_one_admin();

create or replace function public.building_join_code(p_building uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin_of(p_building) then raise exception 'only admins can see the code'; end if;
  return (select join_code from public.buildings where id = p_building);
end $$;

create or replace function public.regenerate_join_code(p_building uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if not public.is_admin_of(p_building) then raise exception 'only admins can change the code'; end if;
  update public.buildings set join_code = public.new_join_code() where id = p_building returning join_code into c;
  return c;
end $$;

-- A signed-in user joins a building with its code, picking their unit and occupant type.
create or replace function public.join_building(p_code text, p_unit text, p_occupant public.occupant_type)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid; units int;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  select id, unit_count into b, units from public.buildings where join_code = upper(trim(p_code));
  if b is null then raise exception 'الكود غير صحيح'; end if;
  if p_unit is null or trim(p_unit) = '' then raise exception 'اختر رقم الشقة'; end if;
  insert into public.memberships (user_id, building_id, role, unit_number, occupant_type)
    values ((select auth.uid()), b, 'Resident', trim(p_unit), p_occupant)
    on conflict (user_id, building_id) do update set unit_number = excluded.unit_number, occupant_type = excluded.occupant_type;
  return b;
end $$;

-- Creating a building: creator is admin; occupant info optional.
create or replace function public.create_building(p_name text, p_address text, p_unit_count int, p_admin_contact text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  insert into public.buildings (name, address, unit_count, admin_contact)
    values (p_name, coalesce(p_address, ''), greatest(p_unit_count, 1), coalesce(p_admin_contact, ''))
    returning id into b;
  insert into public.memberships (user_id, building_id, role) values ((select auth.uid()), b, 'UnionAdmin');
  return b;
end $$;

-- In-app notifications. unit_number null = whole building.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now()
);
create index notifications_building_idx on public.notifications (building_id, created_at desc);
alter table public.notifications enable row level security;
create policy "members read their notifications" on public.notifications for select to authenticated
  using (public.is_member_of(building_id) and (
    unit_number is null or public.is_admin_of(building_id)
    or exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.building_id = notifications.building_id and m.unit_number = notifications.unit_number)));
create policy "admin sends notifications" on public.notifications for insert to authenticated
  with check (public.is_admin_of(building_id));

create or replace function public.notify_announcement() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (building_id, title, body) values (new.building_id, 'إعلان جديد: ' || new.title, new.body);
  return new;
end $$;
create trigger announcements_notify after insert on public.announcements
  for each row execute function public.notify_announcement();

create or replace function public.notify_transaction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.type = 'income' and new.unit_number is not null then
    insert into public.notifications (building_id, unit_number, title, body)
      values (new.building_id, new.unit_number, 'تم تسجيل دفعة لشقتك', new.description || ' · ' || new.amount || ' ج.م');
  elsif new.type = 'expense' then
    insert into public.notifications (building_id, title, body)
      values (new.building_id, 'مصروف جديد', new.description || ' · ' || new.amount || ' ج.م');
  end if;
  return new;
end $$;
create trigger transactions_notify after insert on public.transactions
  for each row execute function public.notify_transaction();

create or replace function public.mark_notifications_seen(p_building uuid) returns void
language sql security definer set search_path = '' as $$
  update public.memberships set notifications_seen_at = now() where user_id = (select auth.uid()) and building_id = p_building
$$;

-- Building photo lives in the attachments bucket under {building_id}/_photo/
create policy "members read building photo" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[2] = '_photo' and public.is_member_of((storage.foldername(name))[1]::uuid));
create policy "admin updates building files" on storage.objects for update to authenticated
  using (bucket_id = 'attachments' and public.is_admin_of((storage.foldername(name))[1]::uuid));

revoke execute on function public.building_join_code(uuid) from anon, public;
revoke execute on function public.regenerate_join_code(uuid) from anon, public;
revoke execute on function public.join_building(text, text, public.occupant_type) from anon, public;
revoke execute on function public.mark_notifications_seen(uuid) from anon, public;
revoke execute on function public.new_join_code() from anon, public;
revoke execute on function public.enforce_two_admins() from anon, authenticated, public;
revoke execute on function public.keep_one_admin() from anon, authenticated, public;
revoke execute on function public.notify_announcement() from anon, authenticated, public;
revoke execute on function public.notify_transaction() from anon, authenticated, public;
grant execute on function public.building_join_code(uuid) to authenticated;
grant execute on function public.regenerate_join_code(uuid) to authenticated;
grant execute on function public.join_building(text, text, public.occupant_type) to authenticated;
grant execute on function public.mark_notifications_seen(uuid) to authenticated;
