-- A building's records in one answer instead of about twenty. Both functions run as the caller, so the usual row rules apply.

create or replace function public.building_ops(p_building uuid) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare admin boolean := public.is_admin_of(p_building);
begin
  -- Every unit gets a row with a random private access code.
  if admin and exists (
    select 1 from public.buildings b, generate_series(1, b.unit_count) g
    where b.id = p_building and not exists (select 1 from public.unit_details t where t.building_id = p_building and t.unit_number = g::text)
  ) then
    perform public.ensure_unit_details(p_building);
  end if;
  return jsonb_build_object(
    'is_admin', admin,
    'unit_details', (select coalesce(jsonb_agg(to_jsonb(t) order by t.unit_number), '[]') from public.unit_details t where t.building_id = p_building),
    'payment_requests', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.payment_requests t where t.building_id = p_building),
    'special_assessments', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.special_assessments t where t.building_id = p_building),
    'maintenance_tickets', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.maintenance_tickets t where t.building_id = p_building),
    'service_contacts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.service_contacts t where t.building_id = p_building),
    'board_members', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.board_members t where t.building_id = p_building),
    'meeting_decisions', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.meeting_decisions t where t.building_id = p_building),
    'announcement_comments', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.announcement_comments t where t.building_id = p_building),
    'vault_transfers', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.vault_transfers t where t.building_id = p_building),
    'cash_counts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.cash_counts t where t.building_id = p_building),
    'budgets', (select coalesce(jsonb_agg(to_jsonb(t) order by t.year desc, t.id), '[]') from public.budgets t where t.building_id = p_building),
    'recurring_expenses', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]') from public.recurring_expenses t where t.building_id = p_building),
    'decision_votes', (select coalesce(jsonb_agg(to_jsonb(t) order by t.decision_id, t.voter_key), '[]') from public.decision_votes t where t.building_id = p_building),
    'expense_approvals', (select coalesce(jsonb_agg(to_jsonb(t) order by t.tx_id), '[]') from public.expense_approvals t where t.building_id = p_building),
    'building_settings', (select to_jsonb(t) from public.building_settings t where t.building_id = p_building),
    'tx_meta', (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(t)) - 'building_id' order by t.tx_id), '[]') from public.building_tx_meta(p_building) t)
  );
end $$;

create or replace function public.building_transactions(p_building uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(t)) order by t.id), '[]') from public.transactions t where t.building_id = p_building
$$;

revoke all on function public.building_ops(uuid), public.building_transactions(uuid) from public, anon;
grant execute on function public.building_ops(uuid), public.building_transactions(uuid) to authenticated;
