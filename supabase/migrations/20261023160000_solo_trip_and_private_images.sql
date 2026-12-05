-- 本迁移会撤销旧版图片公开访问；先部署并验证新版鉴权读取，再灰度启用。
begin;

create or replace function public.can_read_post_file(file_name text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select auth.uid() is not null and exists (
  select 1 from public.posts p
  where split_part(file_name,'/',1)=p.author_id::text and split_part(file_name,'/',2)=p.id::text
   and (p.author_id=auth.uid() or (
     p.visibility in ('public','profile') and not public.weekend_blocked(auth.uid(),p.author_id)
   ))
   and (p.author_id=auth.uid() or exists (
    select 1 from public.post_images i where i.post_id=p.id
     and (i.storage_path=file_name or replace(i.storage_path,'__full.jpg','__thumb.jpg')=file_name)
   ))
 );
$$;
revoke all on function public.can_read_post_file(text) from public;
grant execute on function public.can_read_post_file(text) to anon,authenticated;

create or replace function public.solo_storage_ready()
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select auth.uid() is not null and exists(select 1 from storage.buckets where id='post-images' and not public);
$$;
revoke all on function public.solo_storage_ready() from public;
grant execute on function public.solo_storage_ready() to authenticated;

update storage.buckets set public=false where id='post-images';
drop policy if exists post_images_storage_read on storage.objects;
create policy post_images_storage_read on storage.objects for select to authenticated
 using(bucket_id='post-images' and public.can_read_post_file(name));
-- 防止历史宽松 policy 以 OR 方式绕过图片权限。
drop policy if exists post_images_read_guard on storage.objects;
create policy post_images_read_guard on storage.objects as restrictive for select to public
 using(bucket_id<>'post-images' or (auth.uid() is not null and public.can_read_post_file(name)));

drop policy if exists post_images_path_guard on public.post_images;
create policy post_images_path_guard on public.post_images as restrictive for insert to authenticated
 with check(exists(select 1 from public.posts p where p.id=post_id and p.author_id=auth.uid()
 and split_part(storage_path,'/',1)=auth.uid()::text and split_part(storage_path,'/',2)=p.id::text));

-- 保存 JSON 和地点表在同一事务中完成，保留已有地点 ID，不产生定位打卡。
create or replace function public.sync_weekend_locations()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare item jsonb; ordinal integer:=0; existing_id uuid; ids text[]:='{}';
begin
 if new.weekend is null or new.weekend->'places' is not distinct from old.weekend->'places' then return new; end if;
 if jsonb_typeof(new.weekend->'places')<>'array' or jsonb_array_length(new.weekend->'places') not between 1 and 40 then raise exception '行程地点数量无效'; end if;
 for item in select * from jsonb_array_elements(new.weekend->'places') loop
  if coalesce(item->>'id','')='' or item->>'id'=any(ids) or (item->>'lat')::numeric not between -90 and 90 or (item->>'lng')::numeric not between -180 and 180 or item->>'lat' is null or item->>'lng' is null then raise exception '行程地点无效'; end if;
  ids:=array_append(ids,item->>'id');
  select id into existing_id from public.plan_locations where plan_id=new.id and amap_poi_id=item->>'id' limit 1;
  if existing_id is null then
   insert into public.plan_locations(plan_id,name,address,lat,lng,sort_order,amap_poi_id)
    values(new.id,left(item->>'name',200),left(coalesce(item->>'address',''),500),(item->>'lat')::double precision,(item->>'lng')::double precision,ordinal,item->>'id');
  else
   update public.plan_locations set name=left(item->>'name',200),address=left(coalesce(item->>'address',''),500),lat=(item->>'lat')::double precision,lng=(item->>'lng')::double precision,sort_order=ordinal where id=existing_id;
  end if;
  ordinal:=ordinal+1; existing_id:=null;
 end loop;
 delete from public.plan_locations where plan_id=new.id and not (amap_poi_id=any(ids));
 return new;
end $$;
drop trigger if exists sync_weekend_locations on public.saved_plans;
create trigger sync_weekend_locations after update of weekend on public.saved_plans for each row execute function public.sync_weekend_locations();
notify pgrst,'reload schema';
commit;
