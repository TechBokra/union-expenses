-- Money that needs the general assembly, and the board's own dates (law 119/2008 arts 76, 78, 80, 81, 86; regulations 144/2009 arts 160, 161, 168, 173).
--   Budget       approved only by an assembly decision. Changing the amounts removes the approval.
--   Exemption    takes effect only with an assembly decision.
--   Monthly fee  may be saved before the decision, so that no building stops collecting, but the change is on record as waiting for one.
-- A decision is a vote that passed in an assembly held in the app (0028), or one on paper: its date and what the minutes say.
-- An opinion poll is never one. Nothing that was already saved changes: old approvals, exemptions, fees and past months stay as they are.

create or replace function public.this_month() returns text
language sql stable set search_path = '' as $$ select to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM') $$;

-- ---------- 1) What counts as a decision ----------
-- Gives back the date and the words to keep with it, or nulls when there is no decision. p_board: choosing the board, which has votes of its own.
create or replace function public.decision_ref(b uuid, p_vote uuid, p_on date, p_note text, p_board boolean, out decided_on date, out note text)
language plpgsql stable security definer set search_path = '' as $$
declare v public.vote_items; today date := (now() at time zone 'Africa/Cairo')::date;
begin
  note := nullif(btrim(coalesce(p_note, '')), '');
  if p_vote is not null then
    select * into v from public.vote_items where id = p_vote and building_id = b;
    if v.id is null then raise exception 'التصويت ده مش بتاع العمارة'; end if;
    if v.kind <> 'decision' then raise exception 'استطلاع الرأي مش موافقة. لازم قرار من الجمعية العمومية'; end if;
    if v.board <> p_board then
      raise exception '%', case when p_board then 'التصويت ده مش على انتخاب المجلس' else 'التصويت ده على المجلس، مش على الموضوع ده' end;
    end if;
    if v.status <> 'closed' or (v.result ->> 'passed')::boolean is not true then raise exception 'القرار ده لسه ما اتوافقش عليه في الجمعية العمومية'; end if;
    decided_on := (v.closed_at at time zone 'Africa/Cairo')::date;
    note := left(v.title, 500);
  elsif p_on is not null then
    if p_on > today then raise exception 'تاريخ قرار الجمعية لسه ماجاش'; end if;
    if note is null and not p_board then raise exception 'اكتب رقم المحضر أو نص القرار'; end if;
    decided_on := p_on;
  elsif note is not null then
    raise exception 'اكتب تاريخ قرار الجمعية';
  end if;
end $$;

-- ---------- 2) The budget ----------
alter table public.budgets
  add column vote_id uuid references public.vote_items (id) on delete set null,
  add column approval_note text check (length(approval_note) <= 500),
  -- When the amounts were last written: the app says so if that was after the vote.
  add column changed_at timestamptz;
create index budgets_vote_idx on public.budgets (vote_id) where vote_id is not null;

create or replace function public.stamp_budget() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d record;
begin
  if tg_op = 'UPDATE' then
    new.building_id := old.building_id;
    new.changed_at := old.changed_at;
    if (new.year, new.lines, new.other_income) is distinct from (old.year, old.lines, old.other_income) then
      new.changed_at := now();
      -- The assembly approved certain amounts.
      if (new.vote_id, new.approved_on, new.approval_note) is not distinct from (old.vote_id, old.approved_on, old.approval_note) then
        new.vote_id := null;
        new.approved_on := null;
        new.approval_note := null;
      end if;
    end if;
    if (new.vote_id, new.approved_on, new.approval_note) is not distinct from (old.vote_id, old.approved_on, old.approval_note) then return new; end if;
  else
    new.changed_at := now();
  end if;
  select * into d from public.decision_ref(new.building_id, new.vote_id, new.approved_on, new.approval_note, false);
  new.approved_on := d.decided_on;
  new.approval_note := d.note;
  return new;
end $$;
create trigger budgets_stamp before insert or update on public.budgets for each row execute function public.stamp_budget();

-- ---------- 3) Exemptions ----------
-- Those that exist keep working, with or without a date.
alter table public.item_exemptions
  add column vote_id uuid references public.vote_items (id) on delete set null,
  add column decision_note text check (length(decision_note) <= 500),
  add column in_force boolean not null default true;
create index item_exemptions_vote_idx on public.item_exemptions (vote_id) where vote_id is not null;

