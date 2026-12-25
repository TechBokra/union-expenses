-- Residents' votes, in two kinds that are never mixed up:
--   poll      an opinion poll: one vote per unit, open until a set time. It binds nobody.
--   decision  a general assembly resolution under law 119/2008 (arts 77-86) and regulations 144/2009 (arts 157-168):
--             taken in a called meeting, by those present or represented, weighed by the unit's share of the land.
-- The text knows only a meeting that members attend themselves or through another member. So a decision is voted on
-- by units marked as present, during the meeting, and never by someone who is simply away.
-- Everything is read and written through the functions below; the tables themselves are closed to the app.

-- ---------- What the weight is made of ----------
alter table public.unit_details
  add column land_m2 numeric(10,2) check (land_m2 is null or land_m2 > 0),
  -- A tenant on the old rent law is the member (art 77). On law 4/1996 the owner is, even while a tenant lives there.
  add column old_lease boolean not null default false;

-- ---------- Tables ----------
create table public.assemblies (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  place text not null check (length(btrim(place)) between 1 and 200),
  agenda text not null default '' check (length(agenda) <= 5000),
  invited_on date not null,
  meets_at timestamptz not null,
  second_at timestamptz not null,
  status text not null default 'called' check (status in ('called', 'open', 'ended', 'cancelled')),
  -- 1: the first meeting (more than half the members). 2: the second one (any number).
  session smallint check (session in (1, 2)),
  weight_basis text not null default 'land' check (weight_basis in ('land', 'area')),
  started_at timestamptz,
  ended_at timestamptz,
  notes text not null default '' check (length(notes) <= 5000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Art 84: at least 15 days' notice. Art 81: the second meeting an hour to 15 days after the first.
  check ((meets_at at time zone 'Africa/Cairo')::date - invited_on >= 15),
  check (second_at between meets_at + interval '1 hour' and meets_at + interval '15 days')
);
create index assemblies_building_idx on public.assemblies (building_id, meets_at desc);
create index assemblies_created_by_idx on public.assemblies (created_by);

-- The members as they stood when the meeting was called, brought up to date when it starts, then left alone.
create table public.assembly_units (
  assembly_id uuid not null references public.assemblies (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text not null,
  member_name text not null default '',
  member_kind text not null check (member_kind in ('owner', 'tenant')),
  weight numeric(12,2) not null check (weight > 0),
  attendance text not null default 'none' check (attendance in ('none', 'present', 'proxy', 'excused')),
  proxy_unit text,
  proxy_by text check (proxy_by in ('member', 'admin')),
  proxy_at timestamptz,
  primary key (assembly_id, unit_number),
  check ((attendance = 'proxy') = (proxy_unit is not null)),
  check (proxy_unit is distinct from unit_number)
);
create index assembly_units_building_idx on public.assembly_units (building_id);

create table public.vote_items (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  kind text not null check (kind in ('poll', 'decision')),
  assembly_id uuid references public.assemblies (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 300),
  details text not null default '' check (length(details) <= 5000),
  secret boolean not null default false,
  -- Electing or removing the board: always secret (regulations arts 161 and 168).
  board boolean not null default false,
  -- A poll for some units only. Null: the whole building.
  units text[],
  closes_at timestamptz,
  status text not null default 'draft' check (status in ('draft', 'open', 'closed', 'cancelled')),
  opened_at timestamptz,
  closed_at timestamptz,
  result jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'decision') = (assembly_id is not null)),
  check ((kind = 'poll') = (closes_at is not null)),
  check (not board or secret),
  check ((status = 'closed') = (result is not null))
);
create index vote_items_building_idx on public.vote_items (building_id, created_at desc);
create index vote_items_assembly_idx on public.vote_items (assembly_id);
create index vote_items_created_by_idx on public.vote_items (created_by);

