-- Union expenses tool: phase 2 schema (Supabase)
create type public.user_role as enum ('UnionAdmin', 'Resident', 'Contractor');
create type public.tx_type as enum ('expense', 'income');
create type public.tx_status as enum ('Paid', 'Unpaid');
create type public.category_key as enum ('internal_residents', 'building_obligations');
create type public.attachment_type as enum ('invoice', 'photo');

create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null default '',
  unit_count int not null default 1 check (unit_count > 0),
  admin_contact text not null default '',
  created_at timestamptz not null default now()
);

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  key public.category_key not null unique,
  name text not null
);
insert into public.expense_categories (key, name) values
  ('internal_residents', 'مصروفات داخلية للسكان'),
  ('building_obligations', 'مصروفات عامة والتزامات المبنى');

-- One row per auth user: their building and role.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  building_id uuid references public.buildings (id) on delete set null,
  name text not null default '',
  role public.user_role not null default 'Resident',
  unit_number text,
  created_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  category_id uuid not null references public.expense_categories (id),
  type public.tx_type not null,
  date date not null,
  description text not null check (length(trim(description)) > 0),
  amount numeric(12, 2) not null check (amount > 0),
  status public.tx_status not null default 'Unpaid',
  unit_number text,
  contractor_id uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index transactions_building_date_idx on public.transactions (building_id, date desc);
create index transactions_category_idx on public.transactions (category_id);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  type public.attachment_type not null,
  file_name text not null,
  mime text not null,
  storage_path text not null unique,
  created_at timestamptz not null default now()
);
create index attachments_tx_idx on public.attachments (transaction_id);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  title text not null,
  body text not null default '',
  date date not null default current_date,
  created_at timestamptz not null default now()
);
create index announcements_building_idx on public.announcements (building_id, date desc);

-- Helpers (security definer so RLS policies can read profiles without recursion)
create or replace function public.my_building() returns uuid
language sql stable security definer set search_path = '' as $$
  select building_id from public.profiles where id = (select auth.uid())
$$;
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;
create or replace function public.is_admin_of(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
    where id = (select auth.uid()) and building_id = b and role = 'UnionAdmin')
$$;

-- New sign-ups get a Resident profile with no building; an admin assigns them.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name) values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Row Level Security
alter table public.buildings enable row level security;
alter table public.expense_categories enable row level security;
alter table public.profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.attachments enable row level security;
alter table public.announcements enable row level security;

create policy "categories readable" on public.expense_categories for select to authenticated using (true);

create policy "members read their building" on public.buildings for select to authenticated
  using (id = public.my_building());
create policy "admin updates building" on public.buildings for update to authenticated
  using (public.is_admin_of(id)) with check (public.is_admin_of(id));

create policy "read own profile or building members" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or building_id = public.my_building());
create policy "admin manages building profiles" on public.profiles for update to authenticated
  using (public.is_admin_of(building_id))
  with check (public.is_admin_of(building_id));

create policy "members read transactions" on public.transactions for select to authenticated
  using (building_id = public.my_building()
    and (public.my_role() <> 'Contractor' or contractor_id = (select auth.uid())));
create policy "admin inserts transactions" on public.transactions for insert to authenticated
  with check (public.is_admin_of(building_id));
create policy "admin updates transactions" on public.transactions for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin deletes transactions" on public.transactions for delete to authenticated
  using (public.is_admin_of(building_id));

create policy "members read attachments" on public.attachments for select to authenticated
  using (exists (select 1 from public.transactions t where t.id = transaction_id));
create policy "admin writes attachments" on public.attachments for all to authenticated
  using (exists (select 1 from public.transactions t where t.id = transaction_id and public.is_admin_of(t.building_id)))
  with check (exists (select 1 from public.transactions t where t.id = transaction_id and public.is_admin_of(t.building_id)));

create policy "members read announcements" on public.announcements for select to authenticated
  using (building_id = public.my_building() and public.my_role() <> 'Contractor');
create policy "admin writes announcements" on public.announcements for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

-- Private storage bucket. Path convention: {building_id}/{transaction_id}/{file}
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf']);

create policy "members read building files" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1]::uuid = public.my_building());
create policy "admin uploads building files" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.is_admin_of((storage.foldername(name))[1]::uuid));
create policy "admin deletes building files" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and public.is_admin_of((storage.foldername(name))[1]::uuid));

-- Onboarding: a signed-in user with no building creates one and becomes its UnionAdmin.
create or replace function public.create_building(p_name text, p_address text, p_unit_count int, p_admin_contact text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  if public.my_building() is not null then raise exception 'already a member of a building'; end if;
  insert into public.buildings (name, address, unit_count, admin_contact)
    values (p_name, coalesce(p_address, ''), greatest(p_unit_count, 1), coalesce(p_admin_contact, ''))
    returning id into b;
  update public.profiles set building_id = b, role = 'UnionAdmin' where id = (select auth.uid());
  return b;
end $$;

-- Admin adds an already-registered user (by email) to their building with a role.
create or replace function public.assign_member(p_email text, p_role public.user_role, p_unit text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid; b uuid := public.my_building();
begin
  if not public.is_admin_of(b) then raise exception 'only the union admin can add members'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'no account with this email; ask them to sign up first'; end if;
  update public.profiles set building_id = b, role = p_role, unit_number = nullif(trim(p_unit), '') where id = uid;
end $$;

revoke execute on function public.create_building(text, text, int, text) from anon, public;
revoke execute on function public.assign_member(text, public.user_role, text) from anon, public;
grant execute on function public.create_building(text, text, int, text) to authenticated;
grant execute on function public.assign_member(text, public.user_role, text) to authenticated;
revoke execute on function public.my_building() from anon, public;
revoke execute on function public.my_role() from anon, public;
revoke execute on function public.is_admin_of(uuid) from anon, public;
revoke execute on function public.handle_new_user() from anon, authenticated, public;
grant execute on function public.my_building() to authenticated;
grant execute on function public.my_role() to authenticated;
grant execute on function public.is_admin_of(uuid) to authenticated;