create or replace function public.stamp_exemption() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d record; same boolean := false;
begin
  if tg_op = 'UPDATE' then
    new.building_id := old.building_id;
    same := (new.vote_id, new.decided_on, new.decision_note) is not distinct from (old.vote_id, old.decided_on, old.decision_note);
    if new.items @> old.items and new.items <@ old.items and new.unit_numbers @> old.unit_numbers and new.unit_numbers <@ old.unit_numbers then
      if same then
        new.in_force := old.in_force;
        return new;
      end if;
    elsif same then
      -- Other units or other items: the old decision doesn't cover them.
      new.vote_id := null;
      new.decided_on := null;
      new.decision_note := null;
    end if;
  end if;
  select * into d from public.decision_ref(new.building_id, new.vote_id, new.decided_on, new.decision_note, false);
  new.decided_on := d.decided_on;
  new.decision_note := d.note;
  new.in_force := d.decided_on is not null;
  return new;
end $$;
create trigger item_exemptions_stamp before insert or update on public.item_exemptions for each row execute function public.stamp_exemption();

-- ---------- 4) Monthly fees ----------
-- One row for each time fees were changed, with the decision behind it, or none yet.
create table public.fee_decisions (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  -- The first month of the new fees. Null: from the start of the accounts.
  from_month text check (from_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  vote_id uuid references public.vote_items (id) on delete set null,
  decided_on date,
  decision_note text check (length(decision_note) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now()
);
create index fee_decisions_building_idx on public.fee_decisions (building_id, created_at);
create index fee_decisions_vote_idx on public.fee_decisions (vote_id) where vote_id is not null;
create index fee_decisions_created_by_idx on public.fee_decisions (created_by);
create table public.fee_decision_units (
  decision_id uuid not null references public.fee_decisions (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text not null,
  fund text not null check (fund in ('residency', 'owner')),
  was numeric(12, 2) not null,
  fee numeric(12, 2) not null,
  primary key (decision_id, unit_number, fund)
);
create index fee_decision_units_building_idx on public.fee_decision_units (building_id, unit_number);

create or replace function public.stamp_fee_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d record;
begin
  if tg_op = 'UPDATE' and (new.vote_id, new.decided_on, new.decision_note) is not distinct from (old.vote_id, old.decided_on, old.decision_note) then return new; end if;
  select * into d from public.decision_ref(new.building_id, new.vote_id, new.decided_on, new.decision_note, false);
  new.decided_on := d.decided_on;
  new.decision_note := d.note;
  return new;
end $$;
create trigger fee_decisions_stamp before insert or update on public.fee_decisions for each row execute function public.stamp_fee_decision();

-- Every change of a fee is written down, whichever way it was made. One made outside save_unit_fees() has no decision yet.
create or replace function public.note_fee_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare col text := case tg_argv[0] when 'residency' then 'monthly_fee' else 'owner_fee' end;
  was numeric := 0; fee numeric := coalesce((to_jsonb(new) ->> col)::numeric, 0); k uuid;
begin
  if tg_op = 'UPDATE' then was := coalesce((to_jsonb(old) ->> col)::numeric, 0); end if;
  -- Without a signed-in person it is a restore or maintenance, not a decision about money.
  if was = fee or (select auth.uid()) is null then return null; end if;
  k := nullif(current_setting('app.fee_decision', true), '')::uuid;
  if k is null then
    select d.id into k from public.fee_decisions d
      where d.building_id = new.building_id and d.created_at = now() and d.created_by = (select auth.uid()) and d.decided_on is null limit 1;
  end if;
  if k is null then
    insert into public.fee_decisions (building_id, from_month, created_by, created_by_name)
      values (new.building_id, public.this_month(), (select auth.uid()), public.actor_name(new.building_id)) returning id into k;
  end if;
  insert into public.fee_decision_units (decision_id, building_id, unit_number, fund, was, fee)
    values (k, new.building_id, new.unit_number, tg_argv[0], was, fee)
    on conflict (decision_id, unit_number, fund) do update set fee = excluded.fee;
  return null;
end $$;
create trigger units_note_fee after insert or update on public.units for each row execute function public.note_fee_change('residency');
create trigger unit_details_note_fee after insert or update on public.unit_details for each row execute function public.note_fee_change('owner');

-- As in 0027, plus the decision behind the new fees. The older call without one still works.
drop function public.save_unit_fees(uuid, jsonb, boolean);
create or replace function public.save_unit_fees(p_building uuid, p_rows jsonb, p_from_start boolean,
  p_vote uuid default null, p_on date default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; was_r numeric; was_o numeric; k uuid;
begin
  if not public.is_admin_of(p_building) then raise exception 'not allowed'; end if;
  insert into public.fee_decisions (building_id, from_month, vote_id, decided_on, decision_note, created_by, created_by_name)
    values (p_building, case when not coalesce(p_from_start, false) then public.this_month() end, p_vote, p_on, p_note, (select auth.uid()), public.actor_name(p_building))
    returning id into k;
  perform set_config('app.fee_decision', k::text, true);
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
  perform set_config('app.fee_decision', '', true);
  -- Nothing changed, so there is nothing to decide on.
  delete from public.fee_decisions d where d.id = k and not exists (select 1 from public.fee_decision_units x where x.decision_id = k);
end $$;

-- The decision came after the fees were saved. p_id null: all the changes still waiting for one.
create or replace function public.record_fee_decision(p_building uuid, p_id uuid, p_vote uuid, p_on date, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin_of(p_building) then raise exception 'not allowed'; end if;
  if p_vote is null and p_on is null then raise exception 'اختار التصويت، أو اكتب تاريخ قرار الجمعية ورقم المحضر'; end if;
  update public.fee_decisions set vote_id = p_vote, decided_on = p_on, decision_note = p_note
    where building_id = p_building and case when p_id is null then decided_on is null else id = p_id end;
  if not found then raise exception 'مفيش تغيير في الاشتراك مستني قرار'; end if;
end $$;

-- ---------- 5) The union's papers, its board and the yearly account ----------
alter table public.board_members drop constraint board_members_title_check;
alter table public.board_members add constraint board_members_title_check
  check (title in ('president', 'vice_president', 'treasurer', 'board_member', 'auditor'));

create table public.union_registry (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  reg_number text check (length(reg_number) between 1 and 60),
  reg_date date,
  reg_office text check (length(reg_office) between 1 and 120),
  -- The board's term is three years from this day (regulations art 161).
  board_elected_on date,
  board_vote_id uuid references public.vote_items (id) on delete set null,
  board_note text check (length(board_note) <= 500)
);
create index union_registry_vote_idx on public.union_registry (board_vote_id) where board_vote_id is not null;

create or replace function public.stamp_registry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d record;
begin
  new.reg_number := nullif(btrim(coalesce(new.reg_number, '')), '');
  new.reg_office := nullif(btrim(coalesce(new.reg_office, '')), '');
  if new.reg_date > (now() at time zone 'Africa/Cairo')::date then raise exception 'تاريخ القيد لسه ماجاش'; end if;
  if tg_op = 'UPDATE' and (new.board_vote_id, new.board_elected_on, new.board_note) is not distinct from (old.board_vote_id, old.board_elected_on, old.board_note) then return new; end if;
  select * into d from public.decision_ref(new.building_id, new.board_vote_id, new.board_elected_on, new.board_note, true);
  new.board_elected_on := d.decided_on;
  new.board_note := d.note;
  return new;
end $$;
create trigger union_registry_stamp before insert or update on public.union_registry for each row execute function public.stamp_registry();

-- The assembly approved the account of a year (regulations arts 168 and 173).
create table public.final_accounts (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  year int not null check (year between 2000 and 2100),
  vote_id uuid references public.vote_items (id) on delete set null,
  decided_on date not null,
  decision_note text check (length(decision_note) <= 500),
  unique (building_id, year)
);
create index final_accounts_vote_idx on public.final_accounts (vote_id) where vote_id is not null;

create or replace function public.stamp_final_account() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d record;
begin
  if tg_op = 'UPDATE' then new.building_id := old.building_id; end if;
  select * into d from public.decision_ref(new.building_id, new.vote_id, new.decided_on, new.decision_note, false);
  if d.decided_on is null then raise exception 'اختار التصويت، أو اكتب تاريخ قرار الجمعية ورقم المحضر'; end if;
  if d.decided_on < make_date(new.year + 1, 1, 1) then raise exception 'الحساب الختامي بيتعرض بعد ما السنة تخلص'; end if;
  new.decided_on := d.decided_on;
  new.decision_note := d.note;
  return new;
end $$;
create trigger final_accounts_stamp before insert or update on public.final_accounts for each row execute function public.stamp_final_account();

-- ---------- 6) Minutes sent to the local unit ----------
alter table public.assemblies add column sent_on date, add column sent_note text check (length(sent_note) <= 200);
alter table public.meeting_decisions add column sent_on date, add column sent_note text check (length(sent_note) <= 200),
  add constraint meeting_decisions_sent_check check (sent_on >= meeting_date);

create or replace function public.set_minutes_sent(p_assembly uuid, p_on date, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assemblies;
begin
  select * into a from public.assemblies where id = p_assembly for update;
  perform public.vote_need_admin(a.building_id);
  if a.status <> 'ended' then raise exception 'المحضر بيتبعت بعد ما الاجتماع يخلص'; end if;
  if p_on > (now() at time zone 'Africa/Cairo')::date or p_on < (a.started_at at time zone 'Africa/Cairo')::date then
    raise exception 'تاريخ الإرسال لازم يكون بعد الاجتماع ومش بعد النهارده';
  end if;
  update public.assemblies set sent_on = p_on, sent_note = case when p_on is not null then nullif(btrim(coalesce(p_note, '')), '') end where id = a.id;
  perform public.vote_log(a.building_id, case when p_on is null then 'إلغاء علامة إرسال المحضر' else 'إرسال المحضر للوحدة المحلية' end, a.title, concat_ws(' · ', p_on::text, nullif(btrim(coalesce(p_note, '')), '')));
end $$;

create or replace function public.building_votes(p_building uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare insp boolean; mine_poll text[]; mine_dec text[]; all_mine text[]; owing text[] := '{}';
begin
  if public.is_blocked() or not public.is_member_of(p_building) or public.role_in(p_building) = 'Contractor' then return null; end if;
  insp := public.can_inspect(p_building);
  select coalesce(array_agg(mu.unit_number), '{}'), coalesce(array_agg(mu.unit_number) filter (where public.speaks_for(p_building, mu.unit_number, 'poll')), '{}'),
      coalesce(array_agg(mu.unit_number) filter (where public.speaks_for(p_building, mu.unit_number, 'decision')), '{}')
    into all_mine, mine_poll, mine_dec from public.membership_units mu where mu.user_id = (select auth.uid()) and mu.building_id = p_building;
  if exists (select 1 from public.assemblies where building_id = p_building and status in ('called', 'open')) then
    select coalesce(array_agg(q.unit_number), '{}') into owing from public.units_in_arrears(p_building) q where insp or q.unit_number = any (mine_dec);
  end if;
  return jsonb_build_object(
    'pollUnits', to_jsonb(mine_poll), 'memberUnits', to_jsonb(mine_dec), 'owing', to_jsonb(owing),
    'assemblies', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'place', a.place, 'agenda', a.agenda, 'invitedOn', a.invited_on,
        'meetsAt', a.meets_at, 'secondAt', a.second_at, 'status', a.status, 'session', a.session, 'basis', a.weight_basis,
        'startedAt', a.started_at, 'endedAt', a.ended_at, 'notes', a.notes, 'sentOn', a.sent_on, 'sentNote', a.sent_note, 'createdAt', a.created_at,
        'units', (select jsonb_agg(jsonb_build_object('unit', x.unit_number, 'name', x.member_name, 'kind', x.member_kind, 'weight', x.weight,
            'attendance', x.attendance, 'proxyUnit', x.proxy_unit, 'proxyBy', x.proxy_by) order by length(x.unit_number), x.unit_number)
          from public.assembly_units x where x.assembly_id = a.id)) order by a.meets_at desc), '[]')
      from public.assemblies a where a.building_id = p_building),
    'votes', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'assemblyId', v.assembly_id, 'title', v.title, 'details', v.details,
        'secret', v.secret, 'board', v.board, 'units', v.units, 'closesAt', v.closes_at, 'openedAt', v.opened_at, 'createdAt', v.created_at,
        'closedAt', case when s.status = 'closed' then coalesce(v.closed_at, v.closes_at) end, 'status', s.status,
        -- Added after the members were called: it was not on the agenda they received.
        'late', v.kind = 'decision' and v.created_at > (select a.created_at + interval '1 second' from public.assemblies a where a.id = v.assembly_id),
        'result', case when s.status = 'closed' then
            case when insp then s.result else (s.result - 'late') || jsonb_build_object('lateCount', jsonb_array_length(coalesce(s.result -> 'late', '[]'))) end end,
        'ballots', (select coalesce(jsonb_agg(jsonb_build_object('unit', b.unit_number, 'via', b.via,
              'choice', case when s.status = 'closed' or b.unit_number = any (mine_poll || mine_dec) or b.cast_by = (select auth.uid()) then b.choice end,
              'counted', case when insp or b.unit_number = any (mine_dec) then b.counted end) order by length(b.unit_number), b.unit_number), '[]')
            from public.vote_ballots b where b.vote_id = v.id)) order by v.created_at desc), '[]')
      from public.vote_items v
      cross join lateral (select case when v.status = 'open' and v.closes_at <= now() then 'closed' else v.status end as status,
        case when v.status = 'open' and v.closes_at <= now() then public.count_vote(v) else v.result end as result) s
      where v.building_id = p_building and (v.units is null or insp or v.units && all_mine)));
