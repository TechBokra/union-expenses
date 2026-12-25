-- Required jobs (urgent, medium, not urgent) and accounts for service providers: a maintenance company, a cleaner or a guard.
-- A resident's ticket and a job are the same record: an admin accepts the ticket and it becomes a job.
-- A provider is an entry of the building's directory (service_contacts) that may be linked to an account with the role Contractor.
-- They see their own jobs and money in that building, through provider_home() only, and never write a payment.

-- ---------- 1) Providers ----------
alter table public.service_contacts
  add column kind text not null default 'other' check (kind in ('maintenance', 'cleaning', 'security', 'other')),
  add column user_id uuid references public.profiles (id) on delete set null,
  add column ended_on date,
  add constraint service_contacts_building_id_id_key unique (building_id, id);
create unique index service_contacts_user_uq on public.service_contacts (building_id, user_id) where user_id is not null;
create index service_contacts_user_idx on public.service_contacts (user_id);

update public.service_contacts set kind = case
  when specialty || ' ' || name ~ 'نظاف|نضاف' then 'cleaning'
  when specialty || ' ' || name ~ 'أمن|امن|حراس|حارس|بواب|غفير' then 'security'
  when specialty || ' ' || name ~ 'صيان|سباك|كهرب|مصعد|مصاعد|سانسير|موتور|مواتير|نجار|دهان|مقاول' then 'maintenance'
  else 'other' end;

-- Contractors who already have an account: linked to the directory entry with their name, or to a new one.
update public.service_contacts c set user_id = x.user_id from (
  select distinct on (m.building_id, m.user_id) m.building_id, m.user_id, s.id
  from public.memberships m join public.profiles p on p.id = m.user_id
  join public.service_contacts s on s.building_id = m.building_id and btrim(s.name) = btrim(p.name)
  where m.role = 'Contractor' and btrim(p.name) <> '' order by m.building_id, m.user_id, s.id) x
  where c.id = x.id and not exists (select 1 from public.service_contacts o where o.id = x.id and o.user_id is not null);
insert into public.service_contacts (building_id, name, phone, kind, user_id)
  select m.building_id, coalesce(nullif(btrim(p.name), ''), 'مقدم خدمة'), '', 'other', m.user_id
  from public.memberships m join public.profiles p on p.id = m.user_id
  where m.role = 'Contractor' and not exists (select 1 from public.service_contacts c where c.building_id = m.building_id and c.user_id = m.user_id);

-- The caller works with the building now, as this provider.
create or replace function public.is_my_provider(p_provider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.service_contacts c
    join public.memberships m on m.user_id = c.user_id and m.building_id = c.building_id and m.role = 'Contractor'
    where c.id = p_provider and c.user_id = (select auth.uid()) and c.ended_on is null)
$$;
revoke all on function public.is_my_provider(uuid) from public, anon;
grant execute on function public.is_my_provider(uuid) to authenticated;

-- Only a code links an account, so an admin can't put someone else's account on a provider.
create or replace function public.stamp_provider() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.user_id := null; else new.user_id := old.user_id; new.building_id := old.building_id; end if;
  return new;
end $$;
create trigger service_contacts_stamp before insert or update on public.service_contacts
  for each row when (current_user = 'authenticated') execute function public.stamp_provider();

-- A provider has no unit and is not an auditor: either would open the residents' records to them.
create or replace function public.clean_contractor() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.is_auditor := false;
  new.unit_number := null;
  new.occupant_type := null;
  return new;
end $$;
create trigger memberships_clean_contractor before insert or update on public.memberships
  for each row when (new.role = 'Contractor') execute function public.clean_contractor();

create or replace function public.refuse_contractor_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.memberships m where m.user_id = new.user_id and m.building_id = new.building_id and m.role = 'Contractor') then
    raise exception 'ده حساب مقدم خدمة، مينفعش يتربط بوحدة';
  end if;
  return new;
end $$;
create trigger membership_units_no_contractor before insert or update on public.membership_units
  for each row execute function public.refuse_contractor_unit();

