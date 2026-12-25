-- One side deals with each unit (its owner or its tenant), fees keep their history, units can be left out of an item,
-- and an announcement or a claim can be meant for some of the units only.
-- The app version that was live before this migration keeps working on top of it.

-- ---------- 1) Who deals with a unit ----------
-- unit_details.occupancy = 'rented' means the tenant; anything else means the owner. The owner's account stays linked to a rented
-- unit: under law 4/1996 the owner is still the member and still owes the owner's share.
-- A unit with a tenant's account is a rented one, whatever a page opened earlier still thinks. end_tenancy() is the way out.
create or replace function public.keep_rented() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.occupancy <> 'rented' and exists (select 1 from public.membership_units x
      where x.building_id = new.building_id and x.unit_number = new.unit_number and x.occupant_type = 'tenant') then
    new.occupancy := 'rented';
  end if;
  return new;
end $$;
create trigger unit_details_keep_rented before insert or update of occupancy on public.unit_details
  for each row execute function public.keep_rented();

create or replace function public.tenant_moved_in() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.occupant_type = 'tenant' then
    insert into public.unit_details (building_id, unit_number, occupancy) values (new.building_id, new.unit_number, 'rented')
      on conflict (building_id, unit_number) do update set occupancy = 'rented' where public.unit_details.occupancy <> 'rented';
  end if;
  return null;
end $$;
create trigger membership_units_tenant after insert or update of occupant_type on public.membership_units
  for each row execute function public.tenant_moved_in();

-- The tenant left: their accounts let go of the unit and stay in the building. Payments and dues of the unit are untouched.
create or replace function public.end_tenancy(p_building uuid, p_unit text, p_occupancy text) returns int
language plpgsql security definer set search_path = '' as $$
declare names text; n int;
begin
  if not public.is_admin_of(p_building) then raise exception 'not allowed'; end if;
  if p_occupancy not in ('owner_occupied', 'vacant') then raise exception 'unknown occupancy'; end if;
  with gone as (
    delete from public.membership_units x where x.building_id = p_building and x.unit_number = p_unit and x.occupant_type = 'tenant' returning x.user_id)
  select count(*), string_agg(coalesce(nullif(p.name, ''), 'مستأجر'), '، ') into n, names from gone g left join public.profiles p on p.id = g.user_id;
  if n > 0 then
    insert into public.audit_logs (building_id, actor_id, actor_name, actor_role, action, target, details, by_server)
      values (p_building, (select auth.uid()), public.actor_name(p_building), public.actor_role(p_building), 'انتهاء إيجار وحدة', 'وحدة ' || p_unit, left('المستأجر: ' || names, 2000), true);
  end if;
  update public.unit_details set occupancy = p_occupancy where building_id = p_building and unit_number = p_unit;
  return n;
end $$;