end $$;

-- ---------- 7) Reminders to the admins ----------
-- Each one is sent once: a row here says so.
create table public.legal_reminders (
  building_id uuid not null references public.buildings (id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (building_id, key)
);

-- p_today is given only by tests.
create or replace function public.send_legal_reminders(p_today date default null) returns int
language plpgsql security definer set search_path = '' as $$
declare today date := coalesce(p_today, (now() at time zone 'Africa/Cairo')::date); y int := extract(year from today)::int - 1;
  deadline date := make_date(y + 1, 3, 1) - 1; n int;
begin
  with due as (
    -- 90 and 30 days before the term ends leave time for the 15 days' notice of an assembly.
    select r.building_id, 'board:' || t.ends || ':' || s.stage as key,
      case s.stage when 'over' then 'مدة مجلس الإدارة خلصت' else 'مدة مجلس الإدارة قربت تخلص' end as title,
      case s.stage when 'over' then 'المدة 3 سنين وخلصت يوم ' || t.ends || '. ادعي الجمعية العمومية لانتخاب مجلس جديد.'
        else 'المدة 3 سنين وبتخلص يوم ' || t.ends || '. الدعوة للانتخاب لازم توصل قبل الاجتماع بـ15 يوم على الأقل.' end as body
    from public.union_registry r
    cross join lateral (select (r.board_elected_on + interval '3 years')::date as ends) t
    cross join lateral (select case when t.ends <= today then 'over' when t.ends - today <= 30 then '30' when t.ends - today <= 90 then '90' end as stage) s
    where s.stage is not null
    union all
    -- Unions are for five units or more (art 72). Only where the year has records to account for.
    select b.id, 'account:' || y || ':' || s.stage,
      case s.stage when 'late' then 'معاد الحساب الختامي فات' else 'جهّز الحساب الختامي لسنة ' || y end,
      case s.stage when 'late' then 'كان لازم يتعرض على الجمعية العمومية لحد ' || deadline || '. اعرضه في أقرب اجتماع وسجّل القرار.'
        else 'لازم يتعرض على الجمعية العمومية لحد ' || deadline || '. الدعوة لازم توصل قبل الاجتماع بـ15 يوم على الأقل.' end
    from public.buildings b
    cross join lateral (select case when today > deadline then 'late' when deadline - today <= 30 then '30' else 'start' end as stage) s
    where b.unit_count >= 5 and today <= deadline + 60
      and exists (select 1 from public.transactions t where t.building_id = b.id and t.status = 'Paid' and t.date between make_date(y, 1, 1) and make_date(y, 12, 31))
      and not exists (select 1 from public.final_accounts f where f.building_id = b.id and f.year = y)
  ), fresh as (
    insert into public.legal_reminders (building_id, key) select building_id, key from due on conflict do nothing returning building_id, key
  )
  insert into public.notifications (building_id, for_admins, title, body, link)
    select d.building_id, true, d.title, d.body, '/settings' from due d join fresh f on f.building_id = d.building_id and f.key = d.key;
  get diagnostics n = row_count;
  return n;
end $$;
select cron.schedule('legal-reminders', '0 8 * * *', 'select public.send_legal_reminders()');

-- ---------- 8) Who reads and writes ----------
alter table public.fee_decisions enable row level security;
alter table public.fee_decision_units enable row level security;
alter table public.union_registry enable row level security;
alter table public.final_accounts enable row level security;
alter table public.legal_reminders enable row level security;
revoke all on public.fee_decisions, public.fee_decision_units, public.union_registry, public.final_accounts, public.legal_reminders from anon, authenticated;
grant select on public.fee_decisions, public.fee_decision_units to authenticated;
grant select, insert, update on public.union_registry to authenticated;
grant select, insert, update, delete on public.final_accounts to authenticated;

