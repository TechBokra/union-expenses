-- The tool is now free for New Heliopolis City: no paid plans.
-- Every account may open up to 20 buildings and 20 compounds. The cap only stops abuse; staff can raise it
-- for one account with set_plan(). Accounts that already have a higher cap keep it, with no expiry.
create or replace function public.my_plan()
returns table (plan text, max_buildings int, active_until date, buildings_used int)
language sql stable security definer set search_path = '' as $$
  select 'free'::text, greatest(20, coalesce(s.max_buildings, 0)), null::date,
    (select count(*)::int from public.buildings where created_by = me.uid)
  from (select (select auth.uid()) as uid) me
  left join public.subscriptions s on s.user_id = me.uid
$$;

create or replace function public.create_building(p_name text, p_address text, p_unit_count int, p_admin_contact text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid; lim int; used int;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  -- One creation at a time per account, so two parallel requests can't both pass the limit.
  perform pg_advisory_xact_lock(hashtext('create_building:' || (select auth.uid())::text));
  select max_buildings, buildings_used into lim, used from public.my_plan();
  if used >= lim then
    raise exception 'وصلت لأقصى عدد عمارات للحساب الواحد (%). ابعتلنا من زرار «ملاحظاتك» ونزوّده لك مجاناً.', lim;
  end if;
  insert into public.buildings (name, address, unit_count, admin_contact, created_by)
    values (p_name, coalesce(p_address, ''), greatest(p_unit_count, 1), coalesce(p_admin_contact, ''), (select auth.uid()))
    returning id into b;
  insert into public.memberships (user_id, building_id, role) values ((select auth.uid()), b, 'UnionAdmin');
  return b;
end $$;

create or replace function public.create_compound(p_name text, p_area text, p_address text, p_contact text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid; lim int; uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext('create_compound:' || uid::text));
  select max_buildings into lim from public.my_plan();
  if (select count(*) from public.compounds where created_by = uid) >= lim then
    raise exception 'وصلت لأقصى عدد كمبوندات للحساب الواحد (%). ابعتلنا من زرار «ملاحظاتك» ونزوّده لك مجاناً.', lim;
  end if;
  insert into public.compounds (name, area, address, contact, created_by)
    values (btrim(p_name), btrim(coalesce(p_area, '')), btrim(coalesce(p_address, '')), btrim(coalesce(p_contact, '')), uid)
    returning id into c;
  insert into public.compound_admins (compound_id, user_id) values (c, uid);
  return c;
end $$;

-- Staff lookup shows the cap that really applies.
create or replace function public.plan_lookup(p_email text)
returns table (user_id uuid, email text, name text, plan text, max_buildings int, active_until date, buildings_used int, notes text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select u.id, u.email::text, coalesce(p.name, ''), 'free'::text, greatest(20, coalesce(s.max_buildings, 0)), null::date,
      (select count(*)::int from public.buildings where created_by = u.id), coalesce(s.notes, '')
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.subscriptions s on s.user_id = u.id
    where lower(u.email) = lower(trim(p_email));
end $$;

-- ---------- Browse by neighborhood (no sign-in) ----------
-- Same fields and the same "hidden from search" choice as search_buildings, but the whole
-- neighborhood name must match: "الحي الثالث" must not bring "الحي الثالث عشر".
create or replace function public.buildings_in_area(p_area text)
returns table (name text, area text, compound_name text, link_code text)
language sql stable security definer set search_path = '' as $$
  select b.name, coalesce(nullif(b.area, ''), c.area, ''), coalesce(c.name, ''), b.link_code
  from public.buildings b left join public.compounds c on c.id = b.compound_id
  where b.searchable and public.ar_norm(p_area) <> ''
    and public.ar_norm(coalesce(nullif(b.area, ''), c.area, '')) = public.ar_norm(p_area)
  order by b.name, b.link_code limit 200
$$;

create or replace function public.area_counts()
returns table (area text, buildings int)
language sql stable security definer set search_path = '' as $$
  select min(x.area), count(*)::int from (
    select btrim(coalesce(nullif(b.area, ''), c.area, '')) as area
    from public.buildings b left join public.compounds c on c.id = b.compound_id
    where b.searchable
  ) x where x.area <> '' group by public.ar_norm(x.area)
$$;

revoke execute on function public.buildings_in_area(text), public.area_counts() from public;
grant execute on function public.buildings_in_area(text), public.area_counts() to anon, authenticated;

-- ---------- City pictures on the public pages ----------
-- The app ships with default pictures. Staff can replace, caption or hide each one from /platform.
create table public.city_photos (
  slot text primary key check (slot in ('hero', 'photo1', 'photo2', 'photo3')),
  -- File in the public "city" bucket; null = the default picture.
  path text check (length(path) <= 200),
  caption text not null default '' check (length(caption) <= 80),
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.city_photos enable row level security;
create policy "everyone sees city photos" on public.city_photos for select to anon, authenticated using (true);
create policy "staff add city photos" on public.city_photos for insert to authenticated with check ((select public.is_platform_admin()));
create policy "staff change city photos" on public.city_photos for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke all on public.city_photos from anon, authenticated;
grant select on public.city_photos to anon, authenticated;
grant insert, update on public.city_photos to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('city', 'city', true, 3145728, array['image/jpeg'])
  on conflict (id) do nothing;
create policy "staff list city files" on storage.objects for select to authenticated
  using (bucket_id = 'city' and (select public.is_platform_admin()));
create policy "staff upload city files" on storage.objects for insert to authenticated
  with check (bucket_id = 'city' and (select public.is_platform_admin()));
create policy "staff delete city files" on storage.objects for delete to authenticated
  using (bucket_id = 'city' and (select public.is_platform_admin()));
