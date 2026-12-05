-- Realtime and direct table requests must apply the same relation checks as paginated reads.
create or replace function public.can_read_friend_chat(mid uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.matches m where m.id=mid and auth.uid() in (m.user_a,m.user_b)
  and coalesce(m.friend_status,'accepted') not in ('pending','declined')
  and not public.weekend_blocked(m.user_a,m.user_b));
$$;
revoke all on function public.can_read_friend_chat(uuid) from public;
grant execute on function public.can_read_friend_chat(uuid) to authenticated;
drop policy if exists messages_relation_read on public.messages;
create policy messages_relation_read on public.messages as restrictive for select to authenticated
 using(public.can_read_friend_chat(match_id));
drop policy if exists messages_relation_insert on public.messages;
create policy messages_relation_insert on public.messages as restrictive for insert to authenticated
 with check(sender_id=auth.uid() and public.can_read_friend_chat(match_id));
notify pgrst,'reload schema';
