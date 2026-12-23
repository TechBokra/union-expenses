-- Compounds with their own services, one public link per building, building search,
-- and more than one unit per person. Everything here is additive: the app version that
-- was live before this migration keeps working on top of it.

-- ---------- 1) Several units per member ----------
-- memberships.unit_number stays as the member's first (main) unit.
-- Only one foreign key on purpose: a second one (to profiles or buildings) would make the API see
-- this table as a many-to-many bridge and break "memberships -> profiles(name)" lookups.
create table public.membership_units (
  user_id uuid not null,
  building_id uuid not null,
  unit_number text not null check (unit_number = btrim(unit_number) and unit_number <> ''),
  occupant_type public.occupant_type,
  created_at timestamptz not null default now(),
  primary key (user_id, building_id, unit_number),
  foreign key (user_id, building_id) references public.memberships (user_id, building_id) on delete cascade
);
create index membership_units_building_idx on public.membership_units (building_id, unit_number);

insert into public.membership_units (user_id, building_id, unit_number, occupant_type)
  select user_id, building_id, btrim(unit_number), occupant_type from public.memberships
  where btrim(coalesce(unit_number, '')) <> '';

create or replace function public.has_unit(b uuid, u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membership_units
    where user_id = (select auth.uid()) and building_id = b and unit_number = u)
$$;

-- One vote per unit: an owner of three units votes three times, once for each.
-- A member without a unit votes with their user id, as before.
create or replace function public.can_vote_as(b uuid, key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membership_units
      where user_id = (select auth.uid()) and building_id = b and 'وحدة ' || unit_number = key)
    or (key = (select auth.uid())::text
      and exists (select 1 from public.memberships where user_id = (select auth.uid()) and building_id = b)
      and not exists (select 1 from public.membership_units where user_id = (select auth.uid()) and building_id = b))
$$;

-- memberships.unit_number -> membership_units
create or replace function public.sync_main_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if btrim(coalesce(new.unit_number, '')) <> '' then
    insert into public.membership_units (user_id, building_id, unit_number, occupant_type)
      values (new.user_id, new.building_id, btrim(new.unit_number), new.occupant_type)
      on conflict (user_id, building_id, unit_number) do update
        set occupant_type = coalesce(excluded.occupant_type, public.membership_units.occupant_type);
  end if;
  return null;
end $$;
create trigger memberships_sync_main_unit after insert or update of unit_number, occupant_type on public.memberships
  for each row execute function public.sync_main_unit();

-- membership_units -> memberships.unit_number (first unit becomes the main one; removing it picks another)
create or replace function public.keep_main_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nxt public.membership_units;
begin
  if tg_op = 'INSERT' then
    update public.memberships set unit_number = new.unit_number, occupant_type = coalesce(new.occupant_type, occupant_type)
      where user_id = new.user_id and building_id = new.building_id and btrim(coalesce(unit_number, '')) = '';
  else
    select * into nxt from public.membership_units
      where user_id = old.user_id and building_id = old.building_id order by created_at, unit_number limit 1;
    update public.memberships set unit_number = nxt.unit_number, occupant_type = nxt.occupant_type
      where user_id = old.user_id and building_id = old.building_id and btrim(unit_number) = old.unit_number;
  end if;
  return null;
end $$;
create trigger membership_units_keep_main after insert or delete on public.membership_units
  for each row execute function public.keep_main_unit();

alter table public.membership_units enable row level security;
create policy "read own or inspected units" on public.membership_units for select to authenticated
  using (user_id = (select auth.uid()) or public.can_inspect(building_id));
create policy "admin links units" on public.membership_units for insert to authenticated
  with check (public.is_admin_of(building_id));
create policy "admin unlinks units" on public.membership_units for delete to authenticated
  using (public.is_admin_of(building_id));
revoke all on public.membership_units from anon, authenticated;
grant select, insert, delete on public.membership_units to authenticated;

-- Everything that looked at "my unit" now looks at "one of my units".
alter policy "members read their notifications" on public.notifications
  using (public.is_member_of(building_id)
    and (unit_number is null or public.is_admin_of(building_id) or public.has_unit(building_id, unit_number)));
alter policy "inspect or own unit details" on public.unit_details
  using (public.can_inspect(building_id) or public.has_unit(building_id, unit_number));
