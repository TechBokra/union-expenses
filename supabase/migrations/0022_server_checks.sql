-- The server, not the browser, decides who did what: names on records, the log, file paths and size limits.

-- ---------- Who is acting ----------
create or replace function public.actor_name(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(btrim(p.name), '') from public.profiles p where p.id = (select auth.uid())),
    case when (select auth.uid()) is null then 'النظام' when public.is_admin_of(b) then 'مدير الاتحاد' else 'عضو' end)
$$;

create or replace function public.actor_role(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when m.role = 'UnionAdmin' then 'مدير الاتحاد' when m.is_auditor then 'مراجع حسابات'
                 when m.role = 'Contractor' then 'مقاول' else 'ساكن' end
     from public.memberships m where m.user_id = (select auth.uid()) and m.building_id = b),
    case when (select auth.uid()) is null then 'النظام' else 'إدارة الموقع' end)
$$;
revoke all on function public.actor_name(uuid), public.actor_role(uuid) from public, anon, authenticated;

-- ---------- Names and dates on records people send ----------
-- These run only for requests from the app: the server's own functions and foreign keys pass untouched.
alter table public.announcement_comments add column if not exists by_admin boolean not null default false;

create or replace function public.stamp_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.author_id := (select auth.uid());
  new.author_name := public.actor_name(new.building_id);
  new.by_admin := public.is_admin_of(new.building_id);
  new.created_at := now();
  if new.unit_number is not null and not public.has_unit(new.building_id, new.unit_number) then
    new.unit_number := (select m.unit_number from public.memberships m where m.user_id = new.author_id and m.building_id = new.building_id);
  end if;
  return new;
end $$;
create trigger announcement_comments_stamp before insert on public.announcement_comments
  for each row when (current_user = 'authenticated') execute function public.stamp_comment();

create or replace function public.stamp_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.reported_by_id := (select auth.uid());
    new.reported_by := public.actor_name(new.building_id);
    if not public.is_admin_of(new.building_id) then
      new.created_at := now();
      new.updated_at := now();
      new.contractor_name := null;
      new.estimated_cost := null;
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
  return new;
end $$;
create trigger maintenance_tickets_stamp before insert or update on public.maintenance_tickets
  for each row when (current_user = 'authenticated') execute function public.stamp_ticket();

create or replace function public.stamp_payment_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.submitted_by_id := (select auth.uid());
    if not public.is_admin_of(new.building_id) then
      new.submitted_by := public.actor_name(new.building_id);
      new.created_at := now();
    end if;
  else
    new.building_id := old.building_id;
    new.submitted_by_id := old.submitted_by_id;
    new.submitted_by := old.submitted_by;
    new.created_at := old.created_at;
  end if;
  if new.proof_path is not null and new.proof_path <> new.building_id || '/_proofs/' || new.unit_number || '/' || new.id then
    raise exception 'مسار الإثبات مش صحيح';
  end if;
  return new;
end $$;
create trigger payment_requests_stamp before insert or update on public.payment_requests
  for each row when (current_user = 'authenticated') execute function public.stamp_payment_request();

create or replace function public.stamp_created_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then new.created_at := now(); end if;
  return new;
end $$;
create trigger feedback_stamp before insert on public.feedback for each row execute function public.stamp_created_at();
create trigger account_requests_stamp before insert on public.account_requests for each row execute function public.stamp_created_at();

-- Pictures live in storage. A link or an inline picture in the row is never needed.
alter table public.payment_requests add constraint payment_requests_no_inline_proof check (proof_data_url is null);
alter table public.maintenance_tickets add constraint maintenance_tickets_no_inline_photo check (photo_data_url is null);

-- A record never moves to another building.
create or replace function public.keep_recorder() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.created_by := (select auth.uid());
    else
      new.created_by := old.created_by;
      new.building_id := old.building_id;
    end if;
  end if;
  return new;
end $$;

-- ---------- Files ----------
create or replace function public.attachment_path_ok(p_tx uuid, p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.transactions t
    where t.id = p_tx and public.is_admin_of(t.building_id)
      and starts_with(p_path, t.building_id || '/' || t.id || '/') and p_path !~ '\.\.')
$$;
revoke all on function public.attachment_path_ok(uuid, text) from public, anon;
grant execute on function public.attachment_path_ok(uuid, text) to authenticated;

