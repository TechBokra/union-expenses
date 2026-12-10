-- Phase 2: a user can belong to several buildings, with a role per building.
create table public.memberships (
  user_id uuid not null references public.profiles (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  role public.user_role not null default 'Resident',
  unit_number text,
  created_at timestamptz not null default now(),
  primary key (user_id, building_id)
);
create index memberships_building_idx on public.memberships (building_id);

insert into public.memberships (user_id, building_id, role, unit_number)
  select id, building_id, role, unit_number from public.profiles where building_id is not null;

create or replace function public.is_member_of(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where user_id = (select auth.uid()) and building_id = b)
$$;
create or replace function public.role_in(b uuid) returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.memberships where user_id = (select auth.uid()) and building_id = b
$$;
create or replace function public.is_admin_of(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships
    where user_id = (select auth.uid()) and building_id = b and role = 'UnionAdmin')
$$;
create or replace function public.shares_building(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships a join public.memberships m on m.building_id = a.building_id
    where a.user_id = (select auth.uid()) and m.user_id = other)
$$;

-- Rewrite policies on top of memberships
drop policy "members read their building" on public.buildings;
drop policy "read own profile or building members" on public.profiles;
drop policy "admin manages building profiles" on public.profiles;
drop policy "members read transactions" on public.transactions;
drop policy "members read announcements" on public.announcements;
drop policy "members read units" on public.units;
drop policy "members read building files" on storage.objects;

create policy "members read their buildings" on public.buildings for select to authenticated
  using (public.is_member_of(id));
create policy "admin deletes building" on public.buildings for delete to authenticated
  using (public.is_admin_of(id));

create policy "read own profile or co-members" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_building(id));
create policy "update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter table public.memberships enable row level security;
create policy "read own or administered memberships" on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin_of(building_id));
create policy "admin updates memberships" on public.memberships for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin removes members" on public.memberships for delete to authenticated
  using (public.is_admin_of(building_id) and user_id <> (select auth.uid()));

create policy "members read transactions" on public.transactions for select to authenticated
  using (public.is_member_of(building_id)
    and (public.role_in(building_id) <> 'Contractor' or contractor_id = (select auth.uid())));
create policy "members read announcements" on public.announcements for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor');
create policy "members read units" on public.units for select to authenticated
  using (public.is_member_of(building_id));
-- A file is readable when its attachment row is (which follows transaction visibility, so contractors only see their own).
create policy "members read visible files" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and exists (select 1 from public.attachments a where a.storage_path = name));

-- RPCs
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

drop function public.assign_member(text, public.user_role, text);
create or replace function public.assign_member(p_building uuid, p_email text, p_role public.user_role, p_unit text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if not public.is_admin_of(p_building) then raise exception 'only the union admin can add members'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'no account with this email; ask them to sign up first'; end if;
  insert into public.memberships (user_id, building_id, role, unit_number)
    values (uid, p_building, p_role, nullif(trim(p_unit), ''))
    on conflict (user_id, building_id) do update set role = excluded.role, unit_number = excluded.unit_number;
end $$;

drop function public.my_building();
drop function public.my_role();
alter table public.profiles drop column building_id, drop column role, drop column unit_number;

revoke execute on function public.is_member_of(uuid) from anon, public;
revoke execute on function public.role_in(uuid) from anon, public;
revoke execute on function public.shares_building(uuid) from anon, public;
revoke execute on function public.assign_member(uuid, text, public.user_role, text) from anon, public;
grant execute on function public.is_member_of(uuid) to authenticated;
grant execute on function public.role_in(uuid) to authenticated;
grant execute on function public.shares_building(uuid) to authenticated;
grant execute on function public.assign_member(uuid, text, public.user_role, text) to authenticated;
