-- Site staff help people with their setup. What they really change is written down as the site administration's work, in the same
-- transaction, so a refused or failed step leaves no line. They still see no payment, balance or fee.
-- Additive, except site_users(), which only the staff area reads.

-- ---------- 1) Whose work it is ----------
alter table public.audit_logs add column by_site boolean not null default false;

-- The first line of every function that changes something for others from the staff area. The mark ends with the transaction.
create or replace function public.as_site_staff() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  perform set_config('app.site_staff', '1', true);
end $$;

-- A staff member who also manages a building is its admin while using the building's own pages.
create or replace function public.mark_site_work() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.by_site := coalesce(current_setting('app.site_staff', true), '') = '1' and public.is_platform_admin();
  if new.by_site then
    new.actor_name := 'إدارة الموقع';
    new.actor_role := 'فريق الموقع';
  end if;
  return new;
end $$;
create trigger audit_logs_site before insert on public.audit_logs for each row execute function public.mark_site_work();

-- Until now anyone outside the building (a compound's manager, someone who just left) was written down as the site administration.
create or replace function public.actor_role(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when m.role = 'UnionAdmin' then 'مدير الاتحاد' when m.is_auditor then 'مراجع حسابات'
                 when m.role = 'Contractor' then 'مقدم خدمة' else 'ساكن' end
     from public.memberships m where m.user_id = (select auth.uid()) and m.building_id = b),
    case when (select auth.uid()) is null then 'النظام'
      when exists (select 1 from public.buildings k join public.compound_admins a on a.compound_id = k.compound_id
        where k.id = b and a.user_id = (select auth.uid())) then 'مدير الكمبوند'
      else 'مش عضو دلوقتي' end)
$$;

