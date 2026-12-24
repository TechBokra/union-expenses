-- Notifications on the phone itself (web push), on top of the in-app list. No email, no paid service.
-- A new row in public.notifications wakes the "push" edge function, which sends it to the devices that asked for it.
-- Also tells admins about new payment proofs and maintenance tickets, and residents about their ticket and new decisions.
-- Nothing is sent until push_config.url is set (it is the off switch too).
create extension if not exists pg_net with schema extensions;

-- ---------- 1) Settings and devices ----------
create table public.push_config (
  only_row boolean primary key default true check (only_row),
  url text,
  secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  vapid_public text,
  vapid_private text
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config default values;

create table public.push_subscriptions (
  -- Only the browsers' own push services: the function sends requests to these addresses.
  endpoint text primary key check (length(endpoint) <= 1000
    and endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))/'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  saved_at timestamptz not null default now(),
  tested_at timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id, saved_at desc);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = '' as $$
  select vapid_public from public.push_config where url is not null
$$;

-- A phone belongs to whoever signed in on it last.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not signed in'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, saved_at = now();
  delete from public.push_subscriptions where user_id = me and endpoint not in (
    select s.endpoint from public.push_subscriptions s where s.user_id = me order by s.saved_at desc limit 10);
end $$;

create or replace function public.drop_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid())
$$;

-- ---------- 2) What a notification carries ----------
alter table public.notifications
  add column for_admins boolean not null default false,
  -- The page it opens; empty means the usual one.
  add column link text not null default '' check (link ~ '^(/[a-z-]+(\?tab=[a-z]+)?)?$'),
  -- Whoever caused it isn't notified on their own phone.
  add column actor_id uuid default auth.uid() references public.profiles (id) on delete set null;
create index notifications_actor_idx on public.notifications (actor_id);

alter policy "members read their notifications" on public.notifications
  using (public.is_member_of(building_id)
    and (public.is_admin_of(building_id) or (not for_admins and (unit_number is null or public.has_unit(building_id, unit_number)))));

create or replace function public.notify_transaction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.type = 'income' and new.unit_number is not null then
    insert into public.notifications (building_id, unit_number, title, body)
      values (new.building_id, new.unit_number, 'تم تسجيل دفعة لشقتك', new.description || ' · ' || new.amount || ' ج.م');
  elsif new.type = 'expense' then
    insert into public.notifications (building_id, title, body, link)
      values (new.building_id, 'مصروف جديد', new.description || ' · ' || new.amount || ' ج.م', '/transactions');
  end if;
  return new;
end $$;

create or replace function public.notify_payment_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin_of(new.building_id) then
    insert into public.notifications (building_id, for_admins, title, body, link)
      values (new.building_id, true, 'دفعة مستنية مراجعتك', 'وحدة ' || new.unit_number || ' · ' || new.amount || ' ج.م', '/payments');
  end if;
  return new;
end $$;
create trigger payment_requests_notify after insert on public.payment_requests
  for each row execute function public.notify_payment_request();

create or replace function public.notify_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  if tg_op = 'INSERT' then
    if not public.is_admin_of(new.building_id) then
      insert into public.notifications (building_id, for_admins, title, body, link)
        values (new.building_id, true, 'بلاغ صيانة جديد', new.title || coalesce(' · وحدة ' || nullif(new.unit_number, ''), ''), '/maintenance');
    end if;
  elsif new.status <> old.status and new.status <> 'new' then
    u := coalesce(nullif(new.unit_number, ''),
      (select unit_number from public.memberships where user_id = new.reported_by_id and building_id = new.building_id));
    if u is not null then
      insert into public.notifications (building_id, unit_number, title, body, link)
        values (new.building_id, u, case new.status when 'resolved' then 'البلاغ اتصلح' else 'بدأنا الشغل على البلاغ' end, new.title, '/maintenance');
    end if;
  end if;
  return new;