-- A resident sees the changes of their own units only.
create policy "inspect or own fee changes" on public.fee_decision_units for select to authenticated
  using (public.can_inspect(building_id) or public.has_unit(building_id, unit_number));
create policy "inspect or own fee decisions" on public.fee_decisions for select to authenticated
  using (public.can_inspect(building_id) or exists (select 1 from public.fee_decision_units x where x.decision_id = fee_decisions.id));
create policy "members read registry" on public.union_registry for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor');
create policy "admin adds registry" on public.union_registry for insert to authenticated with check (public.is_admin_of(building_id));
create policy "admin edits registry" on public.union_registry for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "members read final accounts" on public.final_accounts for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor');
create policy "admin adds final accounts" on public.final_accounts for insert to authenticated with check (public.is_admin_of(building_id));
create policy "admin edits final accounts" on public.final_accounts for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin removes final accounts" on public.final_accounts for delete to authenticated using (public.is_admin_of(building_id));

create trigger fee_decisions_limit after insert on public.fee_decisions referencing new table as added for each statement execute function public.limit_per_building(5000);
create trigger final_accounts_limit after insert on public.final_accounts referencing new table as added for each statement execute function public.limit_per_building(100);

-- ---------- 9) The records in one answer ----------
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
    'fee_decisions', (select coalesce(jsonb_agg(to_jsonb(t) - 'building_id' - 'created_by' order by t.created_at, t.id), '[]') from public.fee_decisions t where t.building_id = p_building),
    'fee_decision_units', (select coalesce(jsonb_agg(to_jsonb(t) - 'building_id' order by t.decision_id, t.unit_number, t.fund), '[]') from public.fee_decision_units t where t.building_id = p_building),
    'final_accounts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.year desc, t.id), '[]') from public.final_accounts t where t.building_id = p_building),
    'union_registry', (select to_jsonb(t) from public.union_registry t where t.building_id = p_building),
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

