-- Bounded keyset pages for both chat types, with existing RLS and explicit participant checks.
create index if not exists weekend_messages_page_idx on public.weekend_messages(request_id,created_at desc,id desc);
create index if not exists messages_page_idx on public.messages(match_id,created_at desc,id desc);
create or replace function public.rpc_chat_page(
 p_kind text, p_thread uuid, p_before timestamptz default null, p_before_id uuid default null,
 p_after timestamptz default null, p_after_id uuid default null, p_limit integer default 40
) returns jsonb language sql stable security invoker set search_path=public as $$
 with candidate as (
  select m.id,m.sender_id,m.body,m.created_at,m.match_id from public.messages m
  where p_kind='friend' and m.match_id=p_thread and auth.uid() is not null
   and exists(select 1 from public.matches mt where mt.id=p_thread and auth.uid() in (mt.user_a,mt.user_b) and coalesce(mt.friend_status,'accepted') not in ('pending','declined') and not public.weekend_blocked(mt.user_a,mt.user_b))
   and not exists(select 1 from public.match_user_settings st where st.match_id=p_thread and st.user_id=auth.uid() and m.created_at<=st.deleted_at)
  union all
  select m.id,m.sender_id,m.body,m.created_at,null::uuid from public.weekend_messages m
  where p_kind='weekend' and m.request_id=p_thread and public.can_read_weekend_chat(p_thread)
 ), page as (
  select * from candidate m
  where (p_before is null or (m.created_at,m.id)<(p_before,p_before_id))
    and (p_after is null or (m.created_at,m.id)>(p_after,p_after_id))
  order by case when p_after is not null then m.created_at end asc,
           case when p_after is not null then m.id end asc,
           case when p_after is null then m.created_at end desc,
           case when p_after is null then m.id end desc
  limit greatest(1,least(coalesce(p_limit,40),100))
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'match_id',coalesce(m.match_id,p_thread),'sender_id',m.sender_id,'body',m.body,'created_at',m.created_at,'sender_name',p.user_name,'sender_avatar',p.avatar_url) order by m.created_at,m.id),'[]'::jsonb)
 from page m left join public.profiles p on p.id=m.sender_id;
$$;
revoke all on function public.rpc_chat_page(text,uuid,timestamptz,uuid,timestamptz,uuid,integer) from public;
grant execute on function public.rpc_chat_page(text,uuid,timestamptz,uuid,timestamptz,uuid,integer) to authenticated;
-- Existing table policies remain authoritative for realtime subscriptions.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='weekend_messages') then
   alter publication supabase_realtime add table public.weekend_messages;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='messages') then
   alter publication supabase_realtime add table public.messages;
  end if;
 end if;
end $$;
notify pgrst,'reload schema';
