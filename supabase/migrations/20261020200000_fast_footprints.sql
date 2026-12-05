-- One authenticated round trip per feed page; retain existing table RLS.
create index if not exists posts_feed_page_idx on public.posts(visibility, created_at desc, id desc);
create index if not exists posts_author_page_idx on public.posts(author_id, created_at desc, id desc);
create or replace function public.rpc_footprints_page(
 p_mode text default 'feed', p_target uuid default null,
 p_before timestamptz default null, p_before_id uuid default null,
 p_limit integer default 20
) returns jsonb language sql stable security invoker set search_path=public as $$
 with page as (
  select p.* from public.posts p
  where auth.uid() is not null
   and (case when p_mode='mine' then p.author_id=auth.uid()
        when p_mode='user' then p.author_id=p_target and (p_target=auth.uid() or p.visibility in ('public','profile'))
        else p.visibility='public' end)
   and (p.author_id=auth.uid() or not public.weekend_blocked(auth.uid(),p.author_id))
   and (p_before is null or (p.created_at,p.id)<(p_before,p_before_id))
  order by p.created_at desc,p.id desc limit greatest(1,least(coalesce(p_limit,20),80))
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',p.id,'author_id',p.author_id,'body',p.body,'visibility',p.visibility,'created_at',p.created_at,
  'author_name',a.user_name,'author_avatar_url',a.avatar_url,'author_bio',a.bio,
  'author_visibility',coalesce(a.visibility,'public'),
  'image_paths',(select coalesce(jsonb_agg(i.storage_path order by i.sort_order),'[]'::jsonb) from public.post_images i where i.post_id=p.id),
  'likeCount',(select count(*) from public.post_likes l where l.post_id=p.id),
  'likedByMe',exists(select 1 from public.post_likes l where l.post_id=p.id and l.user_id=auth.uid()),
  'comments',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'user_id',c.user_id,'author_name',cp.user_name,'body',c.body,'created_at',c.created_at) order by c.created_at),'[]'::jsonb)
     from public.post_comments c left join public.profiles cp on cp.id=c.user_id where c.post_id=p.id)
 ) order by p.created_at desc,p.id desc),'[]'::jsonb)
 from page p left join public.profiles a on a.id=p.author_id;
$$;
revoke all on function public.rpc_footprints_page(text,uuid,timestamptz,uuid,integer) from public;
grant execute on function public.rpc_footprints_page(text,uuid,timestamptz,uuid,integer) to authenticated;
