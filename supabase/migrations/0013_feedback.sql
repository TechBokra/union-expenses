-- In-app feedback from admins and residents to the TechBokra platform team (pilot phase).
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  building_id uuid references public.buildings (id) on delete set null,
  page text not null default '' check (char_length(page) <= 200),
  message text not null check (char_length(btrim(message)) between 1 and 2000)
);

create index if not exists feedback_created_idx on public.feedback (created_at desc);
create index if not exists feedback_user_idx on public.feedback (user_id);
create index if not exists feedback_building_idx on public.feedback (building_id);

alter table public.feedback enable row level security;

-- Anyone signed in can send feedback as themselves, about a building they belong to (or none).
create policy "send own feedback" on public.feedback for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (building_id is null or public.is_member_of(building_id))
  );

-- Only platform staff read it.
create policy "platform reads feedback" on public.feedback for select to authenticated
  using (public.is_platform_admin());

revoke all on public.feedback from anon;
grant select, insert on public.feedback to authenticated;

-- Staff view with the sender's name, email and building.
create or replace function public.feedback_list(p_limit int default 50)
returns table (id uuid, created_at timestamptz, name text, email text, building text, page text, message text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select f.id, f.created_at, coalesce(p.name, ''), u.email::text, coalesce(b.name, ''), f.page, f.message
    from public.feedback f
    join auth.users u on u.id = f.user_id
    left join public.profiles p on p.id = f.user_id
    left join public.buildings b on b.id = f.building_id
    order by f.created_at desc
    limit least(greatest(p_limit, 1), 200);
end $$;

revoke execute on function public.feedback_list(int) from anon, public;
grant execute on function public.feedback_list(int) to authenticated;
