-- DRAFT ONLY; do not install automatically. Depends on reviewed canonical
-- session/closure protection, live authenticated S3 route and client cutover.
-- Revalidate exact policy definitions, old signed/REST URL expiration or purge,
-- existing image metadata/current paths and APK behavior before activation.
create function public.recipe_private_media_read_grant_v1(
 p_owner uuid,p_session uuid,p_exp bigint,p_recipe uuid
) returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare o storage.objects%rowtype; target text;
begin
 if current_setting('transaction_isolation')<>'read committed' or
    p_owner is null or p_session is null or p_recipe is null or p_exp is null or
    p_exp<=extract(epoch from clock_timestamp()) then return null; end if;
 if not exists(
   select 1 from auth.users u join auth.sessions s on s.user_id=u.id and s.id=p_session
   join potok_closure.accounts_v1 c on c.account_id=u.id
   where u.id=p_owner and u.is_anonymous is false and u.deleted_at is null
   and (u.banned_until is null or u.banned_until<=clock_timestamp())
   and (s.not_after is null or s.not_after>clock_timestamp()) and c.state='ACTIVE'
 ) or exists(select 1 from potok_closure.retirement_fences_v1 f where f.account_id=p_owner)
 then return null; end if;
 target:='user/'||p_owner::text||'/recipes/'||p_recipe::text||'/cover.jpg';
 if not exists(select 1 from public.recipes r where r.id=p_recipe and r.user_id=p_owner
   and r.image=target) then return null; end if;
 select * into o from storage.objects where bucket_id='recipe-photos' and name=target
   and archived_at is null and is_delete_marker is not true;
 if not found or o.version is null or o.updated_at is null
    or (o.owner is null and o.owner_id is null)
    or (o.owner is not null and o.owner<>p_owner)
    or (o.owner_id is not null and o.owner_id<>p_owner::text)
    or coalesce(o.metadata->>'size','') !~ '^[0-9]{1,8}$'
    or coalesce(trim(both '"' from o.metadata->>'eTag'),'') !~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
    or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp')
 then return null; end if;
 if (o.metadata->>'size')::integer not between 4 and 5242880 then return null; end if;
 return jsonb_build_object('bucket','recipe-photos','path',target,'objectId',o.id,
   'version',o.version,'updatedAt',o.updated_at,'bytes',(o.metadata->>'size')::integer,
   'etag',trim(both '"' from o.metadata->>'eTag'),'mime',o.metadata->>'mimetype');
end $$;
revoke all on function public.recipe_private_media_read_grant_v1(uuid,uuid,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.recipe_private_media_read_grant_v1(uuid,uuid,bigint,uuid) to service_role;