drop policy "admin writes attachments" on public.attachments;
create policy "admin adds attachments" on public.attachments for insert to authenticated
  with check (public.attachment_path_ok(transaction_id, storage_path));
create policy "admin removes attachments" on public.attachments for delete to authenticated
  using (exists (select 1 from public.transactions t where t.id = transaction_id and public.is_admin_of(t.building_id)));

drop policy "members read visible files" on storage.objects;
create policy "members read visible files" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and exists (
    select 1 from public.attachments a join public.transactions t on t.id = a.transaction_id
    where a.storage_path = objects.name and starts_with(objects.name, t.building_id || '/' || t.id || '/')));

drop policy "members read ticket photos" on storage.objects;
create policy "members read ticket photos" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[2] = '_tickets' and exists (
    select 1 from public.maintenance_tickets k
    where k.photo_path = objects.name and k.building_id::text = (storage.foldername(objects.name))[1]));

-- Room for files: per person per hour, and per building in all.
create or replace function public.upload_allowed(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from storage.objects o
          where o.bucket_id = 'attachments' and o.owner_id = (select auth.uid())::text and o.created_at > now() - interval '1 hour') < 200
     and (select count(*) < 3000 and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 200 * 1024 * 1024 from storage.objects o
          where o.bucket_id = 'attachments' and starts_with(o.name, split_part(p_name, '/', 1) || '/'))
$$;
revoke all on function public.upload_allowed(text) from public, anon;
grant execute on function public.upload_allowed(text) to authenticated;
create policy "uploads stay within limits" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'attachments' or public.upload_allowed(name));

-- ---------- Sizes ----------
do $$
declare r record;
begin
  for r in
    select c.table_name t, string_agg(case
        when c.data_type = 'numeric' then format('(%1$I is null or (%1$I > -1e10 and %1$I < 1e10))', c.column_name)
        when c.data_type = 'jsonb' then format('(%1$I is null or length(%1$I::text) <= 60000)', c.column_name)
        when c.column_name in ('body', 'message', 'description', 'notes', 'details', 'decisions_text', 'attendees_summary')
          then format('(%1$I is null or length(%1$I) <= 5000)', c.column_name)
        else format('(%1$I is null or length(%1$I) <= 500)', c.column_name) end, ' and ') expr
    from information_schema.columns c
    where c.table_schema = 'public' and c.data_type in ('text', 'jsonb', 'numeric')
      and c.column_name not in ('proof_data_url', 'photo_data_url')
      and c.table_name in ('account_requests', 'announcement_comments', 'announcements', 'attachments', 'audit_logs', 'board_members',
        'budgets', 'building_settings', 'buildings', 'cash_counts', 'compound_charges', 'compound_expenses', 'compound_services', 'compounds',
        'decision_votes', 'feedback', 'invites', 'maintenance_tickets', 'meeting_decisions', 'membership_units', 'memberships', 'notifications',
        'payment_requests', 'profiles', 'recurring_expenses', 'service_contacts', 'special_assessments', 'transactions', 'tx_meta',
        'unit_details', 'units', 'vault_transfers')
    group by 1
  loop
    execute format('alter table public.%I add constraint %I check (%s)', r.t, r.t || '_sizes', r.expr);
  end loop;
end $$;

-- ---------- How many ----------
create or replace function public.limit_per_building() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n bigint; b uuid;
begin
  for b in select distinct building_id from added loop
    execute format('select count(*) from public.%I where building_id = $1', tg_table_name) into n using b;
    if n > tg_argv[0]::bigint then raise exception 'العمارة وصلت لأقصى عدد مسموح من السجلات هنا (%)', tg_argv[0]; end if;
  end loop;
  return null;
end $$;

-- Arguments: rows per hour, the column that holds the person.
create or replace function public.limit_per_hour() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  if (select auth.uid()) is null then return null; end if;
  execute format('select count(*) from public.%I where %I = $1 and created_at > now() - interval ''1 hour''', tg_table_name, tg_argv[1])
    into n using (select auth.uid());
  if n > tg_argv[0]::bigint then raise exception 'بعتّ عدد كبير في وقت قصير. جرّب تاني بعد ساعة'; end if;
  return null;
end $$;

