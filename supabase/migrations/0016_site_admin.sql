-- Site-level admin area (/platform): the public pages' texts, neighborhoods and compound directory can be
-- edited without code, plus site-wide counts and hiding a building or compound from the public search.
-- Staff = platform_admins. Nothing here opens a building's accounts, payments or residents to staff.
-- Additive: the app version that was live before this migration keeps working on top of it.

-- ---------- 1) Texts of the public pages ----------
-- One row per page part. A missing row means "use the text that ships with the app".
create table public.site_content (
  key text primary key check (key in ('home', 'policy', 'contact', 'city')),
  value jsonb not null check (jsonb_typeof(value) = 'object' and length(value::text) <= 60000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create index site_content_updated_by_idx on public.site_content (updated_by);
alter table public.site_content enable row level security;
create policy "everyone reads site content" on public.site_content for select to anon, authenticated using (true);
revoke all on public.site_content from anon, authenticated;
-- updated_by is not readable; writing goes through save_site_content() only.
grant select (key, value, updated_at) on public.site_content to anon, authenticated;

-- Saves one part; null brings the original back. Buildings and compounds store their neighborhood by name,
-- so p_renames ([{"from": "...", "to": "..."}]) moves them along when staff rename one.
create or replace function public.save_site_content(p_key text, p_value jsonb, p_renames jsonb default '[]')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if p_value is null or p_value = 'null' then
    delete from public.site_content where key = p_key;
  else
    insert into public.site_content (key, value, updated_at, updated_by)
      values (p_key, p_value, now(), (select auth.uid()))
      on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  end if;
  if p_key = 'city' and jsonb_array_length(coalesce(p_renames, '[]')) > 0 then
    if exists (select 1 from jsonb_to_recordset(p_renames) r("from" text, "to" text)
        where public.ar_norm(r."from") = '' or public.ar_norm(r."to") = '' or length(r."to") > 120) then
      raise exception 'اسم الحي مينفعش يكون فاضي';
    end if;
    -- One statement each, so swapping two names works.
    update public.buildings b set area = btrim(r."to")
      from jsonb_to_recordset(p_renames) r("from" text, "to" text)
      where b.area <> '' and public.ar_norm(b.area) = public.ar_norm(r."from");
    update public.compounds c set area = btrim(r."to")
      from jsonb_to_recordset(p_renames) r("from" text, "to" text)
      where c.area <> '' and public.ar_norm(c.area) = public.ar_norm(r."from");
  end if;
end $$;

-- ---------- 2) Hiding from the public search ----------
-- Separate from buildings.searchable, which stays the building admin's own choice.
alter table public.buildings add column staff_hidden boolean not null default false;
alter table public.compounds add column staff_hidden boolean not null default false;
-- Readable, so the building's admin can be told; not updatable directly.
grant select (staff_hidden) on public.buildings to authenticated;

create or replace function public.set_staff_hidden(p_kind text, p_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if p_kind = 'building' then
    update public.buildings set staff_hidden = p_hidden where id = p_id;
  elsif p_kind = 'compound' then
    update public.compounds set staff_hidden = p_hidden where id = p_id;
  else
    raise exception 'unknown kind';
  end if;
  if not found then raise exception 'not found'; end if;
end $$;

-- Same three public lookups as before; a hidden compound's name and area no longer show or match.
create or replace function public.search_buildings(p_q text)
returns table (name text, area text, compound_name text, link_code text)
language sql stable security definer set search_path = '' as $$
  select b.name, coalesce(nullif(b.area, ''), c.area, ''), coalesce(c.name, ''), b.link_code
  from public.buildings b left join public.compounds c on c.id = b.compound_id and not c.staff_hidden
  where b.searchable and not b.staff_hidden and length(public.ar_norm(p_q)) between 2 and 80
    and not exists (
      select 1 from unnest(string_to_array(public.ar_norm(p_q), ' ')) w
      where strpos(public.ar_norm(concat_ws(' ', b.name, b.area, c.name, c.area)), w) = 0)
  order by b.name, b.link_code limit 20
$$;
create or replace function public.buildings_in_area(p_area text)
returns table (name text, area text, compound_name text, link_code text)
language sql stable security definer set search_path = '' as $$
  select b.name, coalesce(nullif(b.area, ''), c.area, ''), coalesce(c.name, ''), b.link_code
  from public.buildings b left join public.compounds c on c.id = b.compound_id and not c.staff_hidden
  where b.searchable and not b.staff_hidden and public.ar_norm(p_area) <> ''
    and public.ar_norm(coalesce(nullif(b.area, ''), c.area, '')) = public.ar_norm(p_area)
  order by b.name, b.link_code limit 200
$$;
create or replace function public.area_counts()
returns table (area text, buildings int)
language sql stable security definer set search_path = '' as $$
  select min(x.area), count(*)::int from (
    select btrim(coalesce(nullif(b.area, ''), c.area, '')) as area
    from public.buildings b left join public.compounds c on c.id = b.compound_id and not c.staff_hidden
    where b.searchable and not b.staff_hidden
  ) x where x.area <> '' group by public.ar_norm(x.area)
$$;

-- ---------- 3) Site-wide overview: counts and names only ----------
create or replace function public.site_overview()
returns table (buildings int, compounds int, units int, users int, new_users int, new_buildings int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query select
    (select count(*)::int from public.buildings),
    (select count(*)::int from public.compounds),
    (select coalesce(sum(b.unit_count), 0)::int from public.buildings b),
    (select count(*)::int from auth.users),
    (select count(*)::int from auth.users u where u.created_at > now() - interval '30 days'),
    (select count(*)::int from public.buildings b where b.created_at > now() - interval '30 days');
end $$;

create or replace function public.site_places()
returns table (kind text, id uuid, name text, area text, compound_name text, size int, members int,
  created_at timestamptz, own_hidden boolean, staff_hidden boolean, link_code text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select 'building', b.id, b.name, coalesce(nullif(b.area, ''), c.area, ''), coalesce(c.name, ''), b.unit_count,
      (select count(*)::int from public.memberships m where m.building_id = b.id),
      b.created_at, not b.searchable, b.staff_hidden, b.link_code
    from public.buildings b left join public.compounds c on c.id = b.compound_id
    union all
    select 'compound', c.id, c.name, c.area, '', (select count(*)::int from public.buildings b where b.compound_id = c.id),
      (select count(*)::int from public.compound_admins a where a.compound_id = c.id),
      c.created_at, false, c.staff_hidden, null
    from public.compounds c
    order by 8 desc, 2;
end $$;

-- ---------- 4) Room for more pictures on the home page ----------
alter table public.city_photos drop constraint city_photos_slot_check;
alter table public.city_photos add constraint city_photos_slot_check
  check (slot in ('hero', 'photo1', 'photo2', 'photo3', 'photo4', 'photo5', 'photo6'));

revoke execute on function public.save_site_content(text, jsonb, jsonb), public.set_staff_hidden(text, uuid, boolean),
  public.site_overview(), public.site_places() from anon, public;
grant execute on function public.save_site_content(text, jsonb, jsonb), public.set_staff_hidden(text, uuid, boolean),
  public.site_overview(), public.site_places() to authenticated;