-- Keeps the directory in step with who is a member: joining starts the work again, leaving ends it, and nothing is deleted.
create or replace function public.sync_provider() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'DELETE' and new.role = 'Contractor' then
    delete from public.membership_units where user_id = new.user_id and building_id = new.building_id;
    update public.service_contacts set ended_on = null where building_id = new.building_id and user_id = new.user_id and ended_on is not null;
    if not exists (select 1 from public.service_contacts where building_id = new.building_id and user_id = new.user_id) then
      insert into public.service_contacts (building_id, name, phone, user_id)
        values (new.building_id, coalesce((select nullif(btrim(p.name), '') from public.profiles p where p.id = new.user_id), 'مقدم خدمة'), '', new.user_id);
    end if;
  elsif tg_op <> 'INSERT' and old.role = 'Contractor' then
    update public.service_contacts set ended_on = current_date where building_id = old.building_id and user_id = old.user_id and ended_on is null;
  end if;
  return null;
end $$;
create trigger memberships_sync_provider after insert or update of role or delete on public.memberships
  for each row execute function public.sync_provider();
update public.memberships set is_auditor = false where role = 'Contractor';

-- ---------- 2) Jobs ----------
-- priority is what the resident chose, then what the admin decided: urgent, normal (medium) or low (not urgent).
update public.maintenance_tickets set priority = 'normal' where priority not in ('urgent', 'normal', 'low');
alter table public.maintenance_tickets drop constraint maintenance_tickets_status_check;
alter table public.maintenance_tickets
  add constraint maintenance_tickets_status_check check (status in ('new', 'in_progress', 'review', 'resolved')),
  add constraint maintenance_tickets_priority_check check (priority in ('urgent', 'normal', 'low')),
  add column is_job boolean not null default false,
  add column due_date date,
  -- What allows the work (regulations, article 168): the approved budget, an assembly decision, or an emergency that is shown to the next assembly.
  add column approval text check (approval in ('budget', 'decision', 'urgent')),
  add column approval_note text check (length(approval_note) <= 500),
  add column vote_id uuid references public.vote_items (id) on delete set null,
  add column provider_id uuid,
  add constraint maintenance_tickets_provider_fk foreign key (building_id, provider_id)
    references public.service_contacts (building_id, id) on delete set null (provider_id);
create index maintenance_tickets_provider_idx on public.maintenance_tickets (building_id, provider_id);
create index maintenance_tickets_vote_idx on public.maintenance_tickets (vote_id);
update public.maintenance_tickets set is_job = true where status <> 'new' or contractor_name is not null;
update public.maintenance_tickets k set provider_id = c.id from public.service_contacts c
  where c.building_id = k.building_id and c.user_id is not null and btrim(k.contractor_name) = btrim(c.name);

