-- The union's fund, the yearly budget and expense management.
-- Everything here is additive: no existing amount, balance or record is changed. Balances are never
-- stored; the app always works them out from the opening balances, the transactions and the transfers.

-- ---------- 1) What an expense was for, and who it was bought from ----------
alter table public.tx_meta
  add column item text check (item is null or length(item) <= 40),
  add column supplier text check (supplier is null or length(supplier) <= 120);

-- Who added a row is decided by the server, not by the browser.
create or replace function public.stamp_creator() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := (select auth.uid());
  new.created_by_name := coalesce((select name from public.profiles where id = (select auth.uid())), '');
  new.created_at := now();
  return new;
end $$;
revoke execute on function public.stamp_creator() from anon, authenticated, public;

-- ---------- 2) Money moved between the union's own places (cash, bank, reserve) ----------
create table public.vault_transfers (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  from_vault text not null check (from_vault in ('cash_drawer', 'bank_instapay', 'emergency_reserve')),
  to_vault text not null check (to_vault in ('cash_drawer', 'bank_instapay', 'emergency_reserve')),
  amount numeric(12, 2) not null check (amount > 0),
  date date not null,
  note text not null default '' check (length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  check (from_vault <> to_vault)
);
create index vault_transfers_building_idx on public.vault_transfers (building_id, date desc);
create index vault_transfers_created_by_idx on public.vault_transfers (created_by);
create trigger vault_transfers_stamp before insert on public.vault_transfers for each row execute function public.stamp_creator();

-- ---------- 3) Counting the real money and comparing it with the records (append-only) ----------
create table public.cash_counts (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  vault text not null check (vault in ('cash_drawer', 'bank_instapay', 'emergency_reserve')),
  recorded numeric(12, 2) not null,
  actual numeric(12, 2) not null check (actual >= 0),
  note text not null default '' check (length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now()
);
create index cash_counts_building_idx on public.cash_counts (building_id, created_at desc);
create index cash_counts_created_by_idx on public.cash_counts (created_by);
create trigger cash_counts_stamp before insert on public.cash_counts for each row execute function public.stamp_creator();

-- ---------- 4) Yearly budget: planned amount per item ----------
create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  year int not null check (year between 2000 and 2100),
  lines jsonb not null default '{}'::jsonb check (jsonb_typeof(lines) = 'object'),
  other_income numeric(12, 2) not null default 0 check (other_income >= 0),
  approved_on date,
  unique (building_id, year)
);