do $$
declare r record;
begin
  for r in select * from (values ('transactions', 30000), ('tx_meta', 30000), ('units', 2000), ('unit_details', 2000), ('announcements', 3000),
    ('announcement_comments', 20000), ('maintenance_tickets', 10000), ('payment_requests', 30000), ('service_contacts', 500), ('board_members', 200),
    ('meeting_decisions', 1000), ('special_assessments', 500), ('vault_transfers', 5000), ('cash_counts', 5000), ('budgets', 100),
    ('recurring_expenses', 500), ('invites', 3000), ('memberships', 3000), ('membership_units', 3000)) v(t, n)
  loop
    execute format('create trigger %I after insert on public.%I referencing new table as added for each statement execute function public.limit_per_building(%L)',
      r.t || '_limit', r.t, r.n);
  end loop;
  for r in select * from (values ('payment_requests', 100, 'submitted_by_id'), ('maintenance_tickets', 60, 'reported_by_id'),
    ('announcement_comments', 60, 'author_id'), ('feedback', 10, 'user_id'), ('account_requests', 10, 'user_id'), ('audit_logs', 2000, 'actor_id')) v(t, n, col)
  loop
    execute format('create trigger %I after insert on public.%I for each statement execute function public.limit_per_hour(%L, %L)',
      r.t || '_hourly', r.t, r.n, r.col);
  end loop;
end $$;
drop index if exists public.audit_logs_actor_idx;
create index audit_logs_actor_time_idx on public.audit_logs (actor_id, created_at);

-- ---------- The log ----------
alter table public.audit_logs add column if not exists by_server boolean not null default false;

drop trigger audit_logs_stamp on public.audit_logs;
drop function public.audit_logs_stamp();
create or replace function public.stamp_audit_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.actor_id := (select auth.uid());
  new.actor_name := public.actor_name(new.building_id);
  new.actor_role := public.actor_role(new.building_id);
  new.created_at := now();
  new.by_server := false;
  return new;
end $$;
create trigger audit_logs_stamp before insert on public.audit_logs for each row when (current_user = 'authenticated') execute function public.stamp_audit_log();

-- Residents' lines are written by the triggers below.
drop policy "members append audit log" on public.audit_logs;
create policy "admin appends audit log" on public.audit_logs for insert to authenticated
  with check (public.is_admin_of(building_id));

create or replace function public.field_label(c text) returns text language sql immutable set search_path = '' as $$
  select coalesce((jsonb_build_object('amount', 'المبلغ', 'date', 'التاريخ', 'description', 'الوصف', 'status', 'الحالة', 'type', 'النوع',
    'unit_number', 'الوحدة', 'monthly_fee', 'الاشتراك', 'area_m2', 'المساحة', 'role', 'الدور', 'is_auditor', 'مراجع حسابات', 'name', 'الاسم',
    'address', 'العنوان', 'unit_count', 'عدد الوحدات', 'admin_contact', 'رقم الإدارة', 'searchable', 'الظهور في البحث', 'billing_start', 'بداية الحساب',
    'finance_config', 'الأرصدة وقنوات السداد', 'owner_fee', 'اشتراك المالك', 'residency_opening_arrears', 'متأخرات سابقة على الساكن',
    'owner_opening_arrears', 'متأخرات سابقة على المالك', 'total_amount', 'الإجمالي', 'per_unit', 'نصيب الوحدات', 'title', 'العنوان',
    'receipt_number', 'رقم الإيصال', 'reference_code', 'رقم التحويل', 'vault', 'مكان الفلوس', 'payment_method', 'طريقة الدفع',
    'contractor_name', 'الفني', 'rejection_reason', 'سبب الرفض', 'estimated_cost', 'التكلفة المتوقعة') ->> c), c)
$$;

create or replace function public.value_label(v text) returns text language sql immutable set search_path = '' as $$
  select coalesce(jsonb_build_object('Paid', 'مدفوع', 'Unpaid', 'غير مدفوع', 'income', 'إيراد', 'expense', 'مصروف', 'pending', 'مستني المراجعة',
    'approved', 'معتمد', 'rejected', 'مرفوض', 'new', 'جديد', 'in_progress', 'شغالين عليه', 'resolved', 'اتصلح', 'UnionAdmin', 'مدير الاتحاد',
    'Resident', 'ساكن', 'Contractor', 'مقاول', 'true', 'نعم', 'false', 'لا') ->> v, v)
$$;