-- As in 0027; an exemption without a decision is not in force, so it isn't shown to the unit.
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
                   from public.item_exemptions x where x.building_id = p_building and x.in_force and p_unit = any (x.unit_numbers)),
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

-- ---------- 10) The log ----------
create or replace function public.field_label(c text) returns text language sql immutable set search_path = '' as $$
  select coalesce((jsonb_build_object('amount', 'المبلغ', 'date', 'التاريخ', 'description', 'الوصف', 'status', 'الحالة', 'type', 'النوع',
    'unit_number', 'الوحدة', 'monthly_fee', 'الاشتراك', 'area_m2', 'المساحة', 'role', 'الدور', 'is_auditor', 'مراجع حسابات', 'name', 'الاسم',
    'address', 'العنوان', 'unit_count', 'عدد الوحدات', 'admin_contact', 'رقم الإدارة', 'searchable', 'الظهور في البحث', 'billing_start', 'بداية الحساب',
    'finance_config', 'الأرصدة وقنوات السداد', 'owner_fee', 'اشتراك المالك', 'residency_opening_arrears', 'متأخرات سابقة على الساكن',
    'owner_opening_arrears', 'متأخرات سابقة على المالك', 'total_amount', 'الإجمالي', 'per_unit', 'نصيب الوحدات', 'title', 'العنوان',
    'receipt_number', 'رقم الإيصال', 'reference_code', 'رقم التحويل', 'vault', 'مكان الفلوس', 'payment_method', 'طريقة الدفع',
    'contractor_name', 'الفني', 'rejection_reason', 'سبب الرفض', 'estimated_cost', 'التكلفة المتوقعة', 'fund', 'الصندوق',
    'item', 'البند', 'supplier', 'المورّد', 'recurring_month', 'شهر المصروف المتكرر')
    || jsonb_build_object('occupancy', 'الوحدة مع', 'unit_numbers', 'الوحدات', 'items', 'البنود', 'reason', 'السبب', 'decided_on', 'قرار الجمعية',
      'priority', 'درجة الاستعجال', 'due_date', 'مطلوب قبل', 'approval', 'الموافقة', 'approval_note', 'بيان الموافقة', 'specialty', 'التخصص',
      'phone', 'التليفون', 'ended_on', 'انتهى التعامل', 'approved_on', 'يوم موافقة الجمعية', 'decision_note', 'بيان القرار', 'in_force', 'بيتطبق',
      'reg_number', 'رقم القيد', 'reg_date', 'تاريخ القيد', 'reg_office', 'الجهة', 'board_elected_on', 'يوم انتخاب المجلس', 'board_note', 'بيان الانتخاب',
      'sent_on', 'اتبعت للوحدة المحلية', 'sent_note', 'بيان الإرسال', 'since_date', 'من يوم')) ->> c, c)
