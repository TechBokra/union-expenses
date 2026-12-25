-- A unit that pays what it owed can vote at once, also in the month it pays (0028 counted payments up to the end of last month only).

-- Units that still owe something from before this month. This month's fee is not late yet, but money paid this month settles older debt first.
create or replace function public.units_in_arrears(b uuid) returns table (unit_number text)
language sql stable security definer set search_path = '' as $$
  with cut as (select date_trunc('month', now() at time zone 'Africa/Cairo')::date as this_month),
  paid as (
    select t.unit_number as u, coalesce(sum(t.amount) filter (where c.key = 'building_obligations'), 0) as owner,
      coalesce(sum(t.amount) filter (where c.key is distinct from 'building_obligations'), 0) as residency
    from public.transactions t join public.expense_categories c on c.id = t.category_id, cut
    where t.building_id = b and t.type = 'income' and t.status = 'Paid' and t.unit_number is not null
      and t.date >= cut.this_month and t.date <= (now() at time zone 'Africa/Cairo')::date group by 1
  )
  select d.unit_number from cut, public.unit_dues(b, to_char(cut.this_month - 1, 'YYYY-MM')) d left join paid p on p.u = d.unit_number
  where d.residency > coalesce(p.residency, 0) or d.owner > coalesce(p.owner, 0)
$$;
