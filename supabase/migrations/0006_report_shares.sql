-- Public, read-only report links created by admins and revocable at any time.
create table public.report_shares (
  token text primary key default replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  building_id uuid not null references public.buildings (id) on delete cascade,
  from_date date,
  to_date date,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index report_shares_building_idx on public.report_shares (building_id);
alter table public.report_shares enable row level security;
create policy "admins read shares" on public.report_shares for select to authenticated using (public.is_admin_of(building_id));
create policy "admins create shares" on public.report_shares for insert to authenticated
  with check (public.is_admin_of(building_id) and revoked_at is null);
create policy "admins revoke shares" on public.report_shares for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admins delete shares" on public.report_shares for delete to authenticated using (public.is_admin_of(building_id));

-- Anyone with a valid token gets the report (no attachments, no member names).
create or replace function public.shared_report(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'building', jsonb_build_object('name', b.name, 'address', b.address),
    'from', s.from_date, 'to', s.to_date, 'created_at', s.created_at,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', t.date, 'description', t.description, 'type', t.type, 'category', c.key,
        'amount', t.amount, 'status', t.status, 'unit', t.unit_number) order by t.date desc)
      from public.transactions t join public.expense_categories c on c.id = t.category_id
      where t.building_id = s.building_id
        and (s.from_date is null or t.date >= s.from_date)
        and (s.to_date is null or t.date <= s.to_date)
    ), '[]'::jsonb))
  from public.report_shares s join public.buildings b on b.id = s.building_id
  where s.token = p_token and s.revoked_at is null
$$;
revoke execute on function public.shared_report(text) from public;
grant execute on function public.shared_report(text) to anon, authenticated;