$$;
create or replace function public.value_label(v text) returns text language sql immutable set search_path = '' as $$
  select coalesce(jsonb_build_object('Paid', 'مدفوع', 'Unpaid', 'غير مدفوع', 'income', 'إيراد', 'expense', 'مصروف', 'pending', 'مستني المراجعة',
    'approved', 'معتمد', 'rejected', 'مرفوض', 'new', 'جديد', 'in_progress', 'شغالين عليه', 'resolved', 'اتصلح', 'UnionAdmin', 'مدير الاتحاد',
    'Resident', 'ساكن', 'Contractor', 'مقدم خدمة', 'true', 'نعم', 'false', 'لا',
    'owner_occupied', 'المالك', 'rented', 'مستأجر', 'vacant', 'مقفولة',
    'urgent', 'عاجل', 'normal', 'متوسط', 'low', 'غير عاجل', 'review', 'خلص ومستني المراجعة', 'budget', 'ضمن الميزانية', 'decision', 'قرار جمعية',
    'president', 'رئيس الاتحاد', 'vice_president', 'نائب الرئيس', 'treasurer', 'أمين الصندوق', 'board_member', 'عضو مجلس إدارة', 'auditor', 'مراجع حسابات') ->> v, v)
$$;
create trigger budgets_log after update on public.budgets for each row execute function public.log_change('اعتماد الميزانية', 'year', 'approved_on', 'approval_note');
create trigger budgets_log_new after insert on public.budgets for each row when (new.approved_on is not null)
  execute function public.log_change('اعتماد الميزانية', 'year', 'approved_on', 'approval_note');