create or replace function public.stamp_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.service_contacts;
begin
  if tg_op = 'INSERT' then
    new.reported_by_id := (select auth.uid());
    new.reported_by := public.actor_name(new.building_id);
    if not public.is_admin_of(new.building_id) then
      new.created_at := now();
      new.updated_at := now();
      new.contractor_name := null;
      new.estimated_cost := null;
      new.is_job := false;
      new.due_date := null;
      new.approval := null;
      new.approval_note := null;
      new.vote_id := null;
      new.provider_id := null;
      if nullif(new.unit_number, '') is not null and not public.has_unit(new.building_id, new.unit_number) then
        raise exception 'مينفعش تبعت بلاغ باسم وحدة مش بتاعتك';
      end if;
    end if;
  else
    new.building_id := old.building_id;
    new.reported_by_id := old.reported_by_id;
    new.reported_by := old.reported_by;
    new.created_at := old.created_at;
  end if;
  if new.photo_path is not null and new.photo_path <> new.building_id || '/_tickets/' || new.id then
    raise exception 'مسار الصورة مش صحيح';
  end if;

  if new.provider_id is not null and (tg_op = 'INSERT' or new.provider_id is distinct from old.provider_id) then
    select * into p from public.service_contacts where id = new.provider_id and building_id = new.building_id;
    if p.id is null or p.ended_on is not null then raise exception 'اختار مقدم خدمة شغال مع العمارة'; end if;
    new.contractor_name := p.name;
  end if;
  if new.vote_id is not null then
    if not exists (select 1 from public.vote_items v where v.id = new.vote_id and v.building_id = new.building_id) then
      raise exception 'التصويت ده مش بتاع العمارة';
    end if;
    -- The words stay on the job if the vote is ever deleted.
    if new.approval = 'decision' and btrim(coalesce(new.approval_note, '')) = '' then
      new.approval_note := (select left(v.title, 400) from public.vote_items v where v.id = new.vote_id);
    end if;
  end if;

  -- Work starts, or is given to someone, only once it is known what allows it.
  if new.status <> 'resolved' and (new.status <> 'new' or new.provider_id is not null or new.approval is not null)
    and (tg_op = 'INSERT' or (new.status, new.provider_id, new.priority, new.approval, new.approval_note, new.vote_id)
      is distinct from (old.status, old.provider_id, old.priority, old.approval, old.approval_note, old.vote_id)) then
    new.is_job := true;
    if new.approval is null and new.priority = 'urgent' then new.approval := 'urgent'; end if;
    if new.approval is null then
      raise exception 'اختار الأول الشغل ده متوافق عليه إزاي: ضمن الميزانية المعتمدة، ولا بقرار من الجمعية العمومية';
    elsif new.approval = 'urgent' and new.priority <> 'urgent' then
      raise exception 'الشغل اللي مش عاجل محتاج ميزانية معتمدة أو قرار من الجمعية العمومية';
    elsif new.approval = 'budget' and (tg_op = 'INSERT' or old.approval is distinct from 'budget') and not exists (
      select 1 from public.budgets b where b.building_id = new.building_id and b.approved_on is not null
        and b.year = extract(year from now() at time zone 'Africa/Cairo')::int) then
      raise exception 'مفيش ميزانية للسنة دي معتمدة من الجمعية العمومية. سجّل اعتمادها من صفحة الصندوق، أو اختار قرار جمعية';
    elsif new.approval = 'decision' and new.vote_id is null and btrim(coalesce(new.approval_note, '')) = '' then
      raise exception 'اختار التصويت، أو اكتب تاريخ قرار الجمعية ورقم المحضر';
    elsif new.approval = 'decision' and new.vote_id is not null and not (
      public.vote_passed(new.vote_id) is true and exists (select 1 from public.vote_items v where v.id = new.vote_id and v.kind = 'decision')) then
      raise exception 'القرار ده لسه ما اتوافقش عليه في الجمعية العمومية';
    end if;
  end if;
  return new;
end $$;

-- ---------- 3) What happened on a job: notes, pictures and the price asked for ----------
-- Between the admins and the provider. The provider is kept on each line, so the next one doesn't read the last one's notes and prices.
create table public.job_updates (
  id uuid primary key,
  building_id uuid not null references public.buildings (id) on delete cascade,
  ticket_id uuid not null references public.maintenance_tickets (id) on delete cascade,
  provider_id uuid,
  author_id uuid references public.profiles (id) on delete set null,
  author_name text not null default '',
  by_admin boolean not null default false,
  status text check (status in ('in_progress', 'review', 'resolved')),
  note text not null default '' check (length(note) <= 2000),
  amount numeric(12, 2) check (amount > 0 and amount < 1e9),
  photo_path text,
  created_at timestamptz not null default now(),
  foreign key (building_id, provider_id) references public.service_contacts (building_id, id) on delete set null (provider_id)
);
create index job_updates_ticket_idx on public.job_updates (ticket_id, created_at);
create index job_updates_provider_idx on public.job_updates (building_id, provider_id);
create index job_updates_author_idx on public.job_updates (author_id, created_at);
create index job_updates_photo_idx on public.job_updates (photo_path) where photo_path is not null;
alter table public.job_updates enable row level security;
revoke all on public.job_updates from anon, authenticated;
grant select on public.job_updates to authenticated;
create policy "inspectors and the provider read job updates" on public.job_updates for select to authenticated
  using (public.can_inspect(building_id) or public.is_my_provider(provider_id));
create trigger job_updates_limit after insert on public.job_updates referencing new table as added
  for each statement execute function public.limit_per_building('20000');
create trigger job_updates_hourly after insert on public.job_updates for each statement execute function public.limit_per_hour('60', 'author_id');

-- The account is deleted: the name goes with it.
create or replace function public.forget_author() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.author_name := 'حساب محذوف';
  return new;
end $$;
create trigger job_updates_forget before update of author_id on public.job_updates
  for each row when (new.author_id is null and old.author_id is not null) execute function public.forget_author();