-- Is this person the one to deal with about the unit? While it is rented, the owner's share is the owner's business and the rest is
-- the tenant's. A side that has no account yet is covered by the other one, so nothing goes unseen.
create or replace function public.person_deals_with(p_user uuid, b uuid, u text, owner_side boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(bool_or(x.user_id = p_user and (
      not exists (select 1 from public.unit_details d where d.building_id = b and d.unit_number = u and d.occupancy = 'rented')
      or (x.occupant_type is not distinct from 'owner') = owner_side
      or not exists (select 1 from public.membership_units y where y.building_id = b and y.unit_number = u
        and (y.occupant_type is not distinct from 'owner') = owner_side))), false)
  from public.membership_units x where x.building_id = b and x.unit_number = u and x.user_id = p_user
$$;
create or replace function public.deals_with(b uuid, u text, owner_side boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.person_deals_with((select auth.uid()), b, u, owner_side)
$$;

alter policy "inspect or own unit payment requests" on public.payment_requests
  using (public.can_inspect(building_id) or (public.is_member_of(building_id) and submitted_by_id = (select auth.uid()))
    or public.deals_with(building_id, unit_number, fund_key = 'building_obligations'));
-- A transfer's picture is seen by whoever sees the transfer. The uploader sees it before its row is saved.
create index payment_requests_proof_idx on public.payment_requests (proof_path) where proof_path is not null;
alter policy "read unit proofs" on storage.objects
  using (
    bucket_id = 'attachments' and (storage.foldername(name))[2] = '_proofs'
    and (public.can_inspect(((storage.foldername(name))[1])::uuid)
         or (owner_id = (select auth.uid())::text and public.is_member_of(((storage.foldername(name))[1])::uuid))
         or exists (select 1 from public.payment_requests r where r.proof_path = objects.name))
  );

-- ---------- 2) Groups of units ----------
create table public.unit_groups (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  unit_numbers text[] not null check (cardinality(unit_numbers) between 1 and 2000 and length(array_to_string(unit_numbers, ',')) <= 20000),
  created_at timestamptz not null default now(),
  unique (building_id, id)
);
alter table public.unit_groups enable row level security;

create or replace function public.person_sees_group(p_user uuid, b uuid, g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select g is null or exists (select 1 from public.memberships m where m.user_id = p_user and m.building_id = b and (
    m.role = 'UnionAdmin' or m.is_auditor
    or (m.role <> 'Contractor' and exists (select 1 from public.unit_groups k join public.membership_units x
      on x.building_id = k.building_id and x.unit_number = any (k.unit_numbers) where k.building_id = b and k.id = g and x.user_id = p_user))))
$$;
create or replace function public.sees_group(b uuid, g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select g is null or public.person_sees_group((select auth.uid()), b, g)
$$;

create policy "group members read groups" on public.unit_groups for select to authenticated using (public.sees_group(building_id, id));
create policy "admin adds groups" on public.unit_groups for insert to authenticated with check (public.is_admin_of(building_id));
create policy "admin edits groups" on public.unit_groups for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin removes groups" on public.unit_groups for delete to authenticated using (public.is_admin_of(building_id));

-- The pair of columns keeps a group inside its own building. A group in use can't be deleted: what was private never turns public.
alter table public.announcements add column group_id uuid, add foreign key (building_id, group_id) references public.unit_groups (building_id, id);
alter table public.notifications add column group_id uuid, add column for_owner boolean not null default false,
  add foreign key (building_id, group_id) references public.unit_groups (building_id, id);
alter table public.special_assessments add column group_id uuid, add column item text not null default '' check (length(item) <= 60),
  add foreign key (building_id, group_id) references public.unit_groups (building_id, id);
create index announcements_group_idx on public.announcements (building_id, group_id) where group_id is not null;
create index notifications_group_idx on public.notifications (building_id, group_id) where group_id is not null;
create index special_assessments_group_idx on public.special_assessments (building_id, group_id) where group_id is not null;

alter policy "members read announcements" on public.announcements
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor' and public.sees_group(building_id, group_id));
alter policy "members read their notifications" on public.notifications
  using (public.is_member_of(building_id) and (public.is_admin_of(building_id) or (not for_admins and public.sees_group(building_id, group_id)
    and (unit_number is null or public.deals_with(building_id, unit_number, for_owner)))));
-- Whoever has a share in a claim always sees it, even after the group changed.
alter policy "members read assessments" on public.special_assessments
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor' and (public.sees_group(building_id, group_id)
    or exists (select 1 from public.membership_units x
      where x.user_id = (select auth.uid()) and x.building_id = special_assessments.building_id and special_assessments.per_unit ? x.unit_number)));

create or replace function public.sees_announcement(b uuid, a text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.announcements n where n.building_id = b and public.sees_group(b, n.group_id)
    and n.id = case when a ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then a::uuid end)
$$;
alter policy "members read comments" on public.announcement_comments
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor' and public.sees_announcement(building_id, announcement_id));
alter policy "members write own comments" on public.announcement_comments
  with check (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor' and author_id = (select auth.uid())
    and public.sees_announcement(building_id, announcement_id));

-- ---------- 3) What the server tells people ----------
create or replace function public.notify_announcement() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (building_id, group_id, title, body) values (new.building_id, new.group_id, 'إعلان جديد: ' || new.title, new.body);
  return new;
end $$;

create or replace function public.notify_transaction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.type = 'income' and new.unit_number is not null then
    insert into public.notifications (building_id, unit_number, for_owner, title, body)
      values (new.building_id, new.unit_number, exists (select 1 from public.expense_categories c where c.id = new.category_id and c.key = 'building_obligations'),
        'تم تسجيل دفعة لشقتك', new.description || ' · ' || new.amount || ' ج.م');
  elsif new.type = 'expense' then
    insert into public.notifications (building_id, title, body, link)
      values (new.building_id, 'مصروف جديد', new.description || ' · ' || new.amount || ' ج.م', '/transactions');
  end if;
  return new;
