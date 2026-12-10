-- One-time invite codes per resident; residents can only join through an invite created by an admin.
create or replace function public.new_invite_code() returns text
language sql volatile set search_path = '' as $$
  select upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 8))
$$;

create table public.invites (
  code text primary key default public.new_invite_code(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null default '',
  unit_number text,
  occupant_type public.occupant_type,
  role public.user_role not null default 'Resident',
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz
);
create index invites_building_idx on public.invites (building_id);
alter table public.invites enable row level security;
create policy "admins read invites" on public.invites for select to authenticated using (public.is_admin_of(building_id));
create policy "admins create invites" on public.invites for insert to authenticated
  with check (public.is_admin_of(building_id) and used_at is null and used_by is null);
create policy "admins delete unused invites" on public.invites for delete to authenticated
  using (public.is_admin_of(building_id) and used_at is null);

-- Public lookup so the sign-up page can show which building/unit the code is for (unused codes only).
create or replace function public.invite_info(p_code text)
returns table (building_name text, name text, unit_number text, occupant_type public.occupant_type, role public.user_role)
language sql stable security definer set search_path = '' as $$
  select b.name, i.name, i.unit_number, i.occupant_type, i.role
  from public.invites i join public.buildings b on b.id = i.building_id
  where i.code = upper(trim(p_code)) and i.used_at is null
$$;
revoke execute on function public.invite_info(text) from public;
grant execute on function public.invite_info(text) to anon, authenticated;

create or replace function public.redeem_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.invites; uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into inv from public.invites where code = upper(trim(p_code)) and used_at is null for update;
  if inv.code is null then raise exception 'الكود غير صحيح أو اتستخدم قبل كده'; end if;
  insert into public.memberships (user_id, building_id, role, unit_number, occupant_type)
    values (uid, inv.building_id, inv.role, nullif(trim(coalesce(inv.unit_number, '')), ''), inv.occupant_type)
    on conflict (user_id, building_id) do update
      set role = excluded.role, unit_number = excluded.unit_number, occupant_type = excluded.occupant_type;
  update public.invites set used_by = uid, used_at = now() where code = inv.code;
  update public.profiles set name = inv.name where id = uid and name = '' and inv.name <> '';
  return inv.building_id;
end $$;
revoke execute on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

-- The shared building code is retired: joining is by personal invite only.
revoke execute on function public.join_building(text, text, public.occupant_type) from public, anon, authenticated;
