-- Moves the "union operations" features (payment proofs, receipts, maintenance, board,
-- meetings & votes, service directory, special assessments, unit details, audit log)
-- from each browser's localStorage into the database, with row level security.

-- ---------- Financial auditor: a read-only member who can inspect everything ----------
alter table public.memberships add column if not exists is_auditor boolean not null default false;

create or replace function public.can_inspect(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships
    where user_id = (select auth.uid()) and building_id = b and (role = 'UnionAdmin' or is_auditor))
$$;

create or replace function public.my_unit(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select unit_number from public.memberships where user_id = (select auth.uid()) and building_id = b
$$;

-- At most three auditors per building.
create or replace function public.enforce_three_auditors() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_auditor and (
    select count(*) from public.memberships
    where building_id = new.building_id and is_auditor and user_id <> new.user_id
  ) >= 3 then
    raise exception 'الحد الأقصى 3 مراجعين حسابات للعمارة';
  end if;
  return new;
end $$;
create trigger memberships_three_auditors before insert or update of is_auditor on public.memberships
  for each row execute function public.enforce_three_auditors();
revoke execute on function public.enforce_three_auditors() from anon, authenticated, public;

-- Auditors also see the member list (read-only).
create policy "auditors read memberships" on public.memberships for select to authenticated
  using (public.can_inspect(building_id));

-- ---------- Per-building settings (finance config, billing start, receipt counter) ----------
create table public.building_settings (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  finance_config jsonb not null default '{}'::jsonb,
  billing_start text,
  receipt_seq integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.building_settings enable row level security;
create policy "members read settings" on public.building_settings for select to authenticated using (public.is_member_of(building_id));
create policy "admin writes settings" on public.building_settings for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

-- ---------- Unit details (owner/tenant, fees, opening arrears, private access code) ----------
create table public.unit_details (
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text not null,
  owner_fee numeric(12,2) not null default 0,
  occupancy text not null default 'owner_occupied' check (occupancy in ('owner_occupied', 'rented', 'vacant')),
  unit_type text not null default 'apartment' check (unit_type in ('apartment', 'shop', 'office')),
  residency_opening_arrears numeric(12,2) not null default 0,
  owner_opening_arrears numeric(12,2) not null default 0,
  owner_name text,
  tenant_name text,
  owner_phone text,
  tenant_phone text,
  phone text,
  access_code text not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  primary key (building_id, unit_number)
);
-- Never accept a short or missing code from the browser: generate a random one.
create or replace function public.unit_details_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.access_code is null or length(new.access_code) < 10 then
    new.access_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  end if;
  return new;
end $$;
create trigger unit_details_code before insert or update of access_code on public.unit_details
  for each row execute function public.unit_details_code();
revoke execute on function public.unit_details_code() from anon, authenticated, public;

alter table public.unit_details enable row level security;
-- Names, phones and access codes are private: admins/auditors see all units, a resident only their own.
create policy "inspect or own unit details" on public.unit_details for select to authenticated
  using (public.can_inspect(building_id) or (public.is_member_of(building_id) and unit_number = public.my_unit(building_id)));
create policy "admin writes unit details" on public.unit_details for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

-- Creates the missing unit rows (1..unit_count) so every unit has a random access code.
create or replace function public.ensure_unit_details(p_building uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin_of(p_building) then raise exception 'only admins'; end if;
  insert into public.unit_details (building_id, unit_number)
    select p_building, g::text from public.buildings b, generate_series(1, b.unit_count) g where b.id = p_building
    on conflict do nothing;
end $$;
revoke execute on function public.ensure_unit_details(uuid) from anon, public;

-- ---------- Payment method / vault / receipt number per transaction ----------
create table public.tx_meta (
  tx_id uuid primary key references public.transactions (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  payment_method text,
  vault text,
  receipt_number text,
  reference_code text,
  paid_by_name text
);
create unique index tx_meta_receipt_uq on public.tx_meta (building_id, receipt_number) where receipt_number is not null;
alter table public.tx_meta enable row level security;
create policy "members read tx meta" on public.tx_meta for select to authenticated using (public.is_member_of(building_id));
create policy "admin writes tx meta" on public.tx_meta for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

-- ---------- Resident payment proofs -> admin approval ----------
create table public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text not null,
  fund_key text not null default 'internal_residents',
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null default 'instapay',
  vault text not null default 'bank_instapay',
  reference_code text not null default '',
  month text not null,
  notes text not null default '',
  submitted_by text not null default '',
  submitted_by_id uuid default auth.uid() references public.profiles (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  receipt_number text,
  transaction_id uuid references public.transactions (id) on delete set null,
  rejection_reason text,
  proof_data_url text check (proof_data_url is null or length(proof_data_url) < 2200000),
  proof_name text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index payment_requests_building_idx on public.payment_requests (building_id, created_at desc);
alter table public.payment_requests enable row level security;
create policy "inspect or own unit payment requests" on public.payment_requests for select to authenticated
  using (public.can_inspect(building_id) or (public.is_member_of(building_id) and unit_number = public.my_unit(building_id)));
-- A resident can only submit a pending request for their own unit; admins can record for any unit.
create policy "submit payment request" on public.payment_requests for insert to authenticated
  with check (
    status = 'pending' and receipt_number is null and transaction_id is null and reviewed_at is null
    and (public.is_admin_of(building_id) or (public.is_member_of(building_id) and unit_number = public.my_unit(building_id)))
  );
create policy "admin reviews payment requests" on public.payment_requests for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin deletes payment requests" on public.payment_requests for delete to authenticated
  using (public.is_admin_of(building_id));

-- ---------- Special assessments (emergency owner charges) ----------
create table public.special_assessments (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  title text not null,
  date date not null default current_date,
  total_amount numeric(12,2) not null default 0,
  split_mode text not null default 'area',
  target_scope text not null default 'all',
  per_unit jsonb not null default '{}'::jsonb,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
alter table public.special_assessments enable row level security;
create policy "members read assessments" on public.special_assessments for select to authenticated using (public.is_member_of(building_id));
create policy "admin writes assessments" on public.special_assessments for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

-- ---------- Maintenance tickets ----------
create table public.maintenance_tickets (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_number text,
  category text not null default 'general',
  priority text not null default 'normal',
  title text not null,
  description text not null default '',
  photo_data_url text check (photo_data_url is null or length(photo_data_url) < 2200000),
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved')),
  contractor_name text,
  estimated_cost numeric(12,2),
  expense_tx_id uuid references public.transactions (id) on delete set null,
  reported_by text not null default '',
  reported_by_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index maintenance_tickets_building_idx on public.maintenance_tickets (building_id, created_at desc);
alter table public.maintenance_tickets enable row level security;
create policy "members read tickets" on public.maintenance_tickets for select to authenticated using (public.is_member_of(building_id));
create policy "members open tickets" on public.maintenance_tickets for insert to authenticated
  with check (public.is_member_of(building_id) and (status = 'new' or public.is_admin_of(building_id)) and expense_tx_id is null);
create policy "admin updates tickets" on public.maintenance_tickets for update to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));
create policy "admin deletes tickets" on public.maintenance_tickets for delete to authenticated
  using (public.is_admin_of(building_id));

-- ---------- Service & emergency directory ----------
create table public.service_contacts (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null,
  specialty text not null default '',
  phone text not null,
  notes text,
  is_emergency boolean not null default false
);
alter table public.service_contacts enable row level security;
create policy "members read contacts" on public.service_contacts for select to authenticated using (public.is_member_of(building_id));
create policy "admin writes contacts" on public.service_contacts for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

-- ---------- Board members (display list; max 3 auditors) ----------
create table public.board_members (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null,
  title text not null default 'board_member' check (title in ('president', 'treasurer', 'board_member', 'auditor')),
  unit_number text,
  phone text,
  since_date date
);
create or replace function public.enforce_three_board_auditors() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.title = 'auditor' and (
    select count(*) from public.board_members where building_id = new.building_id and title = 'auditor' and id <> new.id
  ) >= 3 then
    raise exception 'الحد الأقصى لمراجعي الحسابات هو 3 مراجعين للعمارة';
  end if;
  return new;
end $$;
create trigger board_members_three_auditors before insert or update of title on public.board_members
  for each row execute function public.enforce_three_board_auditors();
revoke execute on function public.enforce_three_board_auditors() from anon, authenticated, public;
alter table public.board_members enable row level security;
create policy "members read board" on public.board_members for select to authenticated using (public.is_member_of(building_id));
create policy "admin writes board" on public.board_members for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

-- ---------- Meeting minutes & one vote per unit ----------
create table public.meeting_decisions (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  title text not null,
  meeting_date date not null default current_date,
  attendees_summary text not null default '',
  decisions_text text not null default '',
  poll_question text,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
alter table public.meeting_decisions enable row level security;
create policy "members read decisions" on public.meeting_decisions for select to authenticated using (public.is_member_of(building_id));
create policy "admin writes decisions" on public.meeting_decisions for all to authenticated
  using (public.is_admin_of(building_id)) with check (public.is_admin_of(building_id));

create table public.decision_votes (
  decision_id uuid not null references public.meeting_decisions (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  voter_key text not null,
  choice text not null check (choice in ('yes', 'no', 'abstain')),
  user_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (decision_id, voter_key)
);
alter table public.decision_votes enable row level security;
create policy "members read votes" on public.decision_votes for select to authenticated using (public.is_member_of(building_id));
-- The voter key is the member's own unit ("وحدة N"), or their user id when they have no unit.
create policy "members cast own vote" on public.decision_votes for insert to authenticated
  with check (
    public.is_member_of(building_id)
    and voter_key in ('وحدة ' || coalesce(public.my_unit(building_id), '~'), (select auth.uid())::text)
    and exists (select 1 from public.meeting_decisions d where d.id = decision_id and d.building_id = decision_votes.building_id)
  );
create policy "members change own vote" on public.decision_votes for update to authenticated
  using (public.is_member_of(building_id) and voter_key in ('وحدة ' || coalesce(public.my_unit(building_id), '~'), (select auth.uid())::text))
  with check (public.is_member_of(building_id) and voter_key in ('وحدة ' || coalesce(public.my_unit(building_id), '~'), (select auth.uid())::text));

-- ---------- Comments on announcements ----------
create table public.announcement_comments (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  announcement_id text not null,
  author_name text not null default '',
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  unit_number text,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.announcement_comments enable row level security;
create policy "members read comments" on public.announcement_comments for select to authenticated using (public.is_member_of(building_id));
create policy "members write own comments" on public.announcement_comments for insert to authenticated
  with check (public.is_member_of(building_id) and author_id = (select auth.uid()));
create policy "author or admin deletes comment" on public.announcement_comments for delete to authenticated
  using (author_id = (select auth.uid()) or public.is_admin_of(building_id));

-- ---------- Append-only audit log ----------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  actor_id uuid default auth.uid() references public.profiles (id) on delete set null,
  actor_name text not null default '',
  actor_role text not null default '',
  action text not null,
  target text not null default '',
  details text not null default '',
  created_at timestamptz not null default now()
);
create index audit_logs_building_idx on public.audit_logs (building_id, created_at desc);
alter table public.audit_logs enable row level security;
create policy "inspectors read audit log" on public.audit_logs for select to authenticated using (public.can_inspect(building_id));
-- Anyone in the building may append their own entries; nobody can edit or delete them.
create policy "members append audit log" on public.audit_logs for insert to authenticated
  with check (public.is_member_of(building_id) and actor_id = (select auth.uid()));
-- The server clock decides when an entry was written.
create or replace function public.audit_logs_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.created_at := now();
  return new;
end $$;
create trigger audit_logs_stamp before insert on public.audit_logs for each row execute function public.audit_logs_stamp();
revoke execute on function public.audit_logs_stamp() from anon, authenticated, public;

-- ---------- Public unit statement (no login; unlocked by the unit's private access code) ----------
create or replace function public.unit_statement(p_building uuid, p_unit text, p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
                 'date', a.date, 'totalAmount', a.total_amount, 'splitMode', a.split_mode, 'targetScope', a.target_scope,
                 'perUnit', a.per_unit, 'createdBy', '', 'createdAt', a.created_at)), '[]'::jsonb)
               from public.special_assessments a where a.building_id = p_building)
  );
end $$;
grant execute on function public.unit_statement(uuid, text, text) to anon, authenticated;