drop trigger item_exemptions_log on public.item_exemptions;
create trigger item_exemptions_log after insert or update or delete on public.item_exemptions for each row
  execute function public.log_change('استثناء من بند', 'reason', 'items', 'unit_numbers', 'reason', 'decided_on', 'decision_note', 'in_force');
create trigger fee_decisions_log after update on public.fee_decisions for each row
  execute function public.log_change('قرار الاشتراك', 'from_month', 'decided_on', 'decision_note');
create trigger final_accounts_log after insert or update or delete on public.final_accounts for each row
  execute function public.log_change('تصديق الحساب الختامي', 'year', 'decided_on', 'decision_note');
create trigger union_registry_log after insert or update on public.union_registry for each row
  execute function public.log_change('بيانات قيد الاتحاد والمجلس', 'reg_number', 'reg_number', 'reg_date', 'reg_office', 'board_elected_on', 'board_note');
create trigger board_members_log after update or delete on public.board_members for each row
  execute function public.log_change('عضو مجلس الإدارة', 'name', 'name', 'title', 'unit_number');
drop trigger meeting_decisions_log on public.meeting_decisions;
create trigger meeting_decisions_log after update or delete on public.meeting_decisions for each row
  execute function public.log_change('محضر اجتماع', 'title', 'title', 'sent_on', 'sent_note');

revoke all on function public.this_month(), public.decision_ref(uuid, uuid, date, text, boolean), public.stamp_budget(), public.stamp_exemption(),
  public.stamp_fee_decision(), public.note_fee_change(), public.stamp_registry(), public.stamp_final_account(), public.send_legal_reminders(date)
  from public, anon, authenticated;
revoke all on function public.save_unit_fees(uuid, jsonb, boolean, uuid, date, text), public.record_fee_decision(uuid, uuid, uuid, date, text),
  public.set_minutes_sent(uuid, date, text) from public, anon;
grant execute on function public.save_unit_fees(uuid, jsonb, boolean, uuid, date, text), public.record_fee_decision(uuid, uuid, uuid, date, text),
  public.set_minutes_sent(uuid, date, text) to authenticated;
notify pgrst, 'reload schema';