create or replace function public.log_site_work(p_building uuid, p_action text, p_target text, p_details text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (building_id, actor_id, actor_name, actor_role, action, target, details, by_server)
    values (p_building, (select auth.uid()), '', '', p_action, left(p_target, 300), left(p_details, 2000), true)
$$;
create or replace function public.tell_admins(p_building uuid, p_title text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (building_id, for_admins, title, body, link)
    values (p_building, true, p_title, 'التفاصيل فوق الإشعارات، في «شغل إدارة الموقع».', '/notifications?tab=alerts')
$$;

-- What the site administration did in a building, for its people. Who was added or removed is told to its admins and auditors only.
create or replace function public.site_work(p_building uuid)
returns table (id uuid, created_at timestamptz, action text, target text, details text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.created_at, l.action, case when i.all_of_it or l.action not like '%عضو%' then l.target else '' end,
    case when i.all_of_it then l.details else '' end
  from public.audit_logs l cross join (select public.can_inspect(p_building) as all_of_it) i
  where l.building_id = p_building and l.by_site and not public.is_blocked()
    and public.is_member_of(p_building) and public.role_in(p_building) <> 'Contractor'
  order by l.created_at desc, l.id limit 100
$$;

-- And in the caller's own account. The reason of a suspension is for the staff only.
create or replace function public.my_site_log()
returns table (id bigint, created_at timestamptz, action text, detail text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.created_at, l.action, case when l.action in ('suspended', 'active') then '' else l.detail end
  from public.staff_log l where l.user_id = (select auth.uid()) and not public.is_blocked()
  order by l.created_at desc, l.id desc limit 50
$$;

-- ---------- 2) The staff functions of 0016 and 0017, now marked and told ----------
create or replace function public.places_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_array(
    (select jsonb_agg(jsonb_build_array(m.building_id, m.role) order by m.building_id) from public.memberships m where m.user_id = p_user),
    (select jsonb_agg(jsonb_build_array(x.building_id, x.unit_number, x.occupant_type) order by x.building_id, x.unit_number)
      from public.membership_units x where x.user_id = p_user))
$$;

create or replace function public.site_move_user(p_user uuid, p_from uuid, p_from_unit text, p_to uuid, p_unit text,
  p_role public.user_role, p_occupant public.occupant_type, p_request uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare u text := nullif(btrim(coalesce(p_unit, '')), ''); f text := nullif(btrim(coalesce(p_from_unit, '')), ''); src public.memberships; d text; was jsonb := public.places_of(p_user);
begin
  perform public.as_site_staff();
  if not exists (select 1 from public.buildings where id = p_to) then raise exception 'اختار العمارة'; end if;
  if u is null and p_role = 'Resident' and p_from is distinct from p_to then raise exception 'اكتب رقم الوحدة الجديدة'; end if;
  if p_from is not null then
    select * into src from public.memberships where user_id = p_user and building_id = p_from for update;
    if src.user_id is null then raise exception 'المستخدم مش عضو في العمارة دي'; end if;
    if f is not null and not exists (select 1 from public.membership_units where user_id = p_user and building_id = p_from and unit_number = f) then
      raise exception 'الوحدة دي مش مربوطة بالمستخدم';
    end if;
  end if;

  insert into public.memberships (user_id, building_id, role) values (p_user, p_to, p_role)
    on conflict (user_id, building_id) do update set role = excluded.role;
  if u is not null then
    insert into public.membership_units (user_id, building_id, unit_number, occupant_type) values (p_user, p_to, u, p_occupant)
      on conflict (user_id, building_id, unit_number) do update set occupant_type = coalesce(excluded.occupant_type, public.membership_units.occupant_type);
  end if;

  if p_from is not null and (p_from <> p_to or u is not null) then
    delete from public.membership_units
      where user_id = p_user and building_id = p_from and (f is null or unit_number = f)
        and not (p_from = p_to and unit_number = u);
    if p_from <> p_to and (f is null or (src.role <> 'UnionAdmin'
        and not exists (select 1 from public.membership_units where user_id = p_user and building_id = p_from))) then
      delete from public.memberships where user_id = p_user and building_id = p_from;
    end if;
  end if;

  if public.places_of(p_user) = was then raise exception 'مفيش حاجة اتغيرت: ده مكانه ودوره دلوقتي'; end if;
  select concat_ws(' ', (select b.name from public.buildings b where b.id = p_from), f) || ' ← ' || concat_ws(' ', b.name, u) || ' · '
      || case p_role when 'UnionAdmin' then 'مدير الاتحاد' when 'Contractor' then 'مقاول' else 'عضو' end
    into d from public.buildings b where b.id = p_to;
  perform public.finish_staff_action(p_user, 'move', d, p_request, 'transfer');
  -- Only the unit's people and the building's admins can see a notification that carries a unit.
  if u is not null then
    insert into public.notifications (building_id, unit_number, title, body)
      values (p_to, u, 'مستخدم جديد على الوحدة ' || u, 'إدارة الموقع نقلت مستخدم للوحدة دي. راجعوا قائمة الأعضاء.');
  else
    perform public.tell_admins(p_to, 'إدارة الموقع غيّرت دور عضو');
  end if;
  if p_from <> p_to then perform public.tell_admins(p_from, 'إدارة الموقع نقلت عضو من العمارة'); end if;
end $$;

create or replace function public.site_remove_member(p_user uuid, p_building uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.as_site_staff();
  delete from public.memberships where user_id = p_user and building_id = p_building;
  if not found then raise exception 'المستخدم مش عضو في العمارة دي'; end if;
  perform public.tell_admins(p_building, 'إدارة الموقع شالت عضو من العمارة');
  perform public.finish_staff_action(p_user, 'remove', (select name from public.buildings where id = p_building), null, null);
end $$;

create or replace function public.site_delete_user(p_user uuid, p_request uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare n text; gone constant text := 'حساب محذوف';
begin
  perform public.as_site_staff();
  if exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'مينفعش تلغي حساب من فريق الموقع'; end if;
  if p_request is not null and not exists (
    select 1 from public.account_requests where id = p_request and user_id = p_user and kind = 'cancel' and status = 'pending' for update) then
    raise exception 'الطلب ده اترد عليه قبل كده أو اتسحب';
  end if;
  perform 1 from public.compounds c join public.compound_admins a on a.compound_id = c.id where a.user_id = p_user for update of c;
  select c.name into n from public.compound_admins a join public.compounds c on c.id = a.compound_id
    where a.user_id = p_user and not exists (select 1 from public.compound_admins o where o.compound_id = a.compound_id and o.user_id <> p_user) limit 1;
  if n is not null then raise exception 'ده المدير الوحيد لكمبوند %. لازم يبقى فيه مدير تاني الأول', n; end if;
  select b.name into n from public.memberships m join public.buildings b on b.id = m.building_id
    where m.user_id = p_user and m.role = 'UnionAdmin' and not exists (
      select 1 from public.memberships o where o.building_id = m.building_id and o.role = 'UnionAdmin' and o.user_id <> p_user) limit 1;
  if n is not null then raise exception 'ده المدير الوحيد لعمارة %. انقل الإدارة لحد تاني الأول', n; end if;

  update public.announcement_comments set author_name = gone where author_id = p_user;
  update public.maintenance_tickets set reported_by = gone where reported_by_id = p_user;
  update public.invites set name = '' where used_by = p_user;
  update public.staff_log set detail = '' where user_id = p_user;
  perform public.tell_admins(m.building_id, 'إدارة الموقع ألغت حساب عضو') from public.memberships m where m.user_id = p_user;
  delete from auth.users where id = p_user;
  if not found then raise exception 'not found'; end if;
  insert into public.staff_log (action, staff_id) values ('cancelled', (select auth.uid()));
end $$;

create or replace function public.site_save_place(p_kind text, p_id uuid, p_name text, p_area text, p_address text, p_units int, p_admin_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid; was public.buildings; r uuid := p_id; n text := btrim(coalesce(p_name, '')); a text := btrim(coalesce(p_area, '')); ad text := btrim(coalesce(p_address, ''));
begin
  perform public.as_site_staff();
  if p_kind is null or p_kind not in ('building', 'compound') then raise exception 'unknown kind'; end if;
  if length(n) not between 1 and 120 then raise exception 'اكتب الاسم'; end if;
  if length(ad) > 300 or length(a) > 120 then raise exception 'العنوان أو الحي طويل زيادة'; end if;
  if p_kind = 'building' and coalesce(p_units, 0) not between 1 and 2000 then raise exception 'اكتب عدد الوحدات'; end if;
  if p_id is null then
    select id into uid from auth.users where lower(email) = lower(btrim(p_admin_email));
    if uid is null then raise exception 'مفيش حساب بإيميل المدير ده. لازم يعمل حساب الأول'; end if;
    if exists (select 1 from public.account_blocks where user_id = uid) then raise exception 'حساب المدير ده موقوف'; end if;
    if p_kind = 'building' then
      insert into public.buildings (name, area, address, unit_count, created_by) values (n, a, ad, p_units, uid) returning id into r;
      insert into public.memberships (user_id, building_id, role) values (uid, r, 'UnionAdmin');
      perform public.log_site_work(r, 'تسجيل العمارة', n, '');
    else
      insert into public.compounds (name, area, address, created_by) values (n, a, ad, uid) returning id into r;
      insert into public.compound_admins (compound_id, user_id) values (r, uid);
    end if;
  elsif p_kind = 'building' then
    select * into was from public.buildings where id = p_id for update;
    if not found then raise exception 'not found'; end if;
    if (was.name, was.area, was.address, was.unit_count) is distinct from (n, a, ad, p_units) then
      update public.buildings set name = n, area = a, address = ad, unit_count = p_units where id = p_id;
      perform public.tell_admins(p_id, 'إدارة الموقع عدّلت بيانات العمارة');
    end if;
  else
    update public.compounds set name = n, area = a, address = ad where id = p_id;
    if not found then raise exception 'not found'; end if;
  end if;
  -- A compound has no log of its own, so its managers see the work in their account page.
  if p_kind = 'compound' then
    insert into public.staff_log (user_id, action, detail, staff_id)
      select user_id, 'place', n, (select auth.uid()) from public.compound_admins where compound_id = r;
  end if;
  return r;
end $$;

create or replace function public.site_delete_place(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.as_site_staff();
  if p_kind = 'building' then
    -- Locked first, so nobody records a payment between the check and the delete.
    perform 1 from public.buildings where id = p_id for update;
    if public.place_has_records(p_kind, p_id) then raise exception 'العمارة ليها حسابات مسجلة ومينفعش تتمسح. تقدر تخفيها من البحث'; end if;
    insert into public.staff_log (user_id, action, detail, staff_id) select m.user_id, 'place_deleted', b.name, (select auth.uid())
      from public.memberships m join public.buildings b on b.id = m.building_id where b.id = p_id;
    delete from public.buildings where id = p_id;
  elsif p_kind = 'compound' then
    perform 1 from public.compounds where id = p_id for update;
    if public.place_has_records(p_kind, p_id) then raise exception 'الكمبوند ليه مصروفات مسجلة ومينفعش يتمسح. تقدر تخفيه من البحث'; end if;
    insert into public.staff_log (user_id, action, detail, staff_id) select a.user_id, 'place_deleted', c.name, (select auth.uid())
      from public.compound_admins a join public.compounds c on c.id = a.compound_id where c.id = p_id;
    delete from public.compounds where id = p_id;
  else
    raise exception 'unknown kind';
  end if;
  if not found then raise exception 'not found'; end if;
end $$;

create or replace function public.set_staff_hidden(p_kind text, p_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.as_site_staff();
  if p_kind = 'building' then
    update public.buildings set staff_hidden = p_hidden where id = p_id;
    perform public.tell_admins(b.id, case when p_hidden then 'إدارة الموقع أخفت العمارة من البحث' else 'إدارة الموقع رجّعت العمارة للبحث' end)
      from public.buildings b where b.id = p_id;
  elsif p_kind = 'compound' then
    update public.compounds set staff_hidden = p_hidden where id = p_id;
  else
    raise exception 'unknown kind';
  end if;
  if not found then raise exception 'not found'; end if;
end $$;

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
      'sent_on', 'اتبعت للوحدة المحلية', 'sent_note', 'بيان الإرسال', 'since_date', 'من يوم',
      'area', 'الحي', 'staff_hidden', 'مخفية من البحث بقرار إدارة الموقع')) ->> c, c)
$$;
drop trigger buildings_log on public.buildings;
create trigger buildings_log after update on public.buildings for each row
  execute function public.log_change('بيانات العمارة', 'name', 'name', 'area', 'address', 'unit_count', 'admin_contact', 'searchable', 'staff_hidden');

-- ---------- 3) Where people are stuck ----------
-- The steps of src/services/setup.ts that a building has not done yet. Yes or no only, never an amount.
create or replace function public.setup_missing(p_building uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when b.photo_path is null then 'photo' end,
    case when not exists (select 1 from public.units u where u.building_id = b.id and u.area_m2 > 0) then 'units' end,
    case when not exists (select 1 from public.units u where u.building_id = b.id and u.monthly_fee > 0)
      and not exists (select 1 from public.unit_details d where d.building_id = b.id and d.owner_fee > 0) then 'fees' end,
    case when not exists (select 1 from public.invites i where i.building_id = b.id)
      and not exists (select 1 from public.membership_units x where x.building_id = b.id) then 'invite' end,
    case when not exists (select 1 from public.transactions t where t.building_id = b.id) then 'first' end], null)
  from public.buildings b where b.id = p_building
$$;

create or replace function public.site_user_needs(p_user uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when u.last_sign_in_at is null then 'never' when u.last_sign_in_at < now() - interval '30 days' then 'quiet' end,
    case when not exists (select 1 from public.memberships m where m.user_id = u.id)
      and not exists (select 1 from public.compound_admins a where a.user_id = u.id) then 'no_place' end,
    case when exists (select 1 from public.memberships m where m.user_id = u.id and m.role = 'Resident'
      and not exists (select 1 from public.membership_units x where x.user_id = u.id and x.building_id = m.building_id)) then 'no_unit' end,
    case when not exists (select 1 from public.profiles p where p.id = u.id and btrim(p.name) <> '') then 'no_name' end,
    case when exists (select 1 from public.memberships m where m.user_id = u.id and m.role = 'UnionAdmin'
      and public.setup_missing(m.building_id) <> '{}') then 'setup' end], null)
  from auth.users u where u.id = p_user
$$;

drop function public.site_users(text);
create function public.site_users(p_q text default '', p_show text default '')
returns table (id uuid, name text, email text, created_at timestamptz, last_seen timestamptz, state text, is_staff boolean,
  places jsonb, compounds jsonb, log jsonb, needs text[])
language plpgsql stable security definer set search_path = '' as $$
declare q text := public.ar_norm(p_q);
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select u.id, coalesce(p.name, ''), coalesce(u.email::text, ''), u.created_at, u.last_sign_in_at, case when k.user_id is null then 'active' else 'suspended' end,
      exists (select 1 from public.platform_admins a where a.user_id = u.id),
      coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'role', m.role, 'occupant', m.occupant_type, 'joined', m.created_at,
          'missing', case when m.role = 'UnionAdmin' then to_jsonb(public.setup_missing(b.id)) else '[]' end,
          'units', coalesce((select jsonb_agg(x.unit_number order by x.created_at, x.unit_number) from public.membership_units x
            where x.user_id = u.id and x.building_id = b.id), '[]')) order by b.name)
        from public.memberships m join public.buildings b on b.id = m.building_id where m.user_id = u.id), '[]'),
      coalesce((select jsonb_agg(c.name order by c.name) from public.compound_admins a join public.compounds c on c.id = a.compound_id
        where a.user_id = u.id), '[]'),
      coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'detail', l.detail, 'at', l.created_at) order by l.created_at desc)
        from (select * from public.staff_log s where s.user_id = u.id order by s.created_at desc limit 10) l), '[]'), n.needs
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.account_blocks k on k.user_id = u.id
    cross join lateral (select public.site_user_needs(u.id) as needs) n
    where (coalesce(p_show, '') = '' or p_show = any (n.needs)) and (q = '' or strpos(public.ar_norm(coalesce(p.name, '') || ' ' || coalesce(u.email::text, '')), q) > 0
      or exists (select 1 from public.memberships m join public.buildings b on b.id = m.building_id
        where m.user_id = u.id and strpos(public.ar_norm(b.name), q) > 0))
    order by u.created_at desc, u.id limit 100;