end $$;

-- As in 0020; in a rented unit the answer goes to the side that reported.
create or replace function public.notify_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  if tg_op = 'INSERT' then
    if not public.is_admin_of(new.building_id) then
      insert into public.notifications (building_id, for_admins, title, body, link)
        values (new.building_id, true, 'بلاغ صيانة جديد', new.title || coalesce(' · وحدة ' || nullif(new.unit_number, ''), ''), '/maintenance');
    end if;
  elsif new.status <> old.status and new.status <> 'new' then
    u := coalesce(nullif(new.unit_number, ''),
      (select unit_number from public.memberships where user_id = new.reported_by_id and building_id = new.building_id));
    if u is not null then
      insert into public.notifications (building_id, unit_number, for_owner, title, body, link)
        values (new.building_id, u, exists (select 1 from public.membership_units x
            where x.user_id = new.reported_by_id and x.building_id = new.building_id and x.unit_number = u and x.occupant_type = 'owner'),
          case new.status when 'resolved' then 'البلاغ اتصلح' else 'بدأنا الشغل على البلاغ' end, new.title, '/maintenance');
    end if;
  end if;
  return new;
end $$;

-- As in 0021, plus groups and the two sides of a rented unit.
create or replace function public.push_job(p_secret text, p_ids uuid[], p_test text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('public', c.vapid_public, 'private', c.vapid_private, 'messages', coalesce((
    select jsonb_agg(m) from (
      select s.endpoint, s.p256dh, s.auth, n.title, b.name || case when n.body = '' then '' else E'\n' || left(n.body, 400) end as body,
        coalesce(nullif(n.link, ''), case when n.unit_number is null then '/notifications' else '/' end) || case when n.link like '%?%' then '&b=' else '?b=' end || n.building_id as url, n.id as tag
      from public.notifications n
      join public.buildings b on b.id = n.building_id
      join public.memberships m on m.building_id = n.building_id
      join public.push_subscriptions s on s.user_id = m.user_id
      where n.id = any (p_ids) and m.user_id is distinct from n.actor_id
        and not exists (select 1 from public.account_blocks k where k.user_id = m.user_id)
        and case when n.for_admins then m.role = 'UnionAdmin'
          when n.unit_number is null then public.person_sees_group(m.user_id, n.building_id, n.group_id)
          else public.person_deals_with(m.user_id, n.building_id, n.unit_number, n.for_owner) end
      union all
      select s.endpoint, s.p256dh, s.auth, 'الإشعارات شغالة', 'هيوصلك هنا الجديد في عمارتك.', '/', null
      from public.push_subscriptions s where s.endpoint = p_test
      union all
      select s.endpoint, s.p256dh, s.auth, 'النسخ الاحتياطي متأخر', 'بقاله أكتر من أسبوع من غير نسخة سليمة. افتح إدارة الموقع وشوف السبب.', '/platform?tab=backup', null
      from public.push_subscriptions s join public.platform_admins a on a.user_id = s.user_id where p_test = 'staff:backup-late'
    ) m), '[]'))
  from public.push_config c where c.secret = p_secret
$$;

-- ---------- 4) Units left out of an item ----------
create table public.item_exemptions (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  -- Keys from src/services/expenseItems.ts.
  items text[] not null check (cardinality(items) between 1 and 40 and length(array_to_string(items, ',')) <= 2000),
  unit_numbers text[] not null check (cardinality(unit_numbers) between 1 and 2000 and length(array_to_string(unit_numbers, ',')) <= 20000),
  reason text not null default '' check (length(reason) <= 500),
  -- The day the general assembly agreed. The law itself frees no unit, so the app reminds when this is empty.
  decided_on date,
  created_at timestamptz not null default now()
);
create index item_exemptions_building_idx on public.item_exemptions (building_id);
alter table public.item_exemptions enable row level security;
create policy "members read exemptions" on public.item_exemptions for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor');
create policy "admin adds exemptions" on public.item_exemptions for insert to authenticated with check (public.is_admin_of(building_id));
create policy "admin edits exemptions" on public.item_exemptions for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin removes exemptions" on public.item_exemptions for delete to authenticated using (public.is_admin_of(building_id));

