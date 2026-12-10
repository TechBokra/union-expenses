-- Consolidated competitor-inspired schema extensions (optional reference for Supabase deployments)
-- Covers: unit types/opening balances, payment methods & receipts, payment proof requests,
-- maintenance tickets, service directory, board & auditors (max 3), meeting decisions/votes, and audit log.

alter table public.units
  add column if not exists unit_type text not null default 'apartment',
  add column if not exists occupancy text not null default 'owner_occupied',
  add column if not exists owner_fee numeric(12,2) not null default 0,
  add column if not exists residency_opening_arrears numeric(12,2) not null default 0,
  add column if not exists owner_opening_arrears numeric(12,2) not null default 0;

create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  unit_number text not null,
  fund_key public.category_key not null default 'internal_residents',
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null default 'instapay',
  vault text not null default 'bank_instapay',
  reference_code text not null default '',
  month text not null,
  notes text not null default '',
  submitted_by text not null default '',
  status text not null default 'pending',
  receipt_number text,
  transaction_id uuid references public.transactions(id) on delete set null,
  rejection_reason text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.maintenance_tickets (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  unit_number text,
  category text not null default 'general',
  priority text not null default 'normal',
  title text not null,
  description text not null default '',
  status text not null default 'new',
  contractor_name text,
  estimated_cost numeric(12,2),
  expense_tx_id uuid references public.transactions(id) on delete set null,
  reported_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.service_contacts (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  name text not null,
  specialty text not null default '',
  phone text not null,
  notes text not null default '',
  is_emergency boolean not null default false
);

create table if not exists public.board_members (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  name text not null,
  title text not null default 'board_member',
  unit_number text,
  phone text,
  since_date date default current_date
);

create table if not exists public.meeting_decisions (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  title text not null,
  meeting_date date not null default current_date,
  attendees_summary text not null default '',
  decisions_text text not null default '',
  poll_question text,
  votes jsonb not null default '{}'::jsonb,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  actor_name text not null,
  actor_role text not null,
  action text not null,
  target text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);

alter table public.payment_requests enable row level security;
alter table public.maintenance_tickets enable row level security;
alter table public.service_contacts enable row level security;
alter table public.board_members enable row level security;
alter table public.meeting_decisions enable row level security;
alter table public.audit_logs enable row level security;