alter policy "inspect or own unit payment requests" on public.payment_requests
  using (public.can_inspect(building_id) or public.has_unit(building_id, unit_number));
alter policy "submit payment request" on public.payment_requests
  with check (
    status = 'pending' and receipt_number is null and transaction_id is null and reviewed_at is null
    and (public.is_admin_of(building_id) or public.has_unit(building_id, unit_number))
  );
alter policy "members cast own vote" on public.decision_votes
  with check (
    public.can_vote_as(building_id, voter_key)
    and exists (select 1 from public.meeting_decisions d where d.id = decision_id and d.building_id = decision_votes.building_id)
  );
alter policy "members change own vote" on public.decision_votes
  using (public.can_vote_as(building_id, voter_key))
  with check (public.can_vote_as(building_id, voter_key));
alter policy "members upload own unit proofs" on storage.objects
  with check (
    bucket_id = 'attachments' and (storage.foldername(name))[2] = '_proofs'
    and (public.is_admin_of(((storage.foldername(name))[1])::uuid)
         or public.has_unit(((storage.foldername(name))[1])::uuid, (storage.foldername(name))[3]))
  );
alter policy "read unit proofs" on storage.objects
  using (
    bucket_id = 'attachments' and (storage.foldername(name))[2] = '_proofs'
    and (public.can_inspect(((storage.foldername(name))[1])::uuid)
         or public.has_unit(((storage.foldername(name))[1])::uuid, (storage.foldername(name))[3]))
  );

-- A second invite for the same building adds a unit instead of replacing the first one,
-- and never turns an admin into a resident.
create or replace function public.redeem_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.invites; uid uuid := (select auth.uid()); u text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into inv from public.invites where code = upper(trim(p_code)) and used_at is null for update;
  if inv.code is null then raise exception 'الكود غير صحيح أو اتستخدم قبل كده'; end if;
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

create or replace function public.assign_member(p_building uuid, p_email text, p_role public.user_role, p_unit text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid; u text := nullif(btrim(coalesce(p_unit, '')), '');
begin
  if not public.is_admin_of(p_building) then raise exception 'only the union admin can add members'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'no account with this email; ask them to sign up first'; end if;
  insert into public.memberships (user_id, building_id, role, unit_number)
    values (uid, p_building, p_role, u)
    on conflict (user_id, building_id) do update set role = excluded.role;
  if u is not null then
    insert into public.membership_units (user_id, building_id, unit_number) values (uid, p_building, u)
      on conflict do nothing;
  end if;
end $$;

-- ---------- 2) Compounds ----------
create or replace function public.new_link_code() returns text
language sql volatile set search_path = '' as $$
  select substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
$$;

create table public.compounds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  area text not null default '' check (length(area) <= 120),
  address text not null default '' check (length(address) <= 300),
  contact text not null default '' check (length(contact) <= 120),
  -- How a compound expense is shared by default: by each building's number of units, or equally per building.
  default_split text not null default 'units' check (default_split in ('units', 'equal')),
  join_code text not null unique default public.new_invite_code(),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index compounds_created_by_idx on public.compounds (created_by);

create table public.compound_admins (
  compound_id uuid not null references public.compounds (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (compound_id, user_id)
);
create index compound_admins_user_idx on public.compound_admins (user_id);

-- ---------- 3) Building link, area, search ----------
alter table public.buildings
  add column area text not null default '' check (length(area) <= 120),
  add column link_code text not null unique default public.new_link_code(),
  add column searchable boolean not null default true,
  add column compound_id uuid references public.compounds (id) on delete set null;
create index buildings_compound_idx on public.buildings (compound_id);
-- compound_id is not updatable directly: attach_building / detach_building check both sides.
grant select (area, link_code, searchable, compound_id) on public.buildings to authenticated;
grant update (area, searchable) on public.buildings to authenticated;

