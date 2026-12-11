-- Review fixes for 0010: serialize create_building per account; bound monthly totals to this month.

create or replace function public.create_building(p_name text, p_address text, p_unit_count int, p_admin_contact text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid; lim int; used int;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  -- One creation at a time per account, so two parallel requests can't both pass the limit.
  perform pg_advisory_xact_lock(hashtext('create_building:' || (select auth.uid())::text));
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
      sum(amount) filter (where type = 'income' and status = 'Paid' and date >= date_trunc('month', current_date) and date < date_trunc('month', current_date) + interval '1 month') as month_income,
      sum(amount) filter (where type = 'expense' and status = 'Paid' and date >= date_trunc('month', current_date) and date < date_trunc('month', current_date) + interval '1 month') as month_expense,
      sum(amount) filter (where type = 'expense' and status = 'Unpaid') as unpaid,
      max(date) as last_date
    from public.transactions tx where tx.building_id = b.id
  ) t on true
  where m.user_id = (select auth.uid()) and (m.role = 'UnionAdmin' or m.is_auditor)
  order by b.name
$$;