-- ---------- 5) A new fee doesn't change the months before it ----------
-- One line per change: the fee that was due up to and including until_month. After the last line the current fee applies.
create table public.unit_fee_history (
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text not null check (length(unit_number) <= 50),
  fund text not null check (fund in ('residency', 'owner')),
  until_month text not null check (until_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  fee numeric(12, 2) not null check (fee >= 0),
  primary key (building_id, unit_number, fund, until_month)
);
alter table public.unit_fee_history enable row level security;
create policy "inspect or own fee history" on public.unit_fee_history for select to authenticated
  using (public.can_inspect(building_id) or public.has_unit(building_id, unit_number));

create or replace function public.last_month() returns text
language sql stable set search_path = '' as $$ select to_char((now() at time zone 'Africa/Cairo') - interval '1 month', 'YYYY-MM') $$;

-- Only the first change in a month counts: what was due before it. A fee set for the first time (from zero) applies from the start.
create or replace function public.keep_old_fee() returns trigger
language plpgsql security definer set search_path = '' as $$
declare was numeric := case tg_argv[0] when 'residency' then (to_jsonb(old) ->> 'monthly_fee')::numeric else (to_jsonb(old) ->> 'owner_fee')::numeric end;
begin
  if was > 0 then
    insert into public.unit_fee_history values (old.building_id, old.unit_number, tg_argv[0], public.last_month(), was) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger units_keep_fee after update on public.units
  for each row when (old.monthly_fee is distinct from new.monthly_fee) execute function public.keep_old_fee('residency');
create trigger unit_details_keep_fee after update on public.unit_details
  for each row when (old.owner_fee is distinct from new.owner_fee) execute function public.keep_old_fee('owner');

-- Saves the fees of many units together. p_rows: [{"unit": "1", "residency": 300, "owner": 50}].
-- p_from_start: the new fees also replace the ones of past months; otherwise they start this month.
create or replace function public.save_unit_fees(p_building uuid, p_rows jsonb, p_from_start boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; was_r numeric; was_o numeric;
begin
  if not public.is_admin_of(p_building) then raise exception 'not allowed'; end if;
  for r in select * from jsonb_to_recordset(p_rows) x(unit text, residency numeric, owner numeric) loop
    if r.unit is null or r.residency is null or r.owner is null or r.residency < 0 or r.owner < 0 then raise exception 'المبلغ مش صحيح'; end if;
    select monthly_fee into was_r from public.units where building_id = p_building and unit_number = r.unit for update;
    select owner_fee into was_o from public.unit_details where building_id = p_building and unit_number = r.unit for update;
    if coalesce(was_r, 0) <> r.residency then
      insert into public.units (building_id, unit_number, monthly_fee) values (p_building, r.unit, r.residency)
        on conflict (building_id, unit_number) do update set monthly_fee = excluded.monthly_fee;
      if p_from_start then
        delete from public.unit_fee_history where building_id = p_building and unit_number = r.unit and fund = 'residency';
      elsif coalesce(was_r, 0) = 0 then
        insert into public.unit_fee_history values (p_building, r.unit, 'residency', public.last_month(), 0) on conflict do nothing;
      end if;
    end if;
    if coalesce(was_o, 0) <> r.owner then
      insert into public.unit_details (building_id, unit_number, owner_fee) values (p_building, r.unit, r.owner)
        on conflict (building_id, unit_number) do update set owner_fee = excluded.owner_fee;
      if p_from_start then
        delete from public.unit_fee_history where building_id = p_building and unit_number = r.unit and fund = 'owner';
      elsif coalesce(was_o, 0) = 0 then
        insert into public.unit_fee_history values (p_building, r.unit, 'owner', public.last_month(), 0) on conflict do nothing;
      end if;
    end if;
  end loop;
end $$;

-- What every unit still owes at the end of a month, exactly as computeUnitArrears() in the app works it out. For the server's own use.
create or replace function public.unit_dues(p_building uuid, p_month text) returns table (unit_number text, residency numeric, owner numeric)
language sql stable security definer set search_path = '' as $$
  with span as (
    select least(coalesce(
        (select s.billing_start from public.building_settings s where s.building_id = p_building and s.billing_start ~ '^\d{4}-\d{2}$'),
        (select to_char(min(t.date), 'YYYY-MM') from public.transactions t where t.building_id = p_building)), p_month) as first
  ), months as (
    select to_char(g, 'YYYY-MM') as m from span, generate_series((first || '-01')::timestamp, (p_month || '-01')::timestamp, interval '1 month') g
  ), all_units as (
    select g::text as u from public.buildings b, generate_series(1, b.unit_count) g where b.id = p_building
  ), fees as (
    select a.u, f.fund, sum(coalesce((select h.fee from public.unit_fee_history h
        where h.building_id = p_building and h.unit_number = a.u and h.fund = f.fund and h.until_month >= m.m order by h.until_month limit 1), f.fee, 0)) as due
    from all_units a
    cross join lateral (values
      ('residency', (select x.monthly_fee from public.units x where x.building_id = p_building and x.unit_number = a.u)),
      ('owner', (select d.owner_fee from public.unit_details d where d.building_id = p_building and d.unit_number = a.u))) f(fund, fee)
    cross join months m group by a.u, f.fund
  ), paid as (
    select t.unit_number as u, case when c.key = 'building_obligations' then 'owner' else 'residency' end as fund, sum(t.amount) as amount
    from public.transactions t join public.expense_categories c on c.id = t.category_id, span
    where t.building_id = p_building and t.type = 'income' and t.status = 'Paid' and t.unit_number is not null
      and to_char(t.date, 'YYYY-MM') between span.first and p_month group by 1, 2
  ), claims as (
    select e.key as u, sum(e.value::numeric) as amount from public.special_assessments s, jsonb_each_text(s.per_unit) e
    where s.building_id = p_building and to_char(s.date, 'YYYY-MM') <= p_month and e.value::numeric > 0 group by 1
  )
  select a.u,
    greatest(0, round((select due from fees f where f.u = a.u and f.fund = 'residency') + coalesce(d.residency_opening_arrears, 0)
      - coalesce((select amount from paid p where p.u = a.u and p.fund = 'residency'), 0), 2)),
    greatest(0, round((select due from fees f where f.u = a.u and f.fund = 'owner') + coalesce(d.owner_opening_arrears, 0)
      + coalesce((select amount from claims c where c.u = a.u), 0) - coalesce((select amount from paid p where p.u = a.u and p.fund = 'owner'), 0), 2))
  from all_units a left join public.unit_details d on d.building_id = p_building and d.unit_number = a.u
$$;

-- ---------- 6) What units elsewhere in the city pay ----------
-- An average of buildings, never one building: at least five others that really use the app, each with five units or more
-- of the kind, rounded to ten pounds. The caller's own buildings are left out, so nothing can be worked out by subtraction.
create or replace function public.fee_guide(p_building uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_inspect(p_building) then raise exception 'not allowed'; end if;
  return (
    with kinds as (
      select d.building_id, d.unit_type, f.fund, avg(f.fee) as fee
      from public.unit_details d join public.buildings b on b.id = d.building_id
      left join public.units u on u.building_id = d.building_id and u.unit_number = d.unit_number
      cross join lateral (values ('residency', u.monthly_fee), ('owner', d.owner_fee)) f(fund, fee)
      where f.fee > 0 and b.created_at < now() - interval '30 days'
        and not exists (select 1 from public.memberships m where m.building_id = b.id and m.user_id = (select auth.uid()))
        and exists (select 1 from public.transactions t where t.building_id = b.id and t.type = 'income' and t.status = 'Paid'
          and t.unit_number is not null and t.date > current_date - 90)
      group by 1, 2, 3 having count(*) >= 5
    ), averages as (
      select unit_type, fund, round(avg(fee), -1) as fee, count(*) as buildings from kinds group by 1, 2 having count(*) >= 5
    )
    select coalesce(jsonb_agg(jsonb_build_object('unitType', unit_type, 'fund', fund, 'fee', fee, 'buildings', buildings) order by unit_type, fund), '[]') from averages);
end $$;
alter table public.site_content drop constraint site_content_key_check;
alter table public.site_content add constraint site_content_key_check check (key in ('home', 'policy', 'contact', 'city', 'fees'));

-- ---------- 7) The records in one answer ----------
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
    'unit_fee_history', (select coalesce(jsonb_agg(to_jsonb(t) - 'building_id' order by t.unit_number, t.fund, t.until_month), '[]') from public.unit_fee_history t where t.building_id = p_building),
    'unit_groups', (select coalesce(jsonb_agg(to_jsonb(t) order by t.name, t.id), '[]') from public.unit_groups t where t.building_id = p_building),
    'item_exemptions', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from public.item_exemptions t where t.building_id = p_building),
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