-- Arguments: what the record is called, the column that names it, then the columns whose changes are told.
create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; r jsonb; b uuid; c text; parts text[] := '{}'; target text; i int;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  r := coalesce(n, o);
  b := coalesce(r ->> 'building_id', case when tg_table_name = 'buildings' then r ->> 'id' end)::uuid;
  -- The building itself is going away, and its log with it.
  if b is null or not exists (select 1 from public.buildings where id = b) then return null; end if;
  for i in 2 .. tg_nargs - 1 loop
    c := tg_argv[i];
    if tg_op = 'UPDATE' then
      if o -> c is distinct from n -> c then
        parts := parts || case when jsonb_typeof(coalesce(nullif(n -> c, 'null'), o -> c)) = 'object' then public.field_label(c) || ': اتغيّرت'
          else public.field_label(c) || ': ' || coalesce(left(public.value_label(o ->> c), 120), 'فاضي') || ' ← ' || coalesce(left(public.value_label(n ->> c), 120), 'فاضي') end;
      end if;
    elsif jsonb_typeof(r -> c) not in ('null', 'object') then
      parts := parts || (public.field_label(c) || ': ' || left(public.value_label(r ->> c), 120));
    end if;
  end loop;
  if tg_op = 'UPDATE' and cardinality(parts) = 0 then return null; end if;
  target := case when tg_table_name = 'memberships' then coalesce((select p.name from public.profiles p where p.id = (r ->> 'user_id')::uuid), 'عضو')
    else coalesce(r ->> tg_argv[1], '') end;
  insert into public.audit_logs (building_id, actor_id, actor_name, actor_role, action, target, details, by_server)
    values (b, (select auth.uid()), public.actor_name(b), public.actor_role(b),
      case tg_op when 'INSERT' then 'إضافة ' when 'UPDATE' then 'تعديل ' else 'حذف ' end || tg_argv[0],
      left(target, 300), left(array_to_string(parts, ' · '), 2000), true);
  return null;
end $$;

create trigger transactions_log after update or delete on public.transactions for each row
  execute function public.log_change('معاملة مالية', 'description', 'amount', 'date', 'description', 'type', 'status', 'unit_number');
create trigger tx_meta_log after update on public.tx_meta for each row
  execute function public.log_change('بيانات سداد', 'receipt_number', 'payment_method', 'vault', 'receipt_number', 'reference_code');
create trigger payment_requests_log after insert or update or delete on public.payment_requests for each row
  execute function public.log_change('إثبات سداد', 'submitted_by', 'unit_number', 'amount', 'status', 'receipt_number', 'rejection_reason');
create trigger maintenance_tickets_log after insert or update or delete on public.maintenance_tickets for each row
  execute function public.log_change('بلاغ صيانة', 'title', 'unit_number', 'status', 'contractor_name', 'estimated_cost');
create trigger units_log after update or delete on public.units for each row
  execute function public.log_change('وحدة', 'unit_number', 'monthly_fee', 'area_m2');
create trigger unit_details_log after update on public.unit_details for each row
  execute function public.log_change('بيانات وحدة', 'unit_number', 'owner_fee', 'residency_opening_arrears', 'owner_opening_arrears');
create trigger building_settings_log after insert or update on public.building_settings for each row
  execute function public.log_change('إعدادات الحسابات', '', 'finance_config', 'billing_start');
create trigger buildings_log after update on public.buildings for each row
  execute function public.log_change('بيانات العمارة', 'name', 'name', 'address', 'unit_count', 'admin_contact', 'searchable');
create trigger memberships_log after insert or update or delete on public.memberships for each row
  execute function public.log_change('عضو', '', 'role', 'unit_number', 'is_auditor');
create trigger special_assessments_log after update or delete on public.special_assessments for each row
  execute function public.log_change('مطالبة استثنائية', 'title', 'total_amount', 'per_unit');
create trigger vault_transfers_log after delete on public.vault_transfers for each row
  execute function public.log_change('نقل فلوس', 'note', 'amount');
create trigger meeting_decisions_log after update or delete on public.meeting_decisions for each row
  execute function public.log_change('محضر اجتماع', 'title', 'title');

-- A building is removed only by the site's staff, through their own function.
drop policy "admin deletes building" on public.buildings;

-- ---------- Who sees what ----------
-- Payment details of one transaction must belong to the transaction's own building.
drop policy "admin writes tx meta" on public.tx_meta;
create policy "admin adds tx meta" on public.tx_meta for insert to authenticated
  with check (public.is_admin_of(building_id) and exists (select 1 from public.transactions t where t.id = tx_id and t.building_id = tx_meta.building_id));
