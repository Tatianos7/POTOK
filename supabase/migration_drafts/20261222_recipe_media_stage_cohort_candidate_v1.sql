-- DRAFT ONLY; do not install automatically. Depends on reviewed canonical
-- session/closure protection, live authenticated S3 route and client cutover.
-- Staging synthetic cohort only; full production closure/retirement fencing is separate.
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
 ) or potok_closure.private_media_stage_enrolled_v1(p_owner) is distinct from true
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

-- DRAFT ONLY: permanent Staging trial, explicitly enrolled synthetic owners.
-- Do not apply the original globally scoped policy draft concurrently.
-- Common wrappers must keep self_enrolled true even if its JWT/session is stale;
-- live_session is a separate predicate. False is the only legacy bypass.
-- Original recipe Storage policies are not changed or removed.
create policy recipe_stage_insert_fix_v1 on storage.objects
for insert to authenticated with check (
  bucket_id='recipe-photos'
  and (select potok_closure.private_media_stage_self_enrolled_v1()) is true
  and (select potok_closure.private_media_stage_live_session_v1()) is true
  and split_part(name,'/',2)=(select auth.uid())::text
  and storage.allow_only_operation('storage.object.upload')
  and exists(select 1 from public.recipes r
    where storage.objects.name='user/'||(select auth.uid())::text||'/recipes/'||r.id::text||'/cover.jpg' and r.user_id=(select auth.uid())));
create policy recipe_stage_update_fix_v1 on storage.objects
for update to authenticated using (
  bucket_id='recipe-photos'
  and (select potok_closure.private_media_stage_self_enrolled_v1()) is true
  and (select potok_closure.private_media_stage_live_session_v1()) is true
  and split_part(name,'/',2)=(select auth.uid())::text
  and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update'])
  and exists(select 1 from public.recipes r
    where storage.objects.name='user/'||(select auth.uid())::text||'/recipes/'||r.id::text||'/cover.jpg' and r.user_id=(select auth.uid())))
with check (
  bucket_id='recipe-photos'
  and (select potok_closure.private_media_stage_self_enrolled_v1()) is true
  and (select potok_closure.private_media_stage_live_session_v1()) is true
  and split_part(name,'/',2)=(select auth.uid())::text
  and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update'])
  and exists(select 1 from public.recipes r
    where storage.objects.name='user/'||(select auth.uid())::text||'/recipes/'||r.id::text||'/cover.jpg' and r.user_id=(select auth.uid())));