-- As in 0022, plus the fee history of the unit and the items it is left out of.
create or replace function public.unit_statement(p_building uuid, p_unit text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d public.unit_details;
begin
  select * into d from public.unit_details
    where building_id = p_building and unit_number = p_unit and access_code = upper(trim(p_code));
  if not found or length(coalesce(p_code, '')) < 10 then return null; end if;
  return jsonb_build_object(
    'building', (select jsonb_build_object('id', b.id, 'name', b.name, 'address', b.address, 'unitCount', b.unit_count, 'adminContact', b.admin_contact)
                 from public.buildings b where b.id = p_building),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'key', c.key, 'name', c.name)), '[]'::jsonb) from public.expense_categories c),
    'unit', (select jsonb_build_object('areaM2', u.area_m2, 'monthlyFee', u.monthly_fee) from public.units u
             where u.building_id = p_building and u.unit_number = p_unit),
    'details', jsonb_build_object('ownerFee', d.owner_fee, 'occupancy', d.occupancy, 'unitType', d.unit_type,
               'residencyOpeningArrears', d.residency_opening_arrears, 'ownerOpeningArrears', d.owner_opening_arrears,
               'ownerName', d.owner_name, 'tenantName', d.tenant_name, 'accessCode', d.access_code),
    'feeHistory', (select coalesce(jsonb_agg(jsonb_build_object('unitNumber', h.unit_number, 'fund', h.fund, 'untilMonth', h.until_month, 'fee', h.fee) order by h.fund, h.until_month), '[]'::jsonb)
                   from public.unit_fee_history h where h.building_id = p_building and h.unit_number = p_unit),
    'exemptions', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'buildingId', x.building_id, 'items', x.items, 'unitNumbers', jsonb_build_array(p_unit),
                     'reason', x.reason, 'decidedOn', x.decided_on) order by x.created_at), '[]'::jsonb)
                   from public.item_exemptions x where x.building_id = p_building and p_unit = any (x.unit_numbers)),
    'settings', (select jsonb_build_object('financeConfig', s.finance_config, 'billingStart', s.billing_start)
                 from public.building_settings s where s.building_id = p_building),
    'transactions', (select coalesce(jsonb_agg(jsonb_build_object(
                       'id', t.id, 'buildingId', t.building_id, 'categoryId', t.category_id, 'type', t.type, 'date', t.date,
                       'description', t.description, 'amount', t.amount, 'status', t.status, 'unitNumber', t.unit_number,
                       'createdBy', '', 'createdAt', t.created_at) order by t.date desc), '[]'::jsonb)
                     from public.transactions t where t.building_id = p_building and t.unit_number = p_unit),
    'txMeta', (select coalesce(jsonb_object_agg(m.tx_id, jsonb_build_object('txId', m.tx_id, 'paymentMethod', m.payment_method,
                 'vault', m.vault, 'receiptNumber', m.receipt_number, 'referenceCode', m.reference_code, 'paidByName', m.paid_by_name)), '{}'::jsonb)
               from public.tx_meta m join public.transactions t on t.id = m.tx_id
               where m.building_id = p_building and t.unit_number = p_unit),
    'specialAssessments', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'buildingId', a.building_id, 'title', a.title,
                 'date', a.date, 'totalAmount', a.total_amount, 'splitMode', a.split_mode, 'targetScope', a.target_scope, 'item', a.item,
                 'perUnit', case when a.per_unit ? p_unit then jsonb_build_object(p_unit, a.per_unit -> p_unit) else '{}'::jsonb end, 'createdBy', '', 'createdAt', a.created_at)), '[]'::jsonb)
               from public.special_assessments a where a.building_id = p_building and a.per_unit ? p_unit)
  );