end $$;

create or replace function public.site_user_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return (select coalesce(jsonb_object_agg(k, n), '{}') from (
    select k, count(*) n from auth.users u cross join lateral unnest(public.site_user_needs(u.id)) k group by k) x);
end $$;

-- One building as staff need it to help: its setup, units, people and open invites. No fee, payment, balance, phone or access code.
create or replace function public.site_building(p_building uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return (select jsonb_build_object('id', b.id, 'name', b.name, 'link_code', b.link_code, 'missing', to_jsonb(public.setup_missing(b.id)),
    'units', (select jsonb_agg(jsonb_build_object('unit', g::text, 'area', coalesce(u.area_m2, 0), 'type', coalesce(d.unit_type, 'apartment'),
        'occupancy', coalesce(d.occupancy, 'owner_occupied'),
        'people', (select count(*) from public.membership_units x where x.building_id = b.id and x.unit_number = g::text),
        'invited', exists (select 1 from public.invites i where i.building_id = b.id and i.unit_number = g::text and i.used_at is null and i.expires_at > now())) order by g)
      from generate_series(1, b.unit_count) g
      left join public.units u on u.building_id = b.id and u.unit_number = g::text
      left join public.unit_details d on d.building_id = b.id and d.unit_number = g::text),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(p.name, ''), 'email', coalesce(a.email::text, ''), 'role', m.role,
        'units', (select coalesce(jsonb_agg(x.unit_number order by x.created_at, x.unit_number), '[]') from public.membership_units x where x.user_id = m.user_id and x.building_id = b.id),
        'joined', m.created_at, 'last_seen', a.last_sign_in_at) order by m.role = 'UnionAdmin' desc, m.created_at), '[]')
      from public.memberships m join auth.users a on a.id = m.user_id left join public.profiles p on p.id = m.user_id where m.building_id = b.id),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('code', i.code, 'name', i.name, 'unit', i.unit_number, 'occupant', i.occupant_type, 'role', i.role,
        'expires_at', i.expires_at) order by i.created_at desc, length(i.unit_number), i.unit_number, i.code), '[]')
      from public.invites i where i.building_id = b.id and i.used_at is null and i.expires_at > now() and i.role <> 'Contractor'),
    'log', (select coalesce(jsonb_agg(to_jsonb(l)), '[]') from (
        select l.id, l.created_at, l.action, l.target, l.details from public.audit_logs l where l.building_id = b.id and l.by_site
        order by l.created_at desc, l.id limit 50) l))
    from public.buildings b where b.id = p_building);