create policy "admin edits tx meta" on public.tx_meta for update to authenticated using (public.is_admin_of(building_id))
  with check (public.is_admin_of(building_id) and exists (select 1 from public.transactions t where t.id = tx_id and t.building_id = tx_meta.building_id));
create policy "admin removes tx meta" on public.tx_meta for delete to authenticated using (public.is_admin_of(building_id));
drop policy "members read tx meta" on public.tx_meta;
create policy "inspectors read tx meta" on public.tx_meta for select to authenticated using (public.can_inspect(building_id));

-- Everyone else reads through this: another unit's payer name, receipt and transfer number are left out.
create or replace function public.building_tx_meta(p_building uuid) returns setof public.tx_meta
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); my_role public.user_role; inspector boolean; mine text[];
begin
  if public.is_blocked() then return; end if;
  select m.role, m.role = 'UnionAdmin' or m.is_auditor into my_role, inspector
    from public.memberships m where m.user_id = me and m.building_id = p_building;
  if my_role is null then return; end if;
  select coalesce(array_agg(u.unit_number), '{}') into mine from public.membership_units u where u.user_id = me and u.building_id = p_building;
  return query
    select m.tx_id, m.building_id, m.payment_method, m.vault,
      case when s.full_view then m.receipt_number end, case when s.full_view then m.reference_code end, case when s.full_view then m.paid_by_name end,
      m.item, m.supplier, m.recurring_id, m.recurring_month
    from public.tx_meta m join public.transactions t on t.id = m.tx_id
    cross join lateral (select inspector or t.type = 'expense' or t.unit_number is null or t.unit_number = any (mine) as full_view) s
    where m.building_id = p_building and (my_role <> 'Contractor' or inspector or t.contractor_id = me);
end $$;
revoke all on function public.building_tx_meta(uuid) from public, anon;
grant execute on function public.building_tx_meta(uuid) to authenticated;

-- A contractor sees their own jobs, not the building's accounts and people.
do $$
declare r record;
begin
  for r in select * from (values ('units', 'members read units'), ('building_settings', 'members read settings'), ('board_members', 'members read board'),
    ('service_contacts', 'members read contacts'), ('meeting_decisions', 'members read decisions'), ('decision_votes', 'members read votes'),
    ('special_assessments', 'members read assessments'), ('announcement_comments', 'members read comments')) v(t, p)
  loop
    execute format('drop policy %I on public.%I', r.p, r.t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member_of(building_id) and public.role_in(building_id) <> ''Contractor'')', r.p, r.t);
  end loop;
end $$;

drop policy "members read tickets" on public.maintenance_tickets;
create policy "members read tickets" on public.maintenance_tickets for select to authenticated
  using (public.is_member_of(building_id) and (public.role_in(building_id) <> 'Contractor' or reported_by_id = (select auth.uid())
    or btrim(contractor_name) = (select nullif(btrim(p.name), '') from public.profiles p where p.id = (select auth.uid()))));

create or replace function public.shares_building(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships a join public.memberships m on m.building_id = a.building_id
    where a.user_id = (select auth.uid()) and m.user_id = other and (a.role <> 'Contractor' or m.role = 'UnionAdmin'))
$$;

-- ---------- Unneeded rights ----------
do $$
declare t text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t);
    execute format('revoke insert, update, delete on public.%I from anon', t);
  end loop;
end $$;
revoke execute on function public.new_invite_code() from public, anon;
revoke all on function public.stamp_comment(), public.stamp_ticket(), public.stamp_payment_request(), public.stamp_created_at(),
  public.stamp_audit_log(), public.log_change(), public.limit_per_building(), public.limit_per_hour(),
  public.field_label(text), public.value_label(text) from public, anon, authenticated;

-- The public unit page tells the share of its own unit only.
CREATE OR REPLACE FUNCTION public.unit_statement(p_building uuid, p_unit text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
                 'perUnit', case when a.per_unit ? p_unit then jsonb_build_object(p_unit, a.per_unit -> p_unit) else '{}'::jsonb end, 'createdBy', '', 'createdAt', a.created_at)), '[]'::jsonb)
               from public.special_assessments a where a.building_id = p_building and a.per_unit ? p_unit)
  );
end $function$;