-- The provider can start a job and say it is finished; only an admin closes it. p_photo: the picture is already uploaded.
create or replace function public.job_update(p_id uuid, p_ticket uuid, p_note text default '', p_amount numeric default null,
  p_status text default null, p_photo boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare k public.maintenance_tickets; admin boolean; path text;
begin
  select * into k from public.maintenance_tickets where id = p_ticket for update;
  admin := k.id is not null and public.is_admin_of(k.building_id);
  if k.id is null or not (admin or public.is_my_provider(k.provider_id)) then raise exception 'not allowed'; end if;
  if k.status = 'resolved' then raise exception 'الشغل ده اتقفل خلاص'; end if;
  if p_status = k.status then p_status := null; end if;
  if p_status is not null and not (case when admin then k.status = 'review' and p_status in ('in_progress', 'resolved')
                                        else p_status in ('in_progress', 'review') end) then
    raise exception 'not allowed';
  end if;
  if admin then p_amount := null; end if;
  if p_status is null and btrim(coalesce(p_note, '')) = '' and p_amount is null and not coalesce(p_photo, false) then
    raise exception 'اكتب ملاحظة أو أضف صورة';
  end if;
  if p_photo then
    path := k.building_id || '/_jobs/' || k.id || '/' || p_id;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'attachments' and o.name = path and o.owner_id = (select auth.uid())::text) then
      raise exception 'الصورة ما اترفعتش. حاول تاني';
    end if;
  end if;
  insert into public.job_updates (id, building_id, ticket_id, provider_id, author_id, author_name, by_admin, status, note, amount, photo_path)
    values (p_id, k.building_id, k.id, k.provider_id, (select auth.uid()), public.actor_name(k.building_id), admin, p_status,
      btrim(coalesce(p_note, '')), round(p_amount, 2), path);
  update public.maintenance_tickets set status = coalesce(p_status, status), updated_at = now() where id = k.id;
end $$;

-- ---------- 4) Files of a job: {building}/_jobs/{ticket}/{update} ----------
create or replace function public.job_file_ok(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_write then exists (
      select 1 from public.maintenance_tickets k where k.id::text = split_part(p_name, '/', 3) and k.building_id::text = split_part(p_name, '/', 1)
        and k.status <> 'resolved' and (public.is_admin_of(k.building_id) or public.is_my_provider(k.provider_id)))
      and p_name ~ '^[0-9a-f-]{36}/_jobs/[0-9a-f-]{36}/[0-9a-f-]{36}$'
    else exists (select 1 from public.job_updates u where u.photo_path = p_name
        and (public.can_inspect(u.building_id) or public.is_my_provider(u.provider_id)))
      or exists (select 1 from public.maintenance_tickets k where split_part(p_name, '/', 2) = '_tickets' and k.id::text = split_part(p_name, '/', 3)
        and k.photo_path = p_name and public.is_my_provider(k.provider_id)) end
$$;
create policy "admins and the provider add job pictures" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[2] = '_jobs' and public.job_file_ok(name, true));
create policy "admins and the provider see job pictures" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[2] in ('_jobs', '_tickets') and public.job_file_ok(name, false));

-- ---------- 5) Money of a provider ----------
-- contractor_id is no longer used; it stays until no open page of the older version sends it.
alter table public.transactions
  add column provider_id uuid,
  add constraint transactions_provider_fk foreign key (building_id, provider_id)
    references public.service_contacts (building_id, id) on delete set null (provider_id);
create index transactions_provider_idx on public.transactions (building_id, provider_id) where provider_id is not null;
alter table public.recurring_expenses
  add column provider_id uuid,
  add constraint recurring_expenses_provider_fk foreign key (building_id, provider_id)
    references public.service_contacts (building_id, id) on delete set null (provider_id);
create index recurring_expenses_provider_idx on public.recurring_expenses (building_id, provider_id);

update public.transactions t set provider_id = c.id from public.service_contacts c
  where t.type = 'expense' and t.contractor_id is not null and c.building_id = t.building_id and c.user_id = t.contractor_id;
alter table public.transactions add constraint transactions_provider_expense check (provider_id is null or type = 'expense');

create trigger transactions_provider_drop_approval after update on public.transactions
  for each row when (old.provider_id is distinct from new.provider_id and new.provider_id is not null) execute function public.drop_stale_approval();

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
  insert into public.transactions (building_id, category_id, type, date, description, amount, status, created_by, provider_id)
    values (r.building_id, (select id from public.expense_categories where key = r.category_key), 'expense', p_date,
      btrim(r.name) || ' عن ' || p_month, round(p_amount, 2),
      case when p_paid then 'Paid' else 'Unpaid' end::public.tx_status, (select auth.uid()), r.provider_id)
    returning id into t;
  insert into public.tx_meta (tx_id, building_id, payment_method, vault, item, supplier, recurring_id, recurring_month)
    values (t, r.building_id, p_method, p_vault, r.item, nullif(r.supplier, ''), r.id, p_month);
  return t;