-- One row per unit per vote. In a secret vote the choice is not kept here at all, only added to the totals below.
create table public.vote_ballots (
  vote_id uuid not null references public.vote_items (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text not null,
  choice text check (choice in ('yes', 'no', 'abstain')),
  via text not null default 'app' check (via in ('app', 'proxy', 'hall')),
  cast_by uuid references public.profiles (id) on delete set null,
  counted boolean,
  primary key (vote_id, unit_number)
);
create index vote_ballots_building_idx on public.vote_ballots (building_id);
create index vote_ballots_cast_by_idx on public.vote_ballots (cast_by);

create table public.vote_secret_totals (
  vote_id uuid not null references public.vote_items (id) on delete cascade,
  choice text not null check (choice in ('yes', 'no', 'abstain')),
  units integer not null default 0,
  weight numeric(14,2) not null default 0,
  primary key (vote_id, choice)
);

do $$
declare t text;
begin
  foreach t in array array['assemblies', 'assembly_units', 'vote_items', 'vote_ballots', 'vote_secret_totals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
create trigger assemblies_limit after insert on public.assemblies referencing new table as added for each statement execute function public.limit_per_building('300');
create trigger vote_items_limit after insert on public.vote_items referencing new table as added for each statement execute function public.limit_per_building('2000');

-- A notification may open one vote or one meeting.
alter table public.notifications drop constraint notifications_link_check;
alter table public.notifications add constraint notifications_link_check
  check (link ~ '^(/[a-z-]+(\?(tab=[a-z]+|[av]=[0-9a-f-]{36}))?)?$');

-- ---------- Small helpers (not callable from the app) ----------
create or replace function public.vote_need_admin(b uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if b is null or public.is_blocked() or not public.is_admin_of(b) then raise exception 'الخطوة دي لمدير الاتحاد بس'; end if;
end $$;

create or replace function public.vote_log(b uuid, p_action text, p_target text, p_details text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (building_id, actor_id, actor_name, actor_role, action, target, details, by_server)
    values (b, (select auth.uid()), public.actor_name(b), public.actor_role(b), p_action, left(p_target, 300), left(p_details, 2000), true)
$$;

-- Units that owed something at the end of last month. This month's fee is not late yet.
create or replace function public.units_in_arrears(b uuid) returns table (unit_number text)
language sql stable security definer set search_path = '' as $$
  select d.unit_number from public.unit_dues(b, to_char((now() at time zone 'Africa/Cairo') - interval '1 month', 'YYYY-MM')) d
  where greatest(d.residency, 0) + greatest(d.owner, 0) > 0
$$;

-- Whether the caller is the person who votes for this unit: in an assembly the member under art 77, in a poll whoever lives there.
create or replace function public.speaks_for(b uuid, u text, p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.membership_units mu
    join public.memberships m on m.user_id = mu.user_id and m.building_id = mu.building_id
    left join public.unit_details d on d.building_id = mu.building_id and d.unit_number = mu.unit_number
    cross join lateral (select coalesce(d.occupancy = 'rented', false) as rented, coalesce(d.old_lease, false) as old_lease) s
    where mu.user_id = (select auth.uid()) and mu.building_id = b and mu.unit_number = u and m.role <> 'Contractor'
      and case
        when not s.rented then mu.occupant_type is distinct from 'tenant'
        when p_kind = 'decision' and not s.old_lease then mu.occupant_type = 'owner'
        else mu.occupant_type is distinct from 'owner'
          or (p_kind = 'poll' and not exists (select 1 from public.membership_units o
            where o.building_id = b and o.unit_number = u and o.user_id <> mu.user_id and o.occupant_type is distinct from 'owner'))
      end)
$$;

-- Present in person, or represented by a member who is.
create or replace function public.attends(a uuid, u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assembly_units x
    left join public.assembly_units p on p.assembly_id = x.assembly_id and p.unit_number = x.proxy_unit
    where x.assembly_id = a and x.unit_number = u
      and (x.attendance = 'present' or (x.attendance = 'proxy' and p.attendance = 'present')))
$$;

create or replace function public.assembly_quorum(a uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('members', count(*), 'attending', count(*) filter (where s.here),
      'met', 2 * count(*) filter (where s.here) > count(*))
  from public.assembly_units x cross join lateral (select public.attends(a, x.unit_number) as here) s where x.assembly_id = a
$$;

-- (Re)writes the members' names and weights. Attendance and proxies already recorded stay.
create or replace function public.build_roll(a uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b uuid; basis text;
begin
  select building_id into b from public.assemblies where id = a;
  select case when bool_and(coalesce(d.land_m2, 0) > 0) then 'land' when bool_and(coalesce(u.area_m2, 0) > 0) then 'area' end into basis
    from public.buildings bl cross join lateral generate_series(1, bl.unit_count) g
    left join public.unit_details d on d.building_id = b and d.unit_number = g::text
    left join public.units u on u.building_id = b and u.unit_number = g::text
    where bl.id = b;
  if basis is null then raise exception 'اكتب نصيب كل وحدة من الأرض (أو مساحتها) الأول: وزن الصوت بيتحسب منه'; end if;
  update public.assemblies set weight_basis = basis where id = a;
  insert into public.assembly_units (assembly_id, building_id, unit_number, member_kind, member_name, weight)
    select a, b, g::text, k.kind,
      left(coalesce(nullif(btrim(case k.kind when 'tenant' then d.tenant_name else d.owner_name end), ''),
        (select p.name from public.membership_units mu join public.profiles p on p.id = mu.user_id
          where mu.building_id = b and mu.unit_number = g::text
            and case when k.kind = 'tenant' then mu.occupant_type is distinct from 'owner'
              when d.occupancy = 'rented' then mu.occupant_type = 'owner' else mu.occupant_type is distinct from 'tenant' end
          order by mu.created_at limit 1), ''), 200),
      -- Regulations art 157: a commercial or administrative metre counts as two.
      (case basis when 'land' then d.land_m2 else u.area_m2 end) * case when d.unit_type in ('shop', 'office') then 2 else 1 end
    from public.buildings bl cross join lateral generate_series(1, bl.unit_count) g
    left join public.unit_details d on d.building_id = b and d.unit_number = g::text
    left join public.units u on u.building_id = b and u.unit_number = g::text
    cross join lateral (select case when d.occupancy = 'rented' and d.old_lease then 'tenant' else 'owner' end as kind) k
    where bl.id = b
    on conflict (assembly_id, unit_number) do update
      set member_kind = excluded.member_kind, member_name = excluded.member_name, weight = excluded.weight;
end $$;

-- ---------- Weights ----------
-- p_rows: [{"unit": "1", "land": 50, "oldLease": false}, ...]
create or replace function public.save_vote_weights(p_building uuid, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.vote_need_admin(p_building);
  if exists (select 1 from public.assemblies where building_id = p_building and status = 'open') then
    raise exception 'فيه اجتماع شغال دلوقتي. عدّل الأوزان بعد ما يخلص';
  end if;
  perform public.ensure_unit_details(p_building);
  update public.unit_details d set land_m2 = nullif(r.land, 0), old_lease = coalesce(r."oldLease", false)
    from jsonb_to_recordset(p_rows) as r(unit text, land numeric, "oldLease" boolean)
    where d.building_id = p_building and d.unit_number = r.unit
      and (d.land_m2 is distinct from nullif(r.land, 0) or d.old_lease is distinct from coalesce(r."oldLease", false));
  get diagnostics n = row_count;
  if n > 0 then perform public.vote_log(p_building, 'تعديل أوزان التصويت', 'نصيب الوحدات من الأرض', n || ' وحدة'); end if;
end $$;

-- ---------- Opinion polls ----------
create or replace function public.create_poll(p_building uuid, p_title text, p_details text, p_closes_at timestamptz, p_secret boolean, p_units text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; list text[];
begin
  perform public.vote_need_admin(p_building);
  if btrim(coalesce(p_title, '')) = '' then raise exception 'اكتب السؤال'; end if;
  if p_closes_at is null or p_closes_at < now() + interval '5 minutes' or p_closes_at > now() + interval '90 days' then
    raise exception 'اختار معاد قفل من دلوقتي لحد 90 يوم';
  end if;
  if p_units is not null then
    select array_agg(g::text order by g) into list from public.buildings b, generate_series(1, b.unit_count) g
      where b.id = p_building and g::text = any (p_units);
    if list is null then raise exception 'اختار وحدة واحدة على الأقل'; end if;
  end if;
  insert into public.vote_items (building_id, kind, title, details, secret, units, closes_at, status, opened_at, created_by)
    values (p_building, 'poll', btrim(p_title), btrim(coalesce(p_details, '')), coalesce(p_secret, false), list, p_closes_at, 'open', now(), (select auth.uid()))
    returning id into v;
  if list is null then
    insert into public.notifications (building_id, title, body, link) values (p_building, 'استطلاع رأي جديد', btrim(p_title), '/votes?v=' || v);
  else
    insert into public.notifications (building_id, unit_number, title, body, link)
      select p_building, u, 'استطلاع رأي جديد', btrim(p_title), '/votes?v=' || v from unnest(list) u;
  end if;
  perform public.vote_log(p_building, 'فتح استطلاع رأي', p_title, coalesce('وحدات: ' || array_to_string(list, '، '), 'كل العمارة'));
  return v;
end $$;

-- ---------- The assembly ----------
create or replace function public.create_assembly(p_building uuid, p_title text, p_place text, p_agenda text, p_invited_on date,
  p_meets_at timestamptz, p_second_at timestamptz, p_items jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a uuid; today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform public.vote_need_admin(p_building);
  if btrim(coalesce(p_title, '')) = '' or btrim(coalesce(p_place, '')) = '' then raise exception 'اكتب عنوان الاجتماع ومكانه'; end if;
  if p_invited_on is null or p_invited_on > today or p_invited_on < today - 90 then raise exception 'تاريخ تسليم الدعوة مش مظبوط'; end if;
  if p_meets_at is null or p_meets_at < now() then raise exception 'اختار معاد اجتماع لسه ماجاش'; end if;
  if (p_meets_at at time zone 'Africa/Cairo')::date - p_invited_on < 15 then
    raise exception 'القانون بيطلب الدعوة توصل قبل الاجتماع بـ15 يوم على الأقل (مادة 84)';
  end if;
  if p_second_at is null or p_second_at < p_meets_at + interval '1 hour' or p_second_at > p_meets_at + interval '15 days' then
    raise exception 'الاجتماع التاني لازم يكون بعد الأول بساعة على الأقل و15 يوم بالكتير (مادة 81)';
  end if;
  insert into public.assemblies (building_id, title, place, agenda, invited_on, meets_at, second_at, created_by)
    values (p_building, btrim(p_title), btrim(p_place), btrim(coalesce(p_agenda, '')), p_invited_on, p_meets_at, p_second_at, (select auth.uid()))
    returning id into a;
  perform public.build_roll(a);
  insert into public.vote_items (building_id, kind, assembly_id, title, details, board, secret, created_by, created_at)
    select p_building, 'decision', a, btrim(i.title), btrim(coalesce(i.details, '')), coalesce(i.board, false),
      coalesce(i.board, false) or coalesce(i.secret, false), (select auth.uid()), now() + (x.n || ' microseconds')::interval
    from jsonb_array_elements(coalesce(p_items, '[]')) with ordinality x(j, n)
    cross join lateral jsonb_to_record(x.j) as i(title text, details text, board boolean, secret boolean)
    where btrim(coalesce(i.title, '')) <> '';
  insert into public.notifications (building_id, title, body, link)
    values (p_building, 'دعوة لاجتماع الجمعية العمومية',
      btrim(p_title) || ' · ' || to_char(p_meets_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') || ' · ' || btrim(p_place), '/votes?a=' || a);
  perform public.vote_log(p_building, 'دعوة لجمعية عمومية', p_title, 'اتسلمت الدعوة ' || p_invited_on);
  return a;
end $$;

-- A decision added after the call: allowed at the meeting when most of those present agree to look at it (regulations art 167).
create or replace function public.add_decision(p_assembly uuid, p_title text, p_details text, p_board boolean, p_secret boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.assemblies; v uuid;
begin
  select * into a from public.assemblies where id = p_assembly for update;
  perform public.vote_need_admin(a.building_id);
  if a.status not in ('called', 'open') then raise exception 'الاجتماع ده خلص'; end if;
  if btrim(coalesce(p_title, '')) = '' then raise exception 'اكتب نص القرار'; end if;
  insert into public.vote_items (building_id, kind, assembly_id, title, details, board, secret, created_by)
    values (a.building_id, 'decision', a.id, btrim(p_title), btrim(coalesce(p_details, '')), coalesce(p_board, false),
      coalesce(p_board, false) or coalesce(p_secret, false), (select auth.uid())) returning id into v;
  perform public.vote_log(a.building_id, 'إضافة بند للجمعية', p_title, a.title);
  return v;
end $$;

-- While a vote is open nobody's presence changes, so the majority can't be moved under it.
create or replace function public.assembly_for_change(p_assembly uuid) returns public.assemblies
language plpgsql security definer set search_path = '' as $$
declare a public.assemblies;
begin
  select * into a from public.assemblies where id = p_assembly for update;
  if a.id is null or a.status not in ('called', 'open') then raise exception 'الاجتماع ده خلص أو اتلغى'; end if;
  if exists (select 1 from public.vote_items where assembly_id = a.id and status = 'open') then
    raise exception 'فيه تصويت مفتوح. اقفله الأول وبعدين عدّل الحضور أو التوكيلات';
  end if;
  return a;
end $$;

create or replace function public.set_attendance(p_assembly uuid, p_unit text, p_state text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assemblies := public.assembly_for_change(p_assembly);
begin
  perform public.vote_need_admin(a.building_id);
  if p_state not in ('none', 'present', 'excused') or p_state is null then raise exception 'حالة حضور غير معروفة'; end if;
  if p_state = 'present' and now() < a.meets_at - interval '2 hours' then raise exception 'الحضور بيتسجل يوم الاجتماع'; end if;
  update public.assembly_units set attendance = p_state, proxy_unit = null, proxy_by = null, proxy_at = null
    where assembly_id = a.id and unit_number = p_unit;
  if not found then raise exception 'الوحدة دي مش في كشف الأعضاء'; end if;
end $$;

-- The member gives it from their own account, or the admin records a written one and the unit is told.
create or replace function public.set_proxy(p_assembly uuid, p_unit text, p_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assemblies := public.assembly_for_change(p_assembly); own boolean; x public.assembly_units;
begin
  own := public.speaks_for(a.building_id, p_unit, 'decision') and not public.is_blocked();
  if not own then perform public.vote_need_admin(a.building_id); end if;
  select * into x from public.assembly_units where assembly_id = a.id and unit_number = p_unit;
  if x.unit_number is null then raise exception 'الوحدة دي مش في كشف الأعضاء'; end if;
  if p_to is null then
    if x.attendance <> 'proxy' then return; end if;
    update public.assembly_units set attendance = 'none', proxy_unit = null, proxy_by = null, proxy_at = null
      where assembly_id = a.id and unit_number = p_unit;
  else
    if p_to = p_unit or not exists (select 1 from public.assembly_units where assembly_id = a.id and unit_number = p_to) then
      raise exception 'التوكيل لازم يكون لعضو تاني في الجمعية (مادة 165 من اللائحة)';
    end if;
    update public.assembly_units set attendance = 'proxy', proxy_unit = p_to, proxy_by = case when own then 'member' else 'admin' end, proxy_at = now()
      where assembly_id = a.id and unit_number = p_unit;
  end if;
  if not own then
    insert into public.notifications (building_id, unit_number, for_owner, title, body, link)
      values (a.building_id, p_unit, exists (select 1 from public.assembly_units k where k.assembly_id = a.id and k.unit_number = p_unit and k.member_kind = 'owner'),
        case when p_to is null then 'اتلغى توكيل وحدتك' else 'اتسجل توكيل لوحدتك' end,
        case when p_to is null then a.title else 'الإدارة سجلت توكيل مكتوب من وحدة ' || p_unit || ' لوحدة ' || p_to || '. لو ماعملتوش كلّم الإدارة.' end, '/votes?a=' || a.id);
  end if;
  perform public.vote_log(a.building_id, case when p_to is null then 'إلغاء توكيل' else 'تسجيل توكيل' end, 'وحدة ' || p_unit, coalesce('لوحدة ' || p_to, a.title));
end $$;

create or replace function public.start_assembly(p_assembly uuid, p_session integer) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assemblies := public.assembly_for_change(p_assembly);
begin
  perform public.vote_need_admin(a.building_id);
  if a.status <> 'called' then raise exception 'الاجتماع بدأ قبل كده'; end if;
  if p_session = 1 then
    if now() < a.meets_at then raise exception 'معاد الاجتماع لسه ماجاش'; end if;
    if now() >= a.second_at then raise exception 'معاد الاجتماع الأول فات. ابدأ الاجتماع التاني'; end if;
    if not (public.assembly_quorum(a.id) ->> 'met')::boolean then
      raise exception 'العدد ماكملش: لازم أكتر من نص الأعضاء. استنى معاد الاجتماع التاني (مادة 81)';
    end if;
  elsif p_session = 2 then
    if now() < a.second_at then raise exception 'معاد الاجتماع التاني لسه ماجاش'; end if;
    if (public.assembly_quorum(a.id) ->> 'attending')::int = 0 then raise exception 'سجّل الحضور الأول'; end if;
  else raise exception 'اختار الاجتماع الأول أو التاني';
  end if;
  perform public.build_roll(a.id);
  update public.assemblies set status = 'open', session = p_session, started_at = now() where id = a.id;
  perform public.vote_log(a.building_id, 'بدء الجمعية العمومية', a.title, 'الاجتماع ' || case p_session when 1 then 'الأول' else 'التاني' end);
end $$;

create or replace function public.open_decision(p_vote uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.vote_items; a public.assemblies; q jsonb;
begin
  select * into a from public.assemblies where id = (select assembly_id from public.vote_items where id = p_vote) for update;
  perform public.vote_need_admin(a.building_id);
  select * into v from public.vote_items where id = p_vote for update;
  if a.status <> 'open' then raise exception 'ابدأ الاجتماع الأول'; end if;
  if v.status <> 'draft' then raise exception 'التصويت ده اتفتح قبل كده'; end if;
  if exists (select 1 from public.vote_items where assembly_id = a.id and status = 'open') then raise exception 'اقفل التصويت المفتوح الأول'; end if;
  q := public.assembly_quorum(a.id);
  if (q ->> 'attending')::int = 0 or (a.session = 1 and not (q ->> 'met')::boolean) then raise exception 'الحضور دلوقتي أقل من العدد المطلوب'; end if;
  update public.vote_items set status = 'open', opened_at = now() where id = v.id;
  insert into public.notifications (building_id, title, body, link)
    values (a.building_id, 'التصويت اتفتح في الجمعية العمومية', v.title, '/votes?a=' || a.id);
  perform public.vote_log(a.building_id, 'فتح التصويت على قرار', v.title, a.title);
end $$;

-- ---------- Casting ----------
create or replace function public.keep_ballot(v public.vote_items, u text, p_choice text, p_via text) returns void
language plpgsql security definer set search_path = '' as $$
declare w numeric := 1;
begin
  if v.secret then
    -- What was chosen is not kept anywhere, so it can't be changed later either.
    insert into public.vote_ballots (vote_id, building_id, unit_number, via, cast_by) values (v.id, v.building_id, u, p_via, (select auth.uid()))
      on conflict do nothing;
    if not found then raise exception 'صوت الوحدة دي اتسجل. التصويت السري مايتغيرش بعد ما يتبعت'; end if;
    if v.kind = 'decision' then select weight into w from public.assembly_units where assembly_id = v.assembly_id and unit_number = u; end if;
    insert into public.vote_secret_totals (vote_id, choice, units, weight) values (v.id, p_choice, 1, w)
      on conflict (vote_id, choice) do update set units = public.vote_secret_totals.units + 1, weight = public.vote_secret_totals.weight + excluded.weight;
  else
    insert into public.vote_ballots (vote_id, building_id, unit_number, choice, via, cast_by) values (v.id, v.building_id, u, p_choice, p_via, (select auth.uid()))
      on conflict (vote_id, unit_number) do update set choice = excluded.choice, via = excluded.via, cast_by = excluded.cast_by;
  end if;
end $$;

create or replace function public.cast_vote(p_vote uuid, p_unit text, p_choice text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.vote_items; x public.assembly_units; how text := 'app';
begin
  -- Waits for a closing that is under way, then sees that it is closed.
  select * into v from public.vote_items where id = p_vote for share;
  if v.id is null or public.is_blocked() or not public.is_member_of(v.building_id) or public.role_in(v.building_id) = 'Contractor' then
    raise exception 'التصويت ده مش موجود';
  end if;
  if p_choice is null or p_choice not in ('yes', 'no', 'abstain') then raise exception 'اختار موافق أو غير موافق أو ممتنع'; end if;
  if v.status <> 'open' or (v.closes_at is not null and now() >= v.closes_at) then raise exception 'التصويت ده مقفول'; end if;
  if v.kind = 'poll' then
    if not public.speaks_for(v.building_id, p_unit, 'poll') then raise exception 'مالكش تصوّت باسم الوحدة دي'; end if;
    if v.units is not null and not (p_unit = any (v.units)) then raise exception 'الاستطلاع ده مش لوحدتك'; end if;
  else
    select * into x from public.assembly_units where assembly_id = v.assembly_id and unit_number = p_unit;
    if x.attendance = 'proxy' then
      if not public.speaks_for(v.building_id, x.proxy_unit, 'decision') then raise exception 'مالكش تصوّت باسم الوحدة دي'; end if;
      how := 'proxy';
    elsif not public.speaks_for(v.building_id, p_unit, 'decision') then raise exception 'مالكش تصوّت باسم الوحدة دي';
    end if;
    if not public.attends(v.assembly_id, p_unit) then raise exception 'التصويت للحاضرين في الاجتماع أو اللي موكّلين حد حاضر'; end if;
    -- In an open vote this is checked at closing, so paying in between still counts. A secret one can't be taken back out.
    if v.secret and p_unit in (select unit_number from public.units_in_arrears(v.building_id)) then
      raise exception 'على الوحدة متأخرات، والقانون مابيحسبش صوتها لحد ما تسدد (مادة 81)';
    end if;
  end if;
  perform public.keep_ballot(v, p_unit, p_choice, how);
end $$;

-- A show of hands, written down by the admin for a unit that is present and has not voted by itself. The unit is told.
create or replace function public.record_hall_vote(p_vote uuid, p_unit text, p_choice text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.vote_items;
begin
  select * into v from public.vote_items where id = p_vote for share;
  perform public.vote_need_admin(v.building_id);
  if v.kind <> 'decision' or v.secret then raise exception 'ده للتصويت العلني في الجمعية بس'; end if;
  if v.status <> 'open' then raise exception 'التصويت ده مقفول'; end if;
  if p_choice is null or p_choice not in ('yes', 'no', 'abstain') then raise exception 'اختار موافق أو غير موافق أو ممتنع'; end if;
  if not public.attends(v.assembly_id, p_unit) then raise exception 'الوحدة دي مش متسجلة حضور'; end if;
  perform 1 from public.vote_ballots where vote_id = v.id and unit_number = p_unit and via <> 'hall' for update;
  if found then raise exception 'الوحدة دي صوّتت بنفسها'; end if;
  insert into public.vote_ballots (vote_id, building_id, unit_number, choice, via, cast_by)
    values (v.id, v.building_id, p_unit, p_choice, 'hall', (select auth.uid()))
    on conflict (vote_id, unit_number) do update set choice = excluded.choice, cast_by = excluded.cast_by where public.vote_ballots.via = 'hall';
  if not found then raise exception 'الوحدة دي صوّتت بنفسها'; end if;
  insert into public.notifications (building_id, unit_number, for_owner, title, body, link)
    values (v.building_id, p_unit, exists (select 1 from public.assembly_units k where k.assembly_id = v.assembly_id and k.unit_number = p_unit and k.member_kind = 'owner'),
      'اتسجل صوت وحدتك من القاعة', v.title || ': ' || case p_choice when 'yes' then 'موافق' when 'no' then 'غير موافق' else 'ممتنع' end
      || '. لو مش صح، غيّره من صفحة التصويت قبل ما يتقفل أو كلّم الإدارة.', '/votes?a=' || v.assembly_id);
  perform public.vote_log(v.building_id, 'تسجيل صوت من القاعة', 'وحدة ' || p_unit, v.title);
end $$;

-- ---------- Counting ----------
create or replace function public.count_vote(v public.vote_items) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; late text[] := '{}'; n_all int; here int; here_w numeric; can int; can_w numeric; yes_w numeric; basis text;
begin
  if v.secret then
    select coalesce(jsonb_object_agg(t.choice, jsonb_build_object('n', t.units, 'w', t.weight)), '{}') into r from public.vote_secret_totals t where t.vote_id = v.id;
  end if;
  if v.kind = 'poll' then
    if not v.secret then
      select coalesce(jsonb_object_agg(q.choice, jsonb_build_object('n', q.n, 'w', q.n)), '{}') into r
        from (select b.choice, count(*) n from public.vote_ballots b where b.vote_id = v.id group by 1) q;
    end if;
    select coalesce(cardinality(v.units), b.unit_count) into n_all from public.buildings b where b.id = v.building_id;
    return jsonb_build_object('choices', r, 'members', n_all,
      'passed', coalesce((r -> 'yes' ->> 'n')::int, 0) > coalesce((r -> 'no' ->> 'n')::int, 0));
  end if;

  select coalesce(array_agg(x.unit_number order by x.unit_number), '{}') into late
    from public.assembly_units x join public.units_in_arrears(v.building_id) q on q.unit_number = x.unit_number
    where x.assembly_id = v.assembly_id and public.attends(v.assembly_id, x.unit_number)
      -- A secret vote was checked when it was cast.
      and not (v.secret and exists (select 1 from public.vote_ballots b where b.vote_id = v.id and b.unit_number = x.unit_number));
  if not v.secret then
    select coalesce(jsonb_object_agg(q.choice, jsonb_build_object('n', q.n, 'w', q.w)), '{}') into r
      from (select b.choice, count(*) n, sum(x.weight) w from public.vote_ballots b
        join public.assembly_units x on x.assembly_id = v.assembly_id and x.unit_number = b.unit_number
        where b.vote_id = v.id and not (b.unit_number = any (late)) group by 1) q;
  end if;
  select count(*), count(*) filter (where s.here), coalesce(sum(x.weight) filter (where s.here), 0),
      count(*) filter (where s.here and not (x.unit_number = any (late))), coalesce(sum(x.weight) filter (where s.here and not (x.unit_number = any (late))), 0)
    into n_all, here, here_w, can, can_w
    from public.assembly_units x cross join lateral (select public.attends(v.assembly_id, x.unit_number) as here) s where x.assembly_id = v.assembly_id;
  select weight_basis into basis from public.assemblies where id = v.assembly_id;
  yes_w := coalesce((r -> 'yes' ->> 'w')::numeric, 0);
  -- Arts 81 and 167: "most of the members present". So whoever is present and stays silent or abstains is not a yes.
  return jsonb_build_object('choices', r, 'members', n_all, 'attending', here, 'attendingWeight', here_w, 'entitled', can, 'entitledWeight', can_w,
    'late', to_jsonb(late), 'basis', basis, 'passed', yes_w * 2 > can_w,
    'passedByHeads', coalesce((r -> 'yes' ->> 'n')::int, 0) * 2 > can);
end $$;

create or replace function public.close_vote(p_vote uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.vote_items; r jsonb;
begin
  select * into v from public.vote_items where id = p_vote for update;
  perform public.vote_need_admin(v.building_id);
  if v.status <> 'open' or (v.closes_at is not null and now() >= v.closes_at) then raise exception 'التصويت ده مقفول'; end if;
  r := public.count_vote(v);
  update public.vote_items set status = 'closed', closed_at = now(), result = r where id = v.id;
  if v.kind = 'decision' then
    update public.vote_ballots b set counted = v.secret or not (coalesce(r -> 'late', '[]') ? b.unit_number) where b.vote_id = v.id;
    insert into public.notifications (building_id, title, body, link)
      values (v.building_id, 'نتيجة تصويت الجمعية العمومية', v.title || ': ' || case when (r ->> 'passed')::boolean then 'اتوافق عليه' else 'ماتوافقش عليه' end, '/votes?a=' || v.assembly_id);
  end if;
  perform public.vote_log(v.building_id, case v.kind when 'poll' then 'قفل استطلاع رأي' else 'قفل التصويت على قرار' end, v.title,
    case when v.kind = 'poll' then '' when (r ->> 'passed')::boolean then 'اتوافق عليه' else 'ماتوافقش عليه' end);
end $$;

create or replace function public.cancel_vote(p_vote uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.vote_items;
begin
  select * into v from public.vote_items where id = p_vote for update;
  perform public.vote_need_admin(v.building_id);
  if v.status not in ('draft', 'open') or (v.closes_at is not null and now() >= v.closes_at) then raise exception 'التصويت ده اتقفل ونتيجته مابتتغيرش'; end if;
  update public.vote_items set status = 'cancelled', closed_at = now() where id = v.id;
  perform public.vote_log(v.building_id, 'إلغاء تصويت', v.title, case v.status when 'open' then 'بعد ما اتفتح' else 'قبل ما يتفتح' end);
end $$;

create or replace function public.end_assembly(p_assembly uuid, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assemblies := public.assembly_for_change(p_assembly);
begin
  perform public.vote_need_admin(a.building_id);
  if a.status <> 'open' then raise exception 'الاجتماع لسه ما بدأش'; end if;
  update public.vote_items set status = 'cancelled', closed_at = now() where assembly_id = a.id and status = 'draft';
  update public.assemblies set status = 'ended', ended_at = now(), notes = btrim(coalesce(p_notes, '')) where id = a.id;
  perform public.vote_log(a.building_id, 'إنهاء الجمعية العمومية', a.title, '');
end $$;

create or replace function public.cancel_assembly(p_assembly uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assemblies := public.assembly_for_change(p_assembly);
begin
  perform public.vote_need_admin(a.building_id);
  if a.status <> 'called' then raise exception 'الاجتماع بدأ، فماينفعش يتلغى. أنهيه بدل كده'; end if;
  update public.vote_items set status = 'cancelled', closed_at = now() where assembly_id = a.id and status = 'draft';
  update public.assemblies set status = 'cancelled' where id = a.id;
  insert into public.notifications (building_id, title, body, link) values (a.building_id, 'اتلغى اجتماع الجمعية العمومية', a.title, '/votes?a=' || a.id);
  perform public.vote_log(a.building_id, 'إلغاء دعوة الجمعية العمومية', a.title, '');
end $$;

-- ---------- Reading ----------
-- Null while it is open, then whether it passed. Only a 'decision' is a resolution of the assembly.
create or replace function public.vote_passed(p_vote uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when v.status = 'closed' then (v.result ->> 'passed')::boolean
      when v.status = 'open' and v.closes_at <= now() then (public.count_vote(v) ->> 'passed')::boolean end
  from public.vote_items v where v.id = p_vote and public.is_member_of(v.building_id)
$$;

-- Everything the page shows, cut to what the caller may see:
--   results and who chose what come out only after closing, and in a secret vote nobody ever sees who chose what;
--   which units are in arrears is for admins and auditors, everyone else sees only their own.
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
        'startedAt', a.started_at, 'endedAt', a.ended_at, 'notes', a.notes, 'createdAt', a.created_at,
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

-- ---------- Rights ----------
revoke all on function public.vote_need_admin(uuid), public.vote_log(uuid, text, text, text), public.units_in_arrears(uuid),
  public.speaks_for(uuid, text, text), public.attends(uuid, text), public.assembly_quorum(uuid), public.build_roll(uuid),
  public.assembly_for_change(uuid), public.keep_ballot(public.vote_items, text, text, text), public.count_vote(public.vote_items)
  from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['save_vote_weights(uuid, jsonb)', 'create_poll(uuid, text, text, timestamptz, boolean, text[])',
    'create_assembly(uuid, text, text, text, date, timestamptz, timestamptz, jsonb)', 'add_decision(uuid, text, text, boolean, boolean)',
    'set_attendance(uuid, text, text)', 'set_proxy(uuid, text, text)', 'start_assembly(uuid, integer)', 'open_decision(uuid)',
    'cast_vote(uuid, text, text)', 'record_hall_vote(uuid, text, text)', 'close_vote(uuid)', 'cancel_vote(uuid)',
    'end_assembly(uuid, text)', 'cancel_assembly(uuid)', 'vote_passed(uuid)', 'building_votes(uuid)']
  loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