end $$;
create trigger maintenance_tickets_notify after insert or update of status on public.maintenance_tickets
  for each row execute function public.notify_ticket();

create or replace function public.notify_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (building_id, title, body, link)
    values (new.building_id, case when coalesce(new.poll_question, '') <> '' then 'تصويت جديد' else 'قرار جديد' end,
      coalesce(nullif(new.poll_question, ''), new.title), '/notifications?tab=decisions');
  return new;
end $$;
create trigger meeting_decisions_notify after insert on public.meeting_decisions
  for each row execute function public.notify_decision();

-- ---------- 3) Sending ----------
-- Calls the edge function after the change is saved. Trouble here must never stop a payment from being recorded.
create or replace function public.call_push(p_body jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.push_config;
begin
  select * into c from public.push_config;
  if c.url is null then return; end if;
  perform net.http_post(url := c.url, body := p_body, headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', c.secret),
    timeout_milliseconds := 30000);
exception when others then raise warning 'push: %', sqlerrm;
end $$;

create or replace function public.push_new_notifications() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ids uuid[];
begin
  if not exists (select 1 from public.push_subscriptions) then return null; end if;
  -- Importing a file adds hundreds of the same kind in a row: the phone gets the first three, the list keeps them all.
  select array_agg(f.id) into ids from fresh f where (
    select count(*) from public.notifications n where n.building_id = f.building_id and n.unit_number is not distinct from f.unit_number
      and n.for_admins = f.for_admins and n.title = f.title and n.created_at > now() - interval '5 minutes') <= 3;
  if ids is not null then perform public.call_push(jsonb_build_object('ids', ids)); end if;
  return null;
end $$;
create trigger notifications_push after insert on public.notifications
  referencing new table as fresh for each statement execute function public.push_new_notifications();

-- The "try it" button: one notification to this device only.
create or replace function public.test_push(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.push_subscriptions set tested_at = now()
    where endpoint = p_endpoint and user_id = (select auth.uid()) and (tested_at is null or tested_at < now() - interval '20 seconds');
  if not found then raise exception 'استنى شوية وجرّب تاني'; end if;
  perform public.call_push(jsonb_build_object('test', p_endpoint));
end $$;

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
        and case when n.for_admins then m.role = 'UnionAdmin'
          when n.unit_number is null then true
          else exists (select 1 from public.membership_units x where x.user_id = m.user_id and x.building_id = n.building_id and x.unit_number = n.unit_number) end
      union all
      select s.endpoint, s.p256dh, s.auth, 'الإشعارات شغالة', 'هيوصلك هنا الجديد في عمارتك.', '/', null
      from public.push_subscriptions s where s.endpoint = p_test
    ) m), '[]'))
  from public.push_config c where c.secret = p_secret
$$;

create or replace function public.push_save_keys(p_secret text, p_public text, p_private text) returns void
language sql security definer set search_path = '' as $$
  update public.push_config set vapid_public = p_public, vapid_private = p_private where secret = p_secret and vapid_public is null
$$;

-- Devices that turned notifications off or removed the app.
create or replace function public.push_forget(p_secret text, p_endpoints text[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = any (p_endpoints) and exists (select 1 from public.push_config where secret = p_secret)
$$;

revoke execute on function public.push_public_key(), public.save_push_subscription(text, text, text), public.drop_push_subscription(text),
  public.test_push(text) from anon, public;
grant execute on function public.push_public_key(), public.save_push_subscription(text, text, text), public.drop_push_subscription(text),
  public.test_push(text) to authenticated;
revoke execute on function public.call_push(jsonb), public.push_new_notifications(), public.notify_payment_request(), public.notify_ticket(),
  public.notify_decision(), public.push_job(text, uuid[], text), public.push_save_keys(text, text, text), public.push_forget(text, text[])
  from anon, authenticated, public;
grant execute on function public.push_job(text, uuid[], text), public.push_save_keys(text, text, text), public.push_forget(text, text[]) to service_role;
notify pgrst, 'reload schema';