end $$;

-- ---------- 6) Who reads what ----------
-- The provider's own rows come from provider_home(), without who reported the fault or what the building expected to pay.
drop policy "members read tickets" on public.maintenance_tickets;
create policy "members read tickets" on public.maintenance_tickets for select to authenticated
  using (public.is_member_of(building_id) and (public.role_in(building_id) <> 'Contractor' or reported_by_id = (select auth.uid())));

drop policy "members read transactions" on public.transactions;
create policy "members read transactions" on public.transactions for select to authenticated
  using (public.is_member_of(building_id) and (public.role_in(building_id) <> 'Contractor' or public.is_my_provider(provider_id)));

drop policy "members read contacts" on public.service_contacts;
create policy "members read contacts" on public.service_contacts for select to authenticated
  using (public.is_member_of(building_id) and public.role_in(building_id) <> 'Contractor' and (ended_on is null or public.can_inspect(building_id)));

create or replace function public.building_tx_meta(p_building uuid) returns setof public.tx_meta
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); my_role public.user_role; inspector boolean; mine text[];
begin
  if public.is_blocked() then return; end if;
  select m.role, m.role = 'UnionAdmin' or m.is_auditor into my_role, inspector
    from public.memberships m where m.user_id = me and m.building_id = p_building;
  -- A provider's money comes from provider_home().
  if my_role is null or my_role = 'Contractor' then return; end if;
  select coalesce(array_agg(u.unit_number), '{}') into mine from public.membership_units u where u.user_id = me and u.building_id = p_building;
  return query
    select m.tx_id, m.building_id, m.payment_method, m.vault,
      case when s.full_view then m.receipt_number end, case when s.full_view then m.reference_code end, case when s.full_view then m.paid_by_name end,
      m.item, m.supplier, m.recurring_id, m.recurring_month
    from public.tx_meta m join public.transactions t on t.id = m.tx_id
    cross join lateral (select inspector or t.type = 'expense' or t.unit_number is null or t.unit_number = any (mine) as full_view) s
    where m.building_id = p_building;
end $$;

-- Everything the signed-in provider sees, for each building they work with now. Totals cover all records, the list the latest 300.
create or replace function public.provider_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'building_id', c.building_id, 'provider', c.name, 'kind', c.kind,
    'owed', (select coalesce(sum(t.amount), 0) from public.transactions t where t.building_id = c.building_id and t.provider_id = c.id and t.status = 'Unpaid'),
    'paid', (select coalesce(sum(t.amount), 0) from public.transactions t where t.building_id = c.building_id and t.provider_id = c.id and t.status = 'Paid'),
    'money', (select coalesce(jsonb_agg(to_jsonb(x) order by x.date desc, x.id), '[]') from (
        select t.id, t.date, t.description, t.amount, t.status from public.transactions t
        where t.building_id = c.building_id and t.provider_id = c.id order by t.date desc, t.id limit 300) x),
    'contracts', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'amount', r.amount, 'every_months', r.every_months) order by r.created_at), '[]')
        from public.recurring_expenses r where r.building_id = c.building_id and r.provider_id = c.id and r.active),
    'jobs', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]') from (
        select k.id, k.title, k.description, k.category, k.priority, k.status, k.due_date, k.unit_number, k.photo_path, k.created_at, k.updated_at,
          (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'author_name', u.author_name, 'by_admin', u.by_admin, 'status', u.status, 'note', u.note,
              'amount', u.amount, 'photo_path', u.photo_path, 'created_at', u.created_at) order by u.created_at, u.id), '[]')
            from public.job_updates u where u.ticket_id = k.id and u.provider_id = c.id) as updates
        from public.maintenance_tickets k where k.building_id = c.building_id and k.provider_id = c.id
        order by (k.status = 'resolved'), k.created_at desc limit 300) x)
  ) order by c.building_id), '[]')
  from public.service_contacts c
  where c.user_id = (select auth.uid()) and public.is_my_provider(c.id) and not public.is_blocked()
$$;

