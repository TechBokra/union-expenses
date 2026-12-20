-- Phase 4: paid plans (activated by TechBokra by hand), and a summary of all buildings for
-- people who manage several of them.

-- ---------- Who created each building (the account the plan limit applies to) ----------
alter table public.buildings add column if not exists created_by uuid references public.profiles (id) on delete set null;
update public.buildings b set created_by = (
  select m.user_id from public.memberships m
  where m.building_id = b.id and m.role = 'UnionAdmin'
  order by m.created_at limit 1
) where created_by is null;

-- ---------- Plans ----------
create table public.subscriptions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro', 'company')),
  max_buildings int not null default 1 check (max_buildings >= 1),
  active_until date,
  notes text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.subscriptions enable row level security;
create policy "read own plan" on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));
-- No insert/update/delete policies: only set_plan() below changes plans.

-- TechBokra staff who may activate plans.
create table public.platform_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
create policy "staff see themselves" on public.platform_admins for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()))
$$;

-- The plan that applies now: an expired paid plan falls back to free (1 building).
create or replace function public.my_plan()
returns table (plan text, max_buildings int, active_until date, buildings_used int)
language sql stable security definer set search_path = '' as $$
  select
    case when s.plan is null or (s.active_until is not null and s.active_until < current_date) then 'free' else s.plan end,
    case when s.plan is null or (s.active_until is not null and s.active_until < current_date) then 1 else s.max_buildings end,
    s.active_until,
    (select count(*)::int from public.buildings where created_by = (select auth.uid()))
  from (select (select auth.uid()) as uid) me
  left join public.subscriptions s on s.user_id = me.uid
$$;

-- Creating a building now checks the plan.
create or replace function public.create_building(p_name text, p_address text, p_unit_count int, p_admin_contact text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid; lim int; used int;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  select max_buildings, buildings_used into lim, used from public.my_plan();
  if used >= lim then
    raise exception 'PLAN_LIMIT: باقتك الحالية تسمح بـ % عمارة. للترقية تواصل مع تيك بكرة.', lim;
  end if;
  insert into public.buildings (name, address, unit_count, admin_contact, created_by)
    values (p_name, coalesce(p_address, ''), greatest(p_unit_count, 1), coalesce(p_admin_contact, ''), (select auth.uid()))
    returning id into b;
  insert into public.memberships (user_id, building_id, role) values ((select auth.uid()), b, 'UnionAdmin');
  return b;
end $$;

-- Staff: look up an account's plan by email.
create or replace function public.plan_lookup(p_email text)
returns table (user_id uuid, email text, name text, plan text, max_buildings int, active_until date, buildings_used int, notes text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select u.id, u.email::text, coalesce(p.name, ''), coalesce(s.plan, 'free'), coalesce(s.max_buildings, 1), s.active_until,
      (select count(*)::int from public.buildings where created_by = u.id), coalesce(s.notes, '')
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.subscriptions s on s.user_id = u.id
    where lower(u.email) = lower(trim(p_email));
end $$;

-- Staff: activate or change a plan after the customer pays.
create or replace function public.set_plan(p_email text, p_plan text, p_max_buildings int, p_until date, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if p_plan not in ('free', 'pro', 'company') then raise exception 'unknown plan'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'لا يوجد حساب بهذا الإيميل'; end if;
  insert into public.subscriptions (user_id, plan, max_buildings, active_until, notes, updated_at, updated_by)
    values (uid, p_plan, greatest(coalesce(p_max_buildings, 1), 1), p_until, coalesce(p_notes, ''), now(), (select auth.uid()))
    on conflict (user_id) do update set plan = excluded.plan, max_buildings = excluded.max_buildings,
      active_until = excluded.active_until, notes = excluded.notes, updated_at = now(), updated_by = excluded.updated_by;
end $$;

-- ---------- Summary of every building the user manages or audits ----------
create or replace function public.portfolio_summary()
returns table (
  building_id uuid, name text, address text, unit_count int, role public.user_role, is_auditor boolean,
  opening numeric, income numeric, expense numeric, month_income numeric, month_expense numeric, unpaid numeric,
  pending_requests int, open_tickets int, members int, last_activity date
)
language sql stable security invoker set search_path = '' as $$
  select b.id, b.name, b.address, b.unit_count, m.role, m.is_auditor,
    coalesce((s.finance_config ->> 'residencyOpeningBalance')::numeric, 0)
      + coalesce((s.finance_config ->> 'buildingOpeningBalance')::numeric, 0),
    coalesce(t.income, 0), coalesce(t.expense, 0), coalesce(t.month_income, 0), coalesce(t.month_expense, 0), coalesce(t.unpaid, 0),
    (select count(*)::int from public.payment_requests r where r.building_id = b.id and r.status = 'pending'),
    (select count(*)::int from public.maintenance_tickets k where k.building_id = b.id and k.status <> 'resolved'),
    (select count(*)::int from public.memberships x where x.building_id = b.id),
    t.last_date
  from public.memberships m
  join public.buildings b on b.id = m.building_id
  left join public.building_settings s on s.building_id = b.id
  left join lateral (
    select
      sum(amount) filter (where type = 'income' and status = 'Paid') as income,
      sum(amount) filter (where type = 'expense' and status = 'Paid') as expense,
      sum(amount) filter (where type = 'income' and status = 'Paid' and date >= date_trunc('month', current_date)) as month_income,
      sum(amount) filter (where type = 'expense' and status = 'Paid' and date >= date_trunc('month', current_date)) as month_expense,
      sum(amount) filter (where type = 'expense' and status = 'Unpaid') as unpaid,
      max(date) as last_date
    from public.transactions tx where tx.building_id = b.id
  ) t on true
  where m.user_id = (select auth.uid()) and (m.role = 'UnionAdmin' or m.is_auditor)
  order by b.name
$$;

revoke execute on function public.is_platform_admin() from anon, public;
revoke execute on function public.my_plan() from anon, public;
revoke execute on function public.plan_lookup(text) from anon, public;
revoke execute on function public.set_plan(text, text, int, date, text) from anon, public;
revoke execute on function public.portfolio_summary() from anon, public;
revoke execute on function public.create_building(text, text, int, text) from anon, public;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.my_plan() to authenticated;
grant execute on function public.plan_lookup(text) to authenticated;
grant execute on function public.set_plan(text, text, int, date, text) to authenticated;
grant execute on function public.portfolio_summary() to authenticated;
grant execute on function public.create_building(text, text, int, text) to authenticated;