end $$;

-- ---------- 8) The log ----------
create or replace function public.field_label(c text) returns text language sql immutable set search_path = '' as $$
  select coalesce((jsonb_build_object('amount', 'المبلغ', 'date', 'التاريخ', 'description', 'الوصف', 'status', 'الحالة', 'type', 'النوع',
    'unit_number', 'الوحدة', 'monthly_fee', 'الاشتراك', 'area_m2', 'المساحة', 'role', 'الدور', 'is_auditor', 'مراجع حسابات', 'name', 'الاسم',
    'address', 'العنوان', 'unit_count', 'عدد الوحدات', 'admin_contact', 'رقم الإدارة', 'searchable', 'الظهور في البحث', 'billing_start', 'بداية الحساب',
    'finance_config', 'الأرصدة وقنوات السداد', 'owner_fee', 'اشتراك المالك', 'residency_opening_arrears', 'متأخرات سابقة على الساكن',
    'owner_opening_arrears', 'متأخرات سابقة على المالك', 'total_amount', 'الإجمالي', 'per_unit', 'نصيب الوحدات', 'title', 'العنوان',
    'receipt_number', 'رقم الإيصال', 'reference_code', 'رقم التحويل', 'vault', 'مكان الفلوس', 'payment_method', 'طريقة الدفع',
    'contractor_name', 'الفني', 'rejection_reason', 'سبب الرفض', 'estimated_cost', 'التكلفة المتوقعة', 'fund', 'الصندوق',
    'item', 'البند', 'supplier', 'المورّد', 'recurring_month', 'شهر المصروف المتكرر')
    || jsonb_build_object('occupancy', 'الوحدة مع', 'unit_numbers', 'الوحدات', 'items', 'البنود', 'reason', 'السبب', 'decided_on', 'قرار الجمعية')) ->> c, c)
