-- Apply in staging before release. Never grants client-side membership writes.
alter table public.saved_plans add column if not exists weekend jsonb;
alter table public.saved_plans add column if not exists status text not null default 'planned' check (status in ('planned','active','completed'));

drop policy if exists saved_plans_update_own on public.saved_plans;
create policy saved_plans_update_own on public.saved_plans for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());

create or replace function public.create_weekend_plan(p_title text, p_date date, p_weekend jsonb)
returns uuid language plpgsql security invoker set search_path=public as $$
declare pid uuid; item jsonb; n integer:=0;
begin
 if auth.uid() is null then raise exception '请先登录'; end if;
 if jsonb_typeof(p_weekend->'places') <> 'array' or jsonb_array_length(p_weekend->'places') not between 1 and 8 then raise exception '地点数量无效'; end if;
 if length(p_weekend::text)>100000 then raise exception '行程过大'; end if;
 insert into public.saved_plans(user_id,title,plan_date,steps,weekend,status) values(auth.uid(),left(p_title,100),p_date,'[]'::jsonb,p_weekend,'planned') returning id into pid;
 for item in select * from jsonb_array_elements(p_weekend->'places') loop
  insert into public.plan_locations(plan_id,name,address,lat,lng,sort_order,amap_poi_id)
  values(pid,left(item->>'name',200),left(item->>'address',500),(item->>'lat')::double precision,(item->>'lng')::double precision,n,item->>'id'); n:=n+1;
 end loop;
 return pid;
end $$;
revoke all on function public.create_weekend_plan(text,date,jsonb) from public;
grant execute on function public.create_weekend_plan(text,date,jsonb) to authenticated;

create table if not exists public.weekend_invites (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 plan_id uuid not null references public.saved_plans(id) on delete cascade,
 title text not null check(length(title) between 1 and 120), activity_date date not null,
 activity_time text not null check(length(activity_time) between 1 and 40), meeting text not null check(length(meeting) between 1 and 200),
 preference text not null default '', status text not null default 'open' check(status in ('open','closed')),
 created_at timestamptz not null default now()
);
create table if not exists public.weekend_requests (
 id uuid primary key default gen_random_uuid(), invite_id uuid not null references public.weekend_invites(id) on delete cascade,
 requester_id uuid not null references auth.users(id) on delete cascade,
 message text not null default '' check(length(message)<=300), status text not null default 'pending' check(status in ('pending','accepted','declined','withdrawn')),
 created_at timestamptz not null default now(), unique(invite_id,requester_id)
);
create table if not exists public.weekend_messages (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.weekend_requests(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade, body text not null check(length(body) between 1 and 2000), created_at timestamptz not null default now()
);
alter table public.weekend_invites enable row level security;
alter table public.weekend_requests enable row level security;
alter table public.weekend_messages enable row level security;
create or replace function public.weekend_blocked(a uuid,b uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from public.user_blocks where (blocker=a and blocked=b) or (blocker=b and blocked=a)) $$;
create policy invites_read on public.weekend_invites for select to authenticated using(not public.weekend_blocked(auth.uid(),owner_id) and (status='open' or owner_id=auth.uid() or exists(select 1 from public.weekend_requests r where r.invite_id=weekend_invites.id and r.requester_id=auth.uid())));
create policy invites_insert on public.weekend_invites for insert to authenticated with check(owner_id=auth.uid() and exists(select 1 from public.saved_plans p where p.id=plan_id and p.user_id=auth.uid()));
create policy invites_update on public.weekend_invites for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy invites_delete on public.weekend_invites for delete to authenticated using(owner_id=auth.uid());
-- Security-definer helpers avoid recursive invite/request RLS evaluation.
create or replace function public.weekend_invite_owner(i uuid) returns uuid language sql stable security definer set search_path=public as $$ select owner_id from public.weekend_invites where id=i $$;
create policy requests_read on public.weekend_requests for select to authenticated using(requester_id=auth.uid() or public.weekend_invite_owner(invite_id)=auth.uid());
create policy requests_insert on public.weekend_requests for insert to authenticated with check(requester_id=auth.uid() and status='pending' and exists(select 1 from public.weekend_invites i where i.id=invite_id and i.status='open' and i.owner_id<>auth.uid() and not public.weekend_blocked(auth.uid(),i.owner_id)));
create or replace function public.respond_weekend_request(p_id uuid,p_status text) returns void language plpgsql security definer set search_path=public as $$
declare r public.weekend_requests; owner uuid;
begin
 select * into r from public.weekend_requests where id=p_id for update;
 owner:=public.weekend_invite_owner(r.invite_id);
 if auth.uid() is null or r.id is null then raise exception '请求无效'; end if;
 if p_status='withdrawn' and (auth.uid()=r.requester_id or auth.uid()=owner) then
  update public.weekend_requests set status='withdrawn' where id=p_id;
 elsif auth.uid()=owner and p_status in ('accepted','declined') and r.status='pending' then
  perform 1 from public.weekend_invites where id=r.invite_id for update;
  if p_status='accepted' and (public.weekend_blocked(r.requester_id,owner) or not exists(select 1 from public.weekend_invites where id=r.invite_id and status='open')) then raise exception '邀请已关闭或不可用'; end if;
  if p_status='accepted' and exists(select 1 from public.weekend_requests where invite_id=r.invite_id and status='accepted') then raise exception '已确认一位同行，请先取消原约定'; end if;
  update public.weekend_requests set status=p_status where id=p_id;
 else raise exception '无权操作'; end if;
end $$;
revoke all on function public.respond_weekend_request(uuid,text) from public;
grant execute on function public.respond_weekend_request(uuid,text) to authenticated;
create or replace function public.can_read_weekend_chat(rid uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.weekend_requests r join public.weekend_invites i on i.id=r.invite_id where r.id=rid and r.status='accepted' and not public.weekend_blocked(r.requester_id,i.owner_id) and auth.uid() in (r.requester_id,i.owner_id))
$$;
create policy messages_read on public.weekend_messages for select to authenticated using(public.can_read_weekend_chat(request_id));
create policy messages_insert on public.weekend_messages for insert to authenticated with check(sender_id=auth.uid() and public.can_read_weekend_chat(request_id));
create index if not exists weekend_messages_thread on public.weekend_messages(request_id,created_at);
create table if not exists public.member_entitlements(user_id uuid primary key references auth.users(id) on delete cascade, tier text not null default 'free', valid_until timestamptz, remaining integer not null default 0 check(remaining>=0));
alter table public.member_entitlements enable row level security;
create policy member_read on public.member_entitlements for select to authenticated using(user_id=auth.uid());

revoke all on function public.weekend_invite_owner(uuid), public.weekend_blocked(uuid,uuid), public.can_read_weekend_chat(uuid) from public;
grant execute on function public.weekend_invite_owner(uuid), public.weekend_blocked(uuid,uuid), public.can_read_weekend_chat(uuid) to authenticated;