-- ---------- 5) Expenses that repeat (guard, cleaning, elevator contract) ----------
create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  item text not null check (length(item) <= 40),
  category_key public.category_key not null,
  amount numeric(12, 2) not null check (amount > 0),
  every_months int not null default 1 check (every_months in (1, 2, 3, 6, 12)),
  start_month text not null check (start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  supplier text not null default '' check (length(supplier) <= 120),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index recurring_expenses_building_idx on public.recurring_expenses (building_id);

-- An expense made from a repeating one remembers which month it is for, so no month is recorded twice.
alter table public.tx_meta
  add column recurring_id uuid references public.recurring_expenses (id) on delete set null,
  add column recurring_month text;
create unique index tx_meta_recurring_uq on public.tx_meta (recurring_id, recurring_month) where recurring_id is not null;

create or replace function public.record_recurring(
  p_id uuid, p_month text, p_amount numeric, p_date date, p_paid boolean, p_method text, p_vault text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.recurring_expenses; t uuid;
begin
  -- Locked, so two admins pressing at the same moment can't both record the month.
  select * into r from public.recurring_expenses where id = p_id for update;
  if r.id is null or not public.is_admin_of(r.building_id) then raise exception 'not allowed'; end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'unknown month'; end if;
  if p_vault is null or p_vault not in ('cash_drawer', 'bank_instapay', 'emergency_reserve') then raise exception 'unknown vault'; end if;
  if exists (select 1 from public.tx_meta where recurring_id = p_id and recurring_month = p_month) then
    raise exception 'المصروف ده متسجل قبل كده عن نفس الشهر';
  end if;
  insert into public.transactions (building_id, category_id, type, date, description, amount, status, created_by)
    values (r.building_id, (select id from public.expense_categories where key = r.category_key), 'expense', p_date,
      btrim(r.name) || ' عن ' || p_month, round(p_amount, 2),
      case when p_paid then 'Paid' else 'Unpaid' end::public.tx_status, (select auth.uid()))
    returning id into t;
  insert into public.tx_meta (tx_id, building_id, payment_method, vault, item, supplier, recurring_id, recurring_month)
    values (t, r.building_id, p_method, p_vault, r.item, nullif(r.supplier, ''), r.id, p_month);
  return t;
end $$;

-- ---------- 6) A second admin signs off an expense ----------
create table public.expense_approvals (
  tx_id uuid primary key references public.transactions (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_name text not null default '',
  approved_at timestamptz not null default now()
);
create index expense_approvals_building_idx on public.expense_approvals (building_id);
create index expense_approvals_by_idx on public.expense_approvals (approved_by);

create or replace function public.approve_expense(p_tx uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.transactions;
begin
  select * into t from public.transactions where id = p_tx for update;
  if t.id is null or t.type <> 'expense' or not public.is_admin_of(t.building_id) then raise exception 'not allowed'; end if;
  if t.created_by is not distinct from (select auth.uid()) then
    raise exception 'اللي سجّل المصروف مينفعش يعتمده. لازم المدير التاني';
  end if;
  insert into public.expense_approvals (tx_id, building_id, approved_by, approved_name)
    values (t.id, t.building_id, (select auth.uid()), coalesce((select name from public.profiles where id = (select auth.uid())), ''))
    on conflict (tx_id) do nothing;
end $$;

-- "Recorded by" decides who may sign off, so the browser can neither choose it nor change it later.
-- Server functions run as another role and keep setting it themselves.
create or replace function public.keep_recorder() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then new.created_by := (select auth.uid()); else new.created_by := old.created_by; end if;
  end if;
  return new;
end $$;
create trigger transactions_keep_recorder before insert or update on public.transactions
  for each row execute function public.keep_recorder();
revoke execute on function public.keep_recorder() from anon, authenticated, public;

-- A sign-off covers what was seen: changing the expense afterwards removes it.
create or replace function public.drop_stale_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'tx_meta' then
    delete from public.expense_approvals where tx_id = new.tx_id;
  else
    delete from public.expense_approvals where tx_id = new.id;
  end if;
  return null;
end $$;
create trigger transactions_drop_approval after update on public.transactions
  for each row when (
    (old.amount, old.type, old.date, old.description, old.category_id)
    is distinct from (new.amount, new.type, new.date, new.description, new.category_id))
  execute function public.drop_stale_approval();
-- What it was for and who was paid live in tx_meta. Where it was paid from may change: that happens on payment.
create trigger tx_meta_drop_approval after update on public.tx_meta
  for each row when (
    (coalesce(old.item, ''), coalesce(old.supplier, '')) is distinct from (coalesce(new.item, ''), coalesce(new.supplier, '')))
  execute function public.drop_stale_approval();
create trigger tx_meta_new_drop_approval after insert on public.tx_meta
  for each row when (coalesce(new.item, '') <> '' or coalesce(new.supplier, '') <> '')
  execute function public.drop_stale_approval();
revoke execute on function public.drop_stale_approval() from anon, authenticated, public;

-- Residents can't read the fees of other units, but they see whether the fees cover the budget:
-- they get one total for the whole building.
create or replace function public.monthly_fees_total(p_building uuid) returns numeric
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member_of(p_building) or public.role_in(p_building) = 'Contractor' then raise exception 'not allowed'; end if;
  return (
    select coalesce(sum(coalesce(u.monthly_fee, 0) + coalesce(d.owner_fee, 0)), 0)
    from public.buildings b
    cross join generate_series(1, b.unit_count) g
    left join public.units u on u.building_id = b.id and u.unit_number = g::text
    left join public.unit_details d on d.building_id = b.id and d.unit_number = g::text
    where b.id = p_building);
end $$;
revoke execute on function public.monthly_fees_total(uuid) from anon, public;
grant execute on function public.monthly_fees_total(uuid) to authenticated;

-- ---------- 7) Who sees and does what ----------
alter table public.vault_transfers enable row level security;
alter table public.cash_counts enable row level security;
alter table public.budgets enable row level security;
alter table public.recurring_expenses enable row level security;
alter table public.expense_approvals enable row level security;

revoke all on public.vault_transfers, public.cash_counts, public.budgets, public.recurring_expenses, public.expense_approvals
  from anon, authenticated;
grant select, insert, delete on public.vault_transfers to authenticated;
grant select, insert on public.cash_counts to authenticated;
grant select, insert, update, delete on public.budgets, public.recurring_expenses to authenticated;
grant select on public.expense_approvals to authenticated;

-- Residents see where the money is and the budget; contractors see neither.
create policy "members read transfers" on public.vault_transfers for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor');
create policy "admin adds transfers" on public.vault_transfers for insert to authenticated with check (public.is_admin_of(building_id));
create policy "admin removes transfers" on public.vault_transfers for delete to authenticated using (public.is_admin_of(building_id));

create policy "members read budgets" on public.budgets for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor');
create policy "admin adds budgets" on public.budgets for insert to authenticated with check (public.is_admin_of(building_id));
create policy "admin edits budgets" on public.budgets for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin removes budgets" on public.budgets for delete to authenticated using (public.is_admin_of(building_id));

-- Counts and repeating expenses are the board's working papers: admins and auditors only.
create policy "inspectors read counts" on public.cash_counts for select to authenticated using (public.can_inspect(building_id));
create policy "admin adds counts" on public.cash_counts for insert to authenticated with check (public.is_admin_of(building_id));

create policy "inspectors read recurring" on public.recurring_expenses for select to authenticated using (public.can_inspect(building_id));
create policy "admin adds recurring" on public.recurring_expenses for insert to authenticated with check (public.is_admin_of(building_id));
create policy "admin edits recurring" on public.recurring_expenses for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin removes recurring" on public.recurring_expenses for delete to authenticated using (public.is_admin_of(building_id));

create policy "members read approvals" on public.expense_approvals for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor');

revoke execute on function public.record_recurring(uuid, text, numeric, date, boolean, text, text) from anon, public;
revoke execute on function public.approve_expense(uuid) from anon, public;
grant execute on function public.record_recurring(uuid, text, numeric, date, boolean, text, text) to authenticated;
grant execute on function public.approve_expense(uuid) to authenticated;