-- ---------- 7) Joining and leaving ----------
alter table public.invites
  add column provider_id uuid,
  add constraint invites_provider_role check (provider_id is null or role = 'Contractor'),
  add constraint invites_provider_fk foreign key (building_id, provider_id) references public.service_contacts (building_id, id) on delete cascade;
create index invites_provider_idx on public.invites (building_id, provider_id) where provider_id is not null;

create or replace function public.redeem_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invites; uid uuid := (select auth.uid()); u text; now_role public.user_role; p public.service_contacts;
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.check_code_guessing();
  select * into inv from public.invites where code = public.clean_code(p_code) and used_at is null and expires_at > now() for update;
  if inv.code is null then
    perform public.note_code_failure();
    return null;
  end if;
  u := nullif(btrim(coalesce(inv.unit_number, '')), '');
  if inv.role = 'Contractor' then
    u := null;
    select m.role into now_role from public.memberships m where m.user_id = uid and m.building_id = inv.building_id;
    if now_role in ('UnionAdmin', 'Resident') then
      raise exception 'حسابك متسجل في العمارة دي كساكن أو مدير. ادخل بالكود ده من حساب تاني';
    end if;
    if inv.provider_id is not null then
      select * into p from public.service_contacts where id = inv.provider_id for update;
      if exists (select 1 from public.service_contacts o where o.building_id = inv.building_id and o.user_id = uid and o.id <> p.id) then
        raise exception 'حسابك مربوط بمقدم خدمة تاني في العمارة دي. كلّم الإدارة';
      end if;
      if p.user_id is distinct from uid and exists (
        select 1 from public.memberships m where m.user_id = p.user_id and m.building_id = p.building_id and m.role = 'Contractor') then
        raise exception 'مقدم الخدمة ده مربوط بحساب تاني. كلّم الإدارة';
      end if;
      update public.service_contacts set user_id = uid, ended_on = null where id = p.id;
    end if;
  end if;
  insert into public.memberships as m (user_id, building_id, role, unit_number, occupant_type)
    values (uid, inv.building_id, inv.role, u, inv.occupant_type)
    on conflict (user_id, building_id) do update
      set role = case when m.role = 'UnionAdmin' then m.role else excluded.role end;
  if u is not null then
    insert into public.membership_units (user_id, building_id, unit_number, occupant_type)
      values (uid, inv.building_id, u, inv.occupant_type)
      on conflict (user_id, building_id, unit_number) do update
        set occupant_type = coalesce(excluded.occupant_type, public.membership_units.occupant_type);
  end if;
  update public.invites set used_by = uid, used_at = now() where code = inv.code;
  update public.profiles set name = inv.name where id = uid and name = '' and inv.name <> '';
  return inv.building_id;
end $$;

-- Ends the work: the account loses the building at once, the jobs, notes and payments stay with the building.
create or replace function public.end_provider(p_provider uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.service_contacts;
begin
  select * into c from public.service_contacts where id = p_provider for update;
  if c.id is null or not public.is_admin_of(c.building_id) then raise exception 'not allowed'; end if;
  delete from public.invites where building_id = c.building_id and provider_id = c.id and used_at is null;
  delete from public.memberships where user_id = c.user_id and building_id = c.building_id and role = 'Contractor';
  update public.service_contacts set ended_on = coalesce(ended_on, current_date) where id = c.id;
end $$;

-- An entry with history is ended, not deleted.
create or replace function public.keep_provider_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.buildings where id = old.building_id) and (old.user_id is not null
    or exists (select 1 from public.transactions where building_id = old.building_id and provider_id = old.id)
    or exists (select 1 from public.maintenance_tickets where building_id = old.building_id and provider_id = old.id)
    or exists (select 1 from public.job_updates where building_id = old.building_id and provider_id = old.id)
    or exists (select 1 from public.recurring_expenses where building_id = old.building_id and provider_id = old.id)) then
    raise exception 'ليه شغل أو حساب متسجل. استخدم «إنهاء التعامل» عشان السجل يفضل';
  end if;
  return old;
end $$;
create trigger service_contacts_keep_history before delete on public.service_contacts
  for each row execute function public.keep_provider_history();

-- ---------- 8) Notifications ----------
alter table public.notifications add column provider_id uuid references public.service_contacts (id) on delete cascade;
create index notifications_provider_idx on public.notifications (provider_id) where provider_id is not null;
-- Until now a provider also got every expense and decision of the building.
create policy "providers and members read apart" on public.notifications as restrictive for select to authenticated
  using (case when provider_id is null then public.role_in(building_id) <> 'Contractor' else public.is_my_provider(provider_id) end);

