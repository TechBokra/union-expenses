-- After the review of 0032: saving a compound without a change leaves no record of staff work, and admin codes
-- that were not used yet count towards the two admins a building can have.

create or replace function public.site_save_place(p_kind text, p_id uuid, p_name text, p_area text, p_address text, p_units int, p_admin_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid; was public.buildings; old public.compounds; r uuid := p_id; n text := btrim(coalesce(p_name, '')); a text := btrim(coalesce(p_area, '')); ad text := btrim(coalesce(p_address, ''));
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
    select * into old from public.compounds where id = p_id for update;
    if not found then raise exception 'not found'; end if;
    if (old.name, old.area, old.address) is not distinct from (n, a, ad) then return r; end if;
    update public.compounds set name = n, area = a, address = ad where id = p_id;
  end if;
  -- A compound has no log of its own, so its managers see the work in their account page.
  if p_kind = 'compound' then
    insert into public.staff_log (user_id, action, detail, staff_id)
      select user_id, 'place', n, (select auth.uid()) from public.compound_admins where compound_id = r;
  end if;
  return r;
end $$;

create or replace function public.site_invite(p_building uuid, p_unit text, p_name text, p_role public.user_role, p_occupant public.occupant_type) returns text
language plpgsql security definer set search_path = '' as $$
declare u text := nullif(btrim(coalesce(p_unit, '')), ''); c text; n text := btrim(coalesce(p_name, ''));
begin
  perform public.as_site_staff();
  -- Locked, so two codes made together cannot both take the last admin's place.
  perform 1 from public.buildings where id = p_building for update;
  if not found then raise exception 'اختار العمارة'; end if;
  if p_role is null or p_role = 'Contractor' then raise exception 'كود مقدم الخدمة بيطلع من صفحة العمارة نفسها'; end if;
  if p_role = 'Resident' and u is null then raise exception 'اكتب رقم الوحدة'; end if;
  if p_role = 'UnionAdmin' and (select count(*) from public.memberships where building_id = p_building and role = 'UnionAdmin')
    + (select count(*) from public.invites where building_id = p_building and role = 'UnionAdmin' and used_at is null and expires_at > now()) >= 2 then
    raise exception 'العمارة ليها مديرين اتنين، أو كود مدير لسه ما اتستخدمش. الغي الكود القديم الأول';
  end if;
  insert into public.invites (building_id, name, unit_number, occupant_type, role)
    values (p_building, n, u, case when p_role = 'Resident' then p_occupant end, p_role) returning code into c;
  perform public.log_site_work(p_building, 'كود دعوة لعضو', coalesce(nullif(n, ''), 'من غير اسم'),
    concat_ws(' · ', case p_role when 'UnionAdmin' then 'مدير الاتحاد' else 'ساكن' end, 'وحدة ' || u));
  perform public.tell_admins(p_building, 'إدارة الموقع عملت كود دعوة');
  return c;
end $$;

notify pgrst, 'reload schema';
