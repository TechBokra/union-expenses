-- Phase 0 hardening.
-- 1) These helpers are only used inside RLS policies for signed-in users and
--    inside SECURITY DEFINER functions, so anonymous visitors don't need them.
revoke execute on function public.can_inspect(uuid) from anon, public;
revoke execute on function public.my_unit(uuid) from anon, public;
revoke execute on function public.my_voter_key(uuid) from anon, public;
grant execute on function public.can_inspect(uuid) to authenticated;
grant execute on function public.my_unit(uuid) to authenticated;
grant execute on function public.my_voter_key(uuid) to authenticated;

-- 2) Covering indexes for foreign keys flagged by the Supabase advisor.
create index if not exists announcement_comments_author_idx on public.announcement_comments (author_id);
create index if not exists announcement_comments_building_idx on public.announcement_comments (building_id);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id);
create index if not exists board_members_building_idx on public.board_members (building_id);
create index if not exists buildings_created_by_idx on public.buildings (created_by);
create index if not exists decision_votes_building_idx on public.decision_votes (building_id);
create index if not exists decision_votes_user_idx on public.decision_votes (user_id);
create index if not exists invites_created_by_idx on public.invites (created_by);
create index if not exists invites_used_by_idx on public.invites (used_by);
create index if not exists maintenance_tickets_expense_tx_idx on public.maintenance_tickets (expense_tx_id);
create index if not exists maintenance_tickets_reported_by_idx on public.maintenance_tickets (reported_by_id);
create index if not exists meeting_decisions_building_idx on public.meeting_decisions (building_id);
create index if not exists payment_requests_submitted_by_idx on public.payment_requests (submitted_by_id);
create index if not exists payment_requests_transaction_idx on public.payment_requests (transaction_id);
create index if not exists report_shares_created_by_idx on public.report_shares (created_by);
create index if not exists service_contacts_building_idx on public.service_contacts (building_id);
create index if not exists special_assessments_building_idx on public.special_assessments (building_id);
create index if not exists subscriptions_updated_by_idx on public.subscriptions (updated_by);
create index if not exists transactions_contractor_idx on public.transactions (contractor_id);
create index if not exists transactions_created_by_idx on public.transactions (created_by);