create or replace function public.notify_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text; p_status_changed boolean := tg_op = 'UPDATE' and new.status is distinct from old.status;
begin
  if tg_op = 'INSERT' and not public.is_admin_of(new.building_id) then
    insert into public.notifications (building_id, for_admins, title, body, link)
      values (new.building_id, true, 'بلاغ صيانة جديد', new.title || coalesce(' · وحدة ' || nullif(new.unit_number, ''), ''), '/maintenance');
  elsif p_status_changed and (new.status = 'resolved' or (new.status = 'in_progress' and old.status = 'new')) then
    u := coalesce(nullif(new.unit_number, ''),
      (select unit_number from public.memberships where user_id = new.reported_by_id and building_id = new.building_id));
    if u is not null then
      insert into public.notifications (building_id, unit_number, for_owner, title, body, link)
        values (new.building_id, u, exists (select 1 from public.membership_units x
            where x.user_id = new.reported_by_id and x.building_id = new.building_id and x.unit_number = u and x.occupant_type = 'owner'),
          case new.status when 'resolved' then 'البلاغ اتصلح' else 'بدأنا الشغل على البلاغ' end, new.title, '/maintenance');
    end if;
  end if;
  if new.provider_id is not null and new.status <> 'resolved' and (tg_op = 'INSERT' or new.provider_id is distinct from old.provider_id) then
    insert into public.notifications (building_id, provider_id, title, body, link)
      values (new.building_id, new.provider_id, case when new.priority = 'urgent' then 'شغل عاجل ليك' else 'شغل جديد ليك' end, new.title, '/maintenance');
  end if;
  return new;
end $$;
drop trigger maintenance_tickets_notify on public.maintenance_tickets;
create trigger maintenance_tickets_notify after insert or update of status, provider_id on public.maintenance_tickets
  for each row execute function public.notify_ticket();

create or replace function public.notify_job_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t text := (select title from public.maintenance_tickets where id = new.ticket_id);
  what text := case new.status when 'review' then 'خلص الشغل ومستني مراجعتك' when 'resolved' then 'الشغل اتقفل' when 'in_progress' then
    case when new.by_admin then 'الشغل محتاج يتكمل' else 'بدأ الشغل' end else 'ملاحظة على الشغل' end;
begin
  if not new.by_admin then
    insert into public.notifications (building_id, for_admins, title, body, link)
      values (new.building_id, true, what, new.author_name || ' · ' || t, '/maintenance');
  elsif new.provider_id is not null then
    insert into public.notifications (building_id, provider_id, title, body, link)
      values (new.building_id, new.provider_id, what, t, '/maintenance');
  end if;
  return null;
end $$;
create trigger job_updates_notify after insert on public.job_updates for each row execute function public.notify_job_update();

create or replace function public.notify_provider_money() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.provider_id is null or (tg_op = 'UPDATE' and new.status = old.status and new.provider_id is not distinct from old.provider_id) then return null; end if;
  insert into public.notifications (building_id, provider_id, title, body, link)
    values (new.building_id, new.provider_id, case when new.status = 'Paid' then 'اتسجل لك مبلغ مدفوع' else 'اتسجل لك مبلغ لسه ما اتدفعش' end,
      new.description || ' · ' || new.amount || ' ج.م', '/dues');
  return null;
end $$;
create trigger transactions_notify_provider after insert or update of status, provider_id on public.transactions
  for each row execute function public.notify_provider_money();