create or replace function public.is_compound_admin(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.compound_admins where compound_id = c and user_id = (select auth.uid()))
$$;
create or replace function public.in_compound(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_compound_admin(c) or exists (
    select 1 from public.buildings b join public.memberships m on m.building_id = b.id
    where b.compound_id = c and m.user_id = (select auth.uid()) and m.role <> 'Contractor')
$$;

create table public.compound_services (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  provider text not null default '' check (length(provider) <= 120),
  phone text not null default '' check (length(phone) <= 40),
  monthly_cost numeric(12, 2) not null default 0 check (monthly_cost >= 0),
  notes text not null default '' check (length(notes) <= 1000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index compound_services_compound_idx on public.compound_services (compound_id);

create table public.compound_expenses (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds (id) on delete cascade,
  service_id uuid references public.compound_services (id) on delete set null,
  description text not null check (length(btrim(description)) between 1 and 300),
  date date not null,
  amount numeric(12, 2) not null check (amount > 0),
  split text not null check (split in ('units', 'equal')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index compound_expenses_compound_idx on public.compound_expenses (compound_id, date desc);
create index compound_expenses_service_idx on public.compound_expenses (service_id);
create index compound_expenses_created_by_idx on public.compound_expenses (created_by);

-- Each building's share, fixed at the moment the expense was recorded.
create table public.compound_charges (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.compound_expenses (id) on delete cascade,
  compound_id uuid not null references public.compounds (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  paid_at timestamptz,
  transaction_id uuid references public.transactions (id) on delete set null,
  unique (expense_id, building_id)
);
create index compound_charges_compound_idx on public.compound_charges (compound_id);
create index compound_charges_building_idx on public.compound_charges (building_id);
create index compound_charges_tx_idx on public.compound_charges (transaction_id);

alter table public.compounds enable row level security;
alter table public.compound_admins enable row level security;
alter table public.compound_services enable row level security;
alter table public.compound_expenses enable row level security;
alter table public.compound_charges enable row level security;

create policy "read my compounds" on public.compounds for select to authenticated using (public.in_compound(id));
create policy "admin updates compound" on public.compounds for update to authenticated
  using (public.is_compound_admin(id)) with check (public.is_compound_admin(id));
create policy "admin deletes compound" on public.compounds for delete to authenticated using (public.is_compound_admin(id));
create policy "admins see compound admins" on public.compound_admins for select to authenticated
  using (user_id = (select auth.uid()) or public.is_compound_admin(compound_id));
create policy "read compound services" on public.compound_services for select to authenticated using (public.in_compound(compound_id));
create policy "admin adds services" on public.compound_services for insert to authenticated with check (public.is_compound_admin(compound_id));
create policy "admin edits services" on public.compound_services for update to authenticated
  using (public.is_compound_admin(compound_id)) with check (public.is_compound_admin(compound_id));
create policy "admin removes services" on public.compound_services for delete to authenticated using (public.is_compound_admin(compound_id));
-- A building sees its own share only; the compound's managers see all of them.
create policy "read own building charges" on public.compound_charges for select to authenticated
  using (public.is_compound_admin(compound_id) or (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor'));
create policy "read compound expenses" on public.compound_expenses for select to authenticated
  using (public.in_compound(compound_id) or exists (
    select 1 from public.compound_charges c where c.expense_id = compound_expenses.id and public.is_member_of(c.building_id)));

revoke all on public.compounds, public.compound_admins, public.compound_services, public.compound_expenses, public.compound_charges
  from anon, authenticated;
-- join_code is readable only through compound_join_code().
grant select (id, name, area, address, contact, default_split, created_at) on public.compounds to authenticated;
grant update (name, area, address, contact, default_split) on public.compounds to authenticated;
grant delete on public.compounds to authenticated;
grant select on public.compound_admins, public.compound_expenses, public.compound_charges to authenticated;
grant select, insert, update, delete on public.compound_services to authenticated;

-- The plan limit on buildings is unchanged. A compound costs nothing, and an account can open
-- as many compounds as its plan has buildings (1 on the free plan).
create or replace function public.create_compound(p_name text, p_area text, p_address text, p_contact text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid; lim int; uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext('create_compound:' || uid::text));
  select max_buildings into lim from public.my_plan();
  if (select count(*) from public.compounds where created_by = uid) >= lim then
    raise exception 'PLAN_LIMIT: باقتك الحالية تسمح بـ % كمبوند. للترقية تواصل مع تيك بكرة.', lim;
  end if;
  insert into public.compounds (name, area, address, contact, created_by)
    values (btrim(p_name), btrim(coalesce(p_area, '')), btrim(coalesce(p_address, '')), btrim(coalesce(p_contact, '')), uid)
    returning id into c;
  insert into public.compound_admins (compound_id, user_id) values (c, uid);
  return c;
end $$;

create or replace function public.compound_join_code(p_compound uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_compound_admin(p_compound) then raise exception 'only compound managers can see the code'; end if;
  return (select join_code from public.compounds where id = p_compound);
end $$;

-- The building's admin agrees by being the one who calls this; the compound agrees by being managed
-- by the same person or by having handed out its code.
create or replace function public.attach_building(p_building uuid, p_compound uuid default null, p_code text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid; cur uuid;
begin
  if not public.is_admin_of(p_building) then raise exception 'لازم تكون مدير العمارة عشان تضيفها لكمبوند'; end if;
  if p_compound is not null and public.is_compound_admin(p_compound) then
    c := p_compound;
  else
    select id into c from public.compounds where join_code = upper(btrim(coalesce(p_code, '')));
  end if;
  if c is null then raise exception 'كود الكمبوند غير صحيح'; end if;
  select compound_id into cur from public.buildings where id = p_building for update;
  if cur is not null and cur <> c then raise exception 'العمارة مضافة لكمبوند تاني. اخرج منه الأول'; end if;
  update public.buildings set compound_id = c where id = p_building;
  return c;
end $$;

create or replace function public.detach_building(p_building uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select compound_id into c from public.buildings where id = p_building;
  if c is null then return; end if;
  if not (public.is_admin_of(p_building) or public.is_compound_admin(c)) then raise exception 'not allowed'; end if;
  update public.buildings set compound_id = null where id = p_building;
end $$;

create or replace function public.my_compounds()
returns table (id uuid, name text, area text, address text, contact text, default_split text, is_admin boolean, buildings int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.area, c.address, c.contact, c.default_split, public.is_compound_admin(c.id),
    (select count(*)::int from public.buildings b where b.compound_id = c.id)
  from public.compounds c where public.in_compound(c.id) order by c.name, c.id
$$;

-- Buildings of a compound. Managers also get each building's link and what it owes; nobody gets
-- a building's own accounts or residents from here.
create or replace function public.compound_buildings(p_compound uuid)
returns table (id uuid, name text, unit_count int, i_manage boolean, link_code text, charged numeric, paid numeric)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, b.unit_count, public.is_admin_of(b.id),
    case when a.ok then b.link_code end,
    case when a.ok then coalesce(ch.charged, 0) end,
    case when a.ok then coalesce(ch.paid, 0) end
  from (select public.is_compound_admin(p_compound) as ok) a
  join public.buildings b on b.compound_id = p_compound
  left join lateral (
    select sum(x.amount) as charged, sum(x.amount) filter (where x.paid_at is not null) as paid
    from public.compound_charges x where x.building_id = b.id and x.compound_id = p_compound
  ) ch on true
  where public.in_compound(p_compound)
  order by b.name, b.id
$$;

-- All shares of a compound, with building names, for its managers.
create or replace function public.compound_charge_list(p_compound uuid)
returns table (id uuid, expense_id uuid, building_id uuid, building_name text, amount numeric, paid_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.id, x.expense_id, x.building_id, b.name, x.amount, x.paid_at
  from public.compound_charges x join public.buildings b on b.id = x.building_id
  where x.compound_id = p_compound and public.is_compound_admin(p_compound)
  order by b.name, b.id
$$;

-- Records an expense and splits it. Shares always add up to the exact amount.
create or replace function public.add_compound_expense(
  p_compound uuid, p_service uuid, p_description text, p_date date, p_amount numeric, p_split text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e uuid; amt numeric(12, 2) := round(p_amount, 2);
begin
  if not public.is_compound_admin(p_compound) then raise exception 'only compound managers can add expenses'; end if;
  if p_split is null or p_split not in ('units', 'equal') then raise exception 'unknown split'; end if;
  if not exists (select 1 from public.buildings where compound_id = p_compound) then
    raise exception 'ضيف عمارة واحدة على الأقل للكمبوند قبل تسجيل المصروفات';
  end if;
  if p_service is not null and not exists (select 1 from public.compound_services where id = p_service and compound_id = p_compound) then
    raise exception 'unknown service';
  end if;
  insert into public.compound_expenses (compound_id, service_id, description, date, amount, split, created_by)
    values (p_compound, p_service, btrim(p_description), p_date, amt, p_split, (select auth.uid()))
    returning id into e;
  insert into public.compound_charges (expense_id, compound_id, building_id, amount)
    select e, p_compound, s.id, s.share from (
      select w.id, round(amt * w.upto / w.total, 2) - round(amt * (w.upto - w.weight) / w.total, 2) as share
      from (
        select b.id, k.weight, sum(k.weight) over (order by b.name, b.id) as upto, sum(k.weight) over () as total
        from public.buildings b
        cross join lateral (select case when p_split = 'units' then b.unit_count else 1 end::numeric as weight) k
        where b.compound_id = p_compound
      ) w
    ) s where s.share > 0;
  insert into public.notifications (building_id, title, body)
    select x.building_id, 'مصروف كمبوند جديد', btrim(p_description) || ' · نصيب العمارة ' || x.amount || ' ج.م'
    from public.compound_charges x where x.expense_id = e;
  return e;
end $$;

create or replace function public.delete_compound_expense(p_expense uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select compound_id into c from public.compound_expenses where id = p_expense for update;
  if c is null or not public.is_compound_admin(c) then raise exception 'not allowed'; end if;
  perform 1 from public.compound_charges where expense_id = p_expense for update;
  if exists (select 1 from public.compound_charges where expense_id = p_expense and (paid_at is not null or transaction_id is not null)) then
    raise exception 'مينفعش يتحذف: فيه عمارة دفعت نصيبها أو سجلته في حساباتها';
  end if;
  delete from public.compound_expenses where id = p_expense;
end $$;

-- The compound's manager confirms that a building paid its share.
create or replace function public.set_compound_charge_paid(p_charge uuid, p_paid boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.compound_charges set paid_at = case when p_paid then coalesce(paid_at, now()) end
    where id = p_charge and public.is_compound_admin(compound_id);
  if not found then raise exception 'not allowed'; end if;
end $$;

-- The building's admin copies the share into the building's own accounts, once.
create or replace function public.book_compound_charge(p_charge uuid, p_category public.category_key)
returns uuid language plpgsql security definer set search_path = '' as $$
declare ch public.compound_charges; e public.compound_expenses; t uuid;
begin
  select * into ch from public.compound_charges where id = p_charge for update;
  if ch.id is null or not public.is_admin_of(ch.building_id) then raise exception 'not allowed'; end if;
  if ch.transaction_id is not null then raise exception 'النصيب ده متسجل قبل كده في حسابات العمارة'; end if;
  select * into e from public.compound_expenses where id = ch.expense_id;
  insert into public.transactions (building_id, category_id, type, date, description, amount, status, created_by)
    values (ch.building_id, (select id from public.expense_categories where key = p_category), 'expense', e.date,
      'نصيب العمارة من الكمبوند: ' || e.description, ch.amount,
      case when ch.paid_at is null then 'Unpaid' else 'Paid' end::public.tx_status, (select auth.uid()))
    returning id into t;
  update public.compound_charges set transaction_id = t where id = p_charge;
  return t;
end $$;

-- At most two managers per compound, like buildings.
create or replace function public.compound_admin_list(p_compound uuid)
returns table (user_id uuid, name text, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select a.user_id, coalesce(p.name, ''), a.user_id = (select auth.uid())
  from public.compound_admins a left join public.profiles p on p.id = a.user_id
  where a.compound_id = p_compound and public.is_compound_admin(p_compound) order by a.created_at
$$;
create or replace function public.add_compound_admin(p_compound uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if not public.is_compound_admin(p_compound) then raise exception 'not allowed'; end if;
  perform 1 from public.compounds where id = p_compound for update;
  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is null then raise exception 'مفيش حساب بالإيميل ده. لازم يعمل حساب الأول'; end if;
  if (select count(*) from public.compound_admins where compound_id = p_compound and user_id <> uid) >= 2 then
    raise exception 'لا يمكن أن يكون للكمبوند أكثر من مديرين اثنين';
  end if;
  insert into public.compound_admins (compound_id, user_id) values (p_compound, uid) on conflict do nothing;
end $$;
create or replace function public.remove_compound_admin(p_compound uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_compound_admin(p_compound) then raise exception 'not allowed'; end if;
  perform 1 from public.compounds where id = p_compound for update;
  if (select count(*) from public.compound_admins where compound_id = p_compound) <= 1 then
    raise exception 'لازم يفضل مدير واحد على الأقل للكمبوند';
  end if;
  delete from public.compound_admins where compound_id = p_compound and user_id = p_user;
end $$;

-- ---------- Public lookups (no sign-in) ----------
-- Spelling-tolerant Arabic text: أ/إ/آ = ا, ة = ه, ى = ي, without diacritics.
create or replace function public.ar_norm(t text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(
    translate(lower(coalesce(t, '')), 'أإآٱةىؤئ', 'ااااهيوي'), '[ـً-ْ]', '', 'g'), '\s+', ' ', 'g'))
$$;

-- Name, area and compound name only. Being found gives no access: joining is still by personal invite.
create or replace function public.search_buildings(p_q text)
returns table (name text, area text, compound_name text, link_code text)
language sql stable security definer set search_path = '' as $$
  select b.name, coalesce(nullif(b.area, ''), c.area, ''), coalesce(c.name, ''), b.link_code
  from public.buildings b left join public.compounds c on c.id = b.compound_id
  where b.searchable and length(public.ar_norm(p_q)) between 2 and 80
    and not exists (
      select 1 from unnest(string_to_array(public.ar_norm(p_q), ' ')) w
      where strpos(public.ar_norm(concat_ws(' ', b.name, b.area, c.name, c.area)), w) = 0)
  order by b.name, b.link_code limit 20
$$;

create or replace function public.building_by_link(p_link text)
returns table (id uuid, name text, area text, compound_name text)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, coalesce(nullif(b.area, ''), c.area, ''), coalesce(c.name, '')
  from public.buildings b left join public.compounds c on c.id = b.compound_id
  where b.link_code = lower(btrim(p_link))
$$;

-- Which building's page an unused invite belongs to.
create or replace function public.invite_link(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select b.link_code from public.invites i join public.buildings b on b.id = i.building_id
  where i.code = upper(btrim(p_code)) and i.used_at is null
$$;

-- ---------- Function permissions ----------
revoke execute on function
  public.has_unit(uuid, text), public.can_vote_as(uuid, text), public.is_compound_admin(uuid), public.in_compound(uuid),
  public.create_compound(text, text, text, text), public.compound_join_code(uuid), public.attach_building(uuid, uuid, text),
  public.detach_building(uuid), public.my_compounds(), public.compound_buildings(uuid), public.compound_charge_list(uuid),
  public.add_compound_expense(uuid, uuid, text, date, numeric, text), public.delete_compound_expense(uuid),
  public.set_compound_charge_paid(uuid, boolean), public.book_compound_charge(uuid, public.category_key),
  public.compound_admin_list(uuid), public.add_compound_admin(uuid, text), public.remove_compound_admin(uuid, uuid),
  public.search_buildings(text), public.building_by_link(text), public.invite_link(text)
  from anon, public;
grant execute on function
  public.has_unit(uuid, text), public.can_vote_as(uuid, text), public.is_compound_admin(uuid), public.in_compound(uuid),
  public.create_compound(text, text, text, text), public.compound_join_code(uuid), public.attach_building(uuid, uuid, text),
  public.detach_building(uuid), public.my_compounds(), public.compound_buildings(uuid), public.compound_charge_list(uuid),
  public.add_compound_expense(uuid, uuid, text, date, numeric, text), public.delete_compound_expense(uuid),
  public.set_compound_charge_paid(uuid, boolean), public.book_compound_charge(uuid, public.category_key),
  public.compound_admin_list(uuid), public.add_compound_admin(uuid, text), public.remove_compound_admin(uuid, uuid),
  public.search_buildings(text), public.building_by_link(text), public.invite_link(text)
  to authenticated;
grant execute on function public.search_buildings(text), public.building_by_link(text), public.invite_link(text) to anon;
revoke execute on function public.sync_main_unit(), public.keep_main_unit(), public.new_link_code(), public.ar_norm(text)
  from anon, authenticated, public;
