-- Receipt numbers handed out by the server (no duplicates between two admins),
-- and exactly one voter key per member: their unit, or their user id only when they have no unit.

create or replace function public.next_receipt_number(p_building uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_admin_of(p_building) then raise exception 'only admins'; end if;
  insert into public.building_settings (building_id, receipt_seq) values (p_building, 1)
    on conflict (building_id) do update set receipt_seq = public.building_settings.receipt_seq + 1, updated_at = now()
    returning receipt_seq into n;
  return n;
end $$;
revoke execute on function public.next_receipt_number(uuid) from anon, public;

create or replace function public.my_voter_key(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce('وحدة ' || public.my_unit(b), (select auth.uid())::text)
$$;

drop policy "members cast own vote" on public.decision_votes;
drop policy "members change own vote" on public.decision_votes;
create policy "members cast own vote" on public.decision_votes for insert to authenticated
  with check (
    public.is_member_of(building_id)
    and voter_key = public.my_voter_key(building_id)
    and exists (select 1 from public.meeting_decisions d where d.id = decision_id and d.building_id = decision_votes.building_id)
  );
create policy "members change own vote" on public.decision_votes for update to authenticated
  using (public.is_member_of(building_id) and voter_key = public.my_voter_key(building_id))
  with check (public.is_member_of(building_id) and voter_key = public.my_voter_key(building_id));