$$;
create or replace function public.value_label(v text) returns text language sql immutable set search_path = '' as $$
  select coalesce(jsonb_build_object('Paid', 'مدفوع', 'Unpaid', 'غير مدفوع', 'income', 'إيراد', 'expense', 'مصروف', 'pending', 'مستني المراجعة',
    'approved', 'معتمد', 'rejected', 'مرفوض', 'new', 'جديد', 'in_progress', 'شغالين عليه', 'resolved', 'اتصلح', 'UnionAdmin', 'مدير الاتحاد',
    'Resident', 'ساكن', 'Contractor', 'مقاول', 'true', 'نعم', 'false', 'لا',
    'owner_occupied', 'المالك', 'rented', 'مستأجر', 'vacant', 'مقفولة') ->> v, v)
$$;
drop trigger unit_details_log on public.unit_details;
create trigger unit_details_log after update on public.unit_details for each row
  execute function public.log_change('بيانات وحدة', 'unit_number', 'occupancy', 'owner_fee', 'residency_opening_arrears', 'owner_opening_arrears');
create trigger unit_groups_log after insert or update or delete on public.unit_groups for each row
  execute function public.log_change('مجموعة وحدات', 'name', 'name', 'unit_numbers');
create trigger item_exemptions_log after insert or update or delete on public.item_exemptions for each row
  execute function public.log_change('استثناء من بند', 'reason', 'items', 'unit_numbers', 'reason', 'decided_on');

create trigger unit_groups_limit after insert on public.unit_groups referencing new table as added for each statement execute function public.limit_per_building(100);
create trigger item_exemptions_limit after insert on public.item_exemptions referencing new table as added for each statement execute function public.limit_per_building(100);
create trigger unit_fee_history_limit after insert on public.unit_fee_history referencing new table as added for each statement execute function public.limit_per_building(100000);

-- ---------- 9) Units that already have a tenant's account ----------
insert into public.unit_details (building_id, unit_number, occupancy)
  select distinct x.building_id, x.unit_number, 'rented' from public.membership_units x where x.occupant_type = 'tenant'
  on conflict (building_id, unit_number) do update set occupancy = 'rented' where public.unit_details.occupancy <> 'rented';

-- ---------- 10) Rights ----------
revoke all on public.unit_groups, public.item_exemptions, public.unit_fee_history from anon, authenticated;
grant select, insert, update, delete on public.unit_groups, public.item_exemptions to authenticated;
grant select on public.unit_fee_history to authenticated;
revoke all on function public.keep_rented(), public.tenant_moved_in(), public.keep_old_fee(), public.last_month(), public.unit_dues(uuid, text),
  public.person_deals_with(uuid, uuid, text, boolean), public.person_sees_group(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.end_tenancy(uuid, text, text), public.save_unit_fees(uuid, jsonb, boolean), public.fee_guide(uuid),
  public.deals_with(uuid, text, boolean), public.sees_group(uuid, uuid), public.sees_announcement(uuid, text) from public, anon;
grant execute on function public.end_tenancy(uuid, text, text), public.save_unit_fees(uuid, jsonb, boolean), public.fee_guide(uuid),
  public.deals_with(uuid, text, boolean), public.sees_group(uuid, uuid), public.sees_announcement(uuid, text) to authenticated;
notify pgrst, 'reload schema';