end $$;

-- ---------- 4) Helping ----------
-- p_rows: [{"unit": "1", "area": 120, "type": "apartment", "occupancy": "rented"}]. A missing value stays as it is. Returns how many units changed.
create or replace function public.site_save_units(p_building uuid, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; u public.units; d public.unit_details; total int; done text[] := '{}'; changed boolean;
begin
  perform public.as_site_staff();
  select unit_count into total from public.buildings where id = p_building for update;
  if total is null then raise exception 'اختار العمارة'; end if;
  for r in select * from jsonb_to_recordset(p_rows) x(unit text, area numeric, type text, occupancy text) loop
    if r.unit is null or not exists (select 1 from generate_series(1, total) g where g::text = r.unit) then raise exception 'الوحدة % مش موجودة في العمارة', coalesce(r.unit, ''); end if;
    if r.area < 0 or r.area >= 100000 then raise exception 'مساحة الوحدة % مش صحيحة', r.unit; end if;
    changed := false;
    select * into u from public.units where building_id = p_building and unit_number = r.unit;
    if r.area is not null and coalesce(u.area_m2, 0) <> round(r.area, 2) then
      insert into public.units (building_id, unit_number, area_m2) values (p_building, r.unit, r.area)
        on conflict (building_id, unit_number) do update set area_m2 = excluded.area_m2;
      changed := true;
    end if;
    select * into d from public.unit_details where building_id = p_building and unit_number = r.unit;
    if coalesce(r.type, d.unit_type, 'apartment') <> coalesce(d.unit_type, 'apartment')
      or coalesce(r.occupancy, d.occupancy, 'owner_occupied') <> coalesce(d.occupancy, 'owner_occupied') then
      if r.occupancy <> 'rented' and exists (select 1 from public.membership_units x
        where x.building_id = p_building and x.unit_number = r.unit and x.occupant_type = 'tenant') then
        raise exception 'الوحدة % ليها حساب مستأجر، ومدير العمارة هو اللي ينهي الإيجار', r.unit;
      end if;
      insert into public.unit_details (building_id, unit_number, unit_type, occupancy)
        values (p_building, r.unit, coalesce(r.type, 'apartment'), coalesce(r.occupancy, 'owner_occupied'))
        on conflict (building_id, unit_number) do update set
          unit_type = coalesce(r.type, public.unit_details.unit_type), occupancy = coalesce(r.occupancy, public.unit_details.occupancy);
      changed := true;
    end if;
    if changed then done := done || r.unit; end if;
  end loop;
  if cardinality(done) = 0 then raise exception 'مفيش حاجة اتغيرت'; end if;
  perform public.log_site_work(p_building, 'ضبط بيانات الوحدات', cardinality(done) || ' وحدة', 'الوحدات: ' || array_to_string(done, '، '));
  perform public.tell_admins(p_building, 'إدارة الموقع ضبطت بيانات الوحدات');
  return cardinality(done);
end $$;

create or replace function public.site_invite(p_building uuid, p_unit text, p_name text, p_role public.user_role, p_occupant public.occupant_type) returns text
language plpgsql security definer set search_path = '' as $$
declare u text := nullif(btrim(coalesce(p_unit, '')), ''); c text; n text := btrim(coalesce(p_name, ''));
begin
  perform public.as_site_staff();
  if not exists (select 1 from public.buildings where id = p_building) then raise exception 'اختار العمارة'; end if;
  if p_role is null or p_role = 'Contractor' then raise exception 'كود مقدم الخدمة بيطلع من صفحة العمارة نفسها'; end if;
  if p_role = 'Resident' and u is null then raise exception 'اكتب رقم الوحدة'; end if;
  if p_role = 'UnionAdmin' and (select count(*) from public.memberships where building_id = p_building and role = 'UnionAdmin') >= 2 then
    raise exception 'العمارة ليها مديرين اتنين بالفعل';
  end if;
  insert into public.invites (building_id, name, unit_number, occupant_type, role)
    values (p_building, n, u, case when p_role = 'Resident' then p_occupant end, p_role) returning code into c;
  perform public.log_site_work(p_building, 'كود دعوة لعضو', coalesce(nullif(n, ''), 'من غير اسم'),
    concat_ws(' · ', case p_role when 'UnionAdmin' then 'مدير الاتحاد' else 'ساكن' end, 'وحدة ' || u));
  perform public.tell_admins(p_building, 'إدارة الموقع عملت كود دعوة');
  return c;
end $$;

-- A code for each unit that has neither an account nor an open code. Returns how many were made.
create or replace function public.site_invite_all(p_building uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; list text;
begin
  perform public.as_site_staff();
  -- Two presses together must not make two codes for one unit.
  perform 1 from public.buildings where id = p_building for update;
  with made as (
    insert into public.invites (building_id, unit_number, role)
      select b.id, g::text, 'Resident' from public.buildings b, generate_series(1, b.unit_count) g
      where b.id = p_building and not exists (select 1 from public.membership_units x where x.building_id = b.id and x.unit_number = g::text)
        and not exists (select 1 from public.invites i where i.building_id = b.id and i.unit_number = g::text and i.used_at is null and i.expires_at > now())
      returning unit_number)
  select count(*), string_agg(unit_number, '، ' order by length(unit_number), unit_number) into n, list from made;
  if n = 0 then raise exception 'كل وحدة ليها حساب أو كود شغال'; end if;
  perform public.log_site_work(p_building, 'أكواد دعوة للوحدات', n || ' وحدة', 'الوحدات: ' || list);
  perform public.tell_admins(p_building, 'إدارة الموقع عملت أكواد دعوة للسكان');
  return n;
end $$;

create or replace function public.site_cancel_invite(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invites;
begin
  perform public.as_site_staff();
  delete from public.invites where code = p_code and used_at is null and role <> 'Contractor' returning * into i;
  if i.code is null then raise exception 'الكود ده اتستخدم أو اتلغى'; end if;
  perform public.log_site_work(i.building_id, 'إلغاء كود دعوة لعضو', coalesce(nullif(i.name, ''), 'من غير اسم'), coalesce('وحدة ' || i.unit_number, ''));
  perform public.tell_admins(i.building_id, 'إدارة الموقع لغت كود دعوة');
end $$;

create or replace function public.site_rename_user(p_user uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare n text := btrim(coalesce(p_name, '')); was text; b uuid;
begin
  perform public.as_site_staff();
  if length(n) not between 1 and 120 then raise exception 'اكتب الاسم'; end if;
  select name into was from public.profiles where id = p_user for update;
  if not found then raise exception 'not found'; end if;
  if was = n then raise exception 'ده اسمه دلوقتي'; end if;
  update public.profiles set name = n where id = p_user;
  perform public.finish_staff_action(p_user, 'name', coalesce(nullif(was, ''), 'من غير اسم') || ' ← ' || n, null, null);
  for b in select building_id from public.memberships where user_id = p_user loop
    perform public.log_site_work(b, 'تعديل اسم عضو', n, 'الاسم: ' || coalesce(nullif(was, ''), 'فاضي') || ' ← ' || n);
    perform public.tell_admins(b, 'إدارة الموقع عدّلت اسم عضو');
  end loop;
end $$;

-- Steps that stay with the building's admin (the photo, the fees, the first payment) get a reminder, once a day each.
create or replace function public.site_remind(p_building uuid, p_step text) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := case p_step when 'photo' then 'صورة العمارة' when 'units' then 'مساحات الوحدات' when 'fees' then 'الاشتراك الشهري لكل وحدة'
  when 'invite' then 'دعوة السكان' when 'first' then 'أول معاملة' end;
begin
  perform public.as_site_staff();
  if t is null or not coalesce(p_step = any (public.setup_missing(p_building)), false) then raise exception 'الخطوة دي خلصت خلاص'; end if;
  perform 1 from public.buildings where id = p_building for update;
  if exists (select 1 from public.audit_logs where building_id = p_building and by_site and action = 'تذكير لمدير الاتحاد' and target = t
    and created_at > now() - interval '1 day') then raise exception 'التذكير ده اتبعت خلال آخر 24 ساعة'; end if;
  insert into public.notifications (building_id, for_admins, title, body, link)
    values (p_building, true, 'باقي خطوة في تجهيز العمارة: ' || t, 'تذكير من إدارة الموقع. لو محتاج مساعدة ابعتلنا من «ملاحظاتك».',
      case p_step when 'invite' then '/settings' when 'first' then '' else '/building' end);
  perform public.log_site_work(p_building, 'تذكير لمدير الاتحاد', t, '');
end $$;

-- ---------- 5) Rights ----------
revoke all on function public.as_site_staff(), public.mark_site_work(), public.log_site_work(uuid, text, text, text), public.tell_admins(uuid, text),
  public.places_of(uuid), public.setup_missing(uuid), public.site_user_needs(uuid), public.actor_role(uuid), public.field_label(text) from public, anon, authenticated;
revoke all on function public.site_work(uuid), public.my_site_log(), public.site_users(text, text), public.site_user_counts(), public.site_building(uuid),
  public.site_save_units(uuid, jsonb), public.site_invite(uuid, text, text, public.user_role, public.occupant_type), public.site_invite_all(uuid),
  public.site_cancel_invite(text), public.site_rename_user(uuid, text), public.site_remind(uuid, text) from public, anon;
grant execute on function public.site_work(uuid), public.my_site_log(), public.site_users(text, text), public.site_user_counts(), public.site_building(uuid),
  public.site_save_units(uuid, jsonb), public.site_invite(uuid, text, text, public.user_role, public.occupant_type), public.site_invite_all(uuid),
  public.site_cancel_invite(text), public.site_rename_user(uuid, text), public.site_remind(uuid, text) to authenticated;
notify pgrst, 'reload schema';
