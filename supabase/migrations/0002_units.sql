-- Monthly fee differs per unit by area.
create table public.units (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text not null,
  area_m2 numeric(8, 2) not null default 0 check (area_m2 >= 0),
  monthly_fee numeric(12, 2) not null default 0 check (monthly_fee >= 0),
  unique (building_id, unit_number)
);
alter table public.units enable row level security;
create policy "members read units" on public.units for select to authenticated
  using (building_id = public.my_building());
create policy "admin writes units" on public.units for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