create policy recipe_stage_select_only_v1 on storage.objects as restrictive
for select to authenticated using (
  bucket_id is distinct from 'recipe-photos'
  or (select potok_closure.private_media_stage_self_enrolled_v1()) is false
  or ((select potok_closure.private_media_stage_live_session_v1()) is true and (
    (storage.allow_only_operation('storage.s3.object.get') and
      (owner is not null or owner_id is not null) and
      (owner is null or owner=(select auth.uid())) and
      (owner_id is null or owner_id=(select auth.uid())::text) and
      archived_at is null and is_delete_marker is not true and
      exists(select 1 from public.recipes r
        where r.id::text=split_part(storage.objects.name,'/',4)
          and r.user_id=(select auth.uid()) and r.image=storage.objects.name))
    or storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.delete_many']))));
create policy recipe_stage_insert_only_v1 on storage.objects as restrictive
for insert to authenticated with check (
  bucket_id is distinct from 'recipe-photos'
  or (select potok_closure.private_media_stage_self_enrolled_v1()) is false
  or ((select potok_closure.private_media_stage_live_session_v1()) is true and
    storage.allow_only_operation('storage.object.upload')
    and exists(select 1 from public.recipes r
      where storage.objects.name='user/'||(select auth.uid())::text||'/recipes/'||r.id::text||'/cover.jpg' and r.user_id=(select auth.uid()))));
create policy recipe_stage_update_only_v1 on storage.objects as restrictive
for update to authenticated using (
  bucket_id is distinct from 'recipe-photos'
  or (select potok_closure.private_media_stage_self_enrolled_v1()) is false
  or ((select potok_closure.private_media_stage_live_session_v1()) is true
    and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update'])
    and exists(select 1 from public.recipes r
      where storage.objects.name='user/'||(select auth.uid())::text||'/recipes/'||r.id::text||'/cover.jpg' and r.user_id=(select auth.uid()))))
with check (
  bucket_id is distinct from 'recipe-photos'
  or (select potok_closure.private_media_stage_self_enrolled_v1()) is false
  or ((select potok_closure.private_media_stage_live_session_v1()) is true
    and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update'])
    and exists(select 1 from public.recipes r
      where storage.objects.name='user/'||(select auth.uid())::text||'/recipes/'||r.id::text||'/cover.jpg' and r.user_id=(select auth.uid()))));
create policy recipe_stage_delete_only_v1 on storage.objects as restrictive
for delete to authenticated using (
  bucket_id is distinct from 'recipe-photos'
  or (select potok_closure.private_media_stage_self_enrolled_v1()) is false
  or ((select potok_closure.private_media_stage_live_session_v1()) is true
    and storage.allow_only_operation('storage.object.delete_many')));
-- Existing public owner guard already denies anon without auth.uid().
-- Do not add a blanket bucket restriction for noncohort accounts.
-- Prevent stale enrolled JWTs from reading/writing private references (including
-- legacy inline data) through ordinary PostgREST, not just Storage. New trial
-- image references can be empty or exact owner/recipe cover path, never inline.
create policy recipe_stage_row_live_v1 on public.recipes as restrictive
for all to authenticated
using ((select potok_closure.private_media_stage_self_enrolled_v1()) is false
  or (select potok_closure.private_media_stage_live_session_v1()) is true)
with check ((select potok_closure.private_media_stage_self_enrolled_v1()) is false
  or ((select potok_closure.private_media_stage_live_session_v1()) is true
    and (image is null or image='' or image='user/'||user_id::text||'/recipes/'||id::text||'/cover.jpg')));

-- Service-only metadata preflight for synthetic cohort. Does not read bytes,
-- mutate any row, reassign owners or claim anything about old signed URLs.
-- Execute under root's protected enrollment transaction before first sign-in;
-- readiness cannot itself serialize concurrent provider file operations.
create function potok_closure.private_media_stage_recipe_ready_v1(p_owner uuid)
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 select p_owner is not null and
 not exists(
   select 1 from public.recipes r
   where r.user_id=p_owner and r.image is not null and r.image<>'' and (
     r.image<>'user/'||p_owner::text||'/recipes/'||r.id::text||'/cover.jpg'
     or 1<>(select count(*) from storage.objects o where o.bucket_id='recipe-photos'
       and o.name=r.image and o.archived_at is null and o.is_delete_marker is not true)
   )
 ) and not exists(
   select 1 from storage.objects o
   where o.bucket_id='recipe-photos' and
     (split_part(o.name,'/',2)=p_owner::text or o.owner=p_owner or o.owner_id=p_owner::text)
   and (
     o.archived_at is not null or o.is_delete_marker is true or
     (o.owner is null and o.owner_id is null) or
     (o.owner is not null and o.owner<>p_owner) or
     (o.owner_id is not null and o.owner_id<>p_owner::text) or
     coalesce(o.version,'')='' or o.updated_at is null or
     case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,8}$'
       then (o.metadata->>'size')::integer not between 4 and 5242880 else true end or
     coalesce(trim(both '"' from o.metadata->>'eTag'),'') !~ '^[0-9a-fA-F]{32}(-[0-9]+)?$' or
     coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp') or
     not exists(select 1 from public.recipes r where r.user_id=p_owner and
       r.image=o.name and r.image='user/'||p_owner::text||'/recipes/'||r.id::text||'/cover.jpg')
   )
 );
$$;
revoke all on function potok_closure.private_media_stage_recipe_ready_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function potok_closure.private_media_stage_recipe_ready_v1(uuid) to service_role;