-- For the edge function only: the messages to send. Null when the caller doesn't know the secret.
-- A unit's notification goes to that unit's people; admins see it in the list but their phone stays quiet.
create or replace function public.push_job(p_secret text, p_ids uuid[], p_test text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('public', c.vapid_public, 'private', c.vapid_private, 'messages', coalesce((
    select jsonb_agg(m) from (
      select s.endpoint, s.p256dh, s.auth, n.title, b.name || case when n.body = '' then '' else E'\n' || left(n.body, 400) end as body,
        coalesce(nullif(n.link, ''), case when n.unit_number is null then '/notifications' else '/' end) || case when n.link like '%?%' then '&b=' else '?b=' end || n.building_id as url, n.id as tag
      from public.notifications n
      join public.buildings b on b.id = n.building_id
      join public.memberships m on m.building_id = n.building_id
      join public.push_subscriptions s on s.user_id = m.user_id
      where n.id = any (p_ids) and m.user_id is distinct from n.actor_id
        and not exists (select 1 from public.account_blocks k where k.user_id = m.user_id)
        and case when n.provider_id is not null then m.role = 'Contractor' and exists (
            select 1 from public.service_contacts c where c.id = n.provider_id and c.user_id = m.user_id and c.ended_on is null)
          when m.role = 'Contractor' then false
          when n.for_admins then m.role = 'UnionAdmin'
          when n.unit_number is null then public.person_sees_group(m.user_id, n.building_id, n.group_id)
          else public.person_deals_with(m.user_id, n.building_id, n.unit_number, n.for_owner) end
      union all
      select s.endpoint, s.p256dh, s.auth, 'الإشعارات شغالة', 'هيوصلك هنا الجديد في عمارتك.', '/', null
      from public.push_subscriptions s where s.endpoint = p_test
      union all
      select s.endpoint, s.p256dh, s.auth, 'النسخ الاحتياطي متأخر', 'بقاله أكتر من أسبوع من غير نسخة سليمة. افتح إدارة الموقع وشوف السبب.', '/platform?tab=backup', null
      from public.push_subscriptions s join public.platform_admins a on a.user_id = s.user_id where p_test = 'staff:backup-late'
    ) m), '[]'))
  from public.push_config c where c.secret = p_secret
$$;

-- ---------- 9) The log ----------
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
      'phone', 'التليفون', 'ended_on', 'انتهى التعامل')) ->> c, c)
$$;

create or replace function public.value_label(v text) returns text language sql immutable set search_path = '' as $$
  select coalesce(jsonb_build_object('Paid', 'مدفوع', 'Unpaid', 'غير مدفوع', 'income', 'إيراد', 'expense', 'مصروف', 'pending', 'مستني المراجعة',
    'approved', 'معتمد', 'rejected', 'مرفوض', 'new', 'جديد', 'in_progress', 'شغالين عليه', 'resolved', 'اتصلح', 'UnionAdmin', 'مدير الاتحاد',
    'Resident', 'ساكن', 'Contractor', 'مقدم خدمة', 'true', 'نعم', 'false', 'لا',
    'owner_occupied', 'المالك', 'rented', 'مستأجر', 'vacant', 'مقفولة',
    'urgent', 'عاجل', 'normal', 'متوسط', 'low', 'غير عاجل', 'review', 'خلص ومستني المراجعة', 'budget', 'ضمن الميزانية', 'decision', 'قرار جمعية') ->> v, v)
$$;

create or replace function public.actor_role(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when m.role = 'UnionAdmin' then 'مدير الاتحاد' when m.is_auditor then 'مراجع حسابات'
                 when m.role = 'Contractor' then 'مقدم خدمة' else 'ساكن' end
     from public.memberships m where m.user_id = (select auth.uid()) and m.building_id = b),
    case when (select auth.uid()) is null then 'النظام' else 'إدارة الموقع' end)
$$;
drop trigger maintenance_tickets_log on public.maintenance_tickets;
create trigger maintenance_tickets_log after insert or update or delete on public.maintenance_tickets for each row
  execute function public.log_change('بلاغ صيانة', 'title', 'unit_number', 'status', 'priority', 'contractor_name', 'estimated_cost', 'due_date', 'approval', 'approval_note');
create trigger service_contacts_log after insert or update or delete on public.service_contacts for each row
  execute function public.log_change('مقدم خدمة', 'name', 'name', 'specialty', 'phone', 'ended_on');

revoke all on function public.stamp_provider(), public.clean_contractor(), public.refuse_contractor_unit(), public.sync_provider(), public.forget_author(),
  public.keep_provider_history(), public.notify_job_update(), public.notify_provider_money() from public, anon, authenticated;
revoke all on function public.job_update(uuid, uuid, text, numeric, text, boolean), public.job_file_ok(text, boolean), public.provider_home(),
  public.end_provider(uuid) from public, anon;
grant execute on function public.job_update(uuid, uuid, text, numeric, text, boolean), public.job_file_ok(text, boolean), public.provider_home(),
  public.end_provider(uuid) to authenticated;
notify pgrst, 'reload schema';
