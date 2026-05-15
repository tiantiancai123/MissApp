alter table public.profiles
add column if not exists ip_location text;

create table if not exists public.match_user_settings (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  deleted_at timestamptz,
  muted boolean not null default false,
  pinned boolean not null default false,
  background_url text,
  background_preset text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (match_id, user_id)
);

alter table public.match_user_settings enable row level security;

drop policy if exists "match_user_settings_select_own" on public.match_user_settings;
create policy "match_user_settings_select_own"
on public.match_user_settings
for select to authenticated
using (auth.uid() = user_id);

drop policy if exists "match_user_settings_insert_own" on public.match_user_settings;
create policy "match_user_settings_insert_own"
on public.match_user_settings
for insert to authenticated
with check (auth.uid() = user_id);

drop policy if exists "match_user_settings_update_own" on public.match_user_settings;
create policy "match_user_settings_update_own"
on public.match_user_settings
for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create or replace function public.rpc_blockers_of_me()
returns table(blocker uuid)
language sql
security definer
set search_path = public
as $$
  select b.blocker
  from public.user_blocks b
  where b.blocked = auth.uid()
$$;

revoke all on function public.rpc_blockers_of_me() from public;
grant execute on function public.rpc_blockers_of_me() to authenticated;

create or replace function public.rpc_send_message(p_match_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  other_id uuid;
  new_id uuid;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  select case
    when m.user_a = uid then m.user_b
    when m.user_b = uid then m.user_a
    else null
  end
  into other_id
  from public.matches m
  where m.id = p_match_id;

  if other_id is null then
    raise exception 'not_a_participant';
  end if;

  if exists (
    select 1
    from public.user_blocks b
    where b.blocker = other_id
      and b.blocked = uid
  ) then
    raise exception 'message_blocked';
  end if;

  insert into public.messages(match_id, sender_id, body)
  values (p_match_id, uid, trim(p_body))
  returning id into new_id;

  return new_id;
end;
$$;
