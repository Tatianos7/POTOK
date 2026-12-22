-- DRAFT ONLY. Requires client migration, provider integration, CDN purge or
-- verified expiration of old access, legacy asset reconciliation and separate
-- deployment approval. The service-only resolver never exposes a public URL.
-- It deliberately does not enable any policy or runtime route by itself.
create function public.measurement_private_media_read_grant_v1(
 p_owner uuid,p_session uuid,p_exp bigint,p_asset uuid,p_variant text
) returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare a public.measurement_photo_assets%rowtype;
 o storage.objects%rowtype; target text; expected_prefix text; target_slot text;
begin
 if not potok_closure.private_media_stage_enrolled_v1(p_owner) or current_setting('transaction_isolation')<>'read committed'
   or p_owner is null or p_session is null or p_asset is null or p_exp is null
   or p_exp<=extract(epoch from clock_timestamp())
   or p_variant is null or p_variant not in ('original','thumbnail') then return null; end if;
 if not exists(
   select 1 from auth.users u join auth.sessions s on s.user_id=u.id and s.id=p_session
   join potok_closure.accounts_v1 c on c.account_id=u.id
   where u.id=p_owner and not u.is_anonymous and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=clock_timestamp())
    and (s.not_after is null or s.not_after>clock_timestamp()) and c.state='ACTIVE'
 ) then return null; end if;
 select * into a from public.measurement_photo_assets where id=p_asset and user_id=p_owner;
 if not found or a.day is null or a.slot is null or a.slot !~ '^(main|extra)_[1-3]$' then return null; end if;
 target:=case when p_variant='thumbnail' then a.thumb_path else a.storage_path end;
 target_slot:=case when p_variant='thumbnail' then 'thumb_'||a.slot else a.slot end;
 expected_prefix:='user/'||p_owner::text||'/measurements/'||to_char(a.day,'YYYY-MM-DD')||'/';
 if target is null or not (
    target=expected_prefix||target_slot||'.jpg' or
    target ~ ('^'||expected_prefix||'v2/'||target_slot||'_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$')
 ) then return null; end if;
 if exists(select 1 from public.measurement_photo_retirements where user_id=p_owner and object_path=target) then return null; end if;
 select * into o from storage.objects where bucket_id='measurements-photos' and name=target and archived_at is null and is_delete_marker is not true;
 if not found or o.version is null or o.updated_at is null
    or (o.owner is null and o.owner_id is null)
    or (o.owner is not null and o.owner<>p_owner)
    or (o.owner_id is not null and o.owner_id<>p_owner::text)
    or coalesce(o.metadata->>'size','') !~ '^[0-9]{1,8}$'
    or coalesce(trim(both '"' from o.metadata->>'eTag'),'') !~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
    or o.metadata->>'mimetype' is distinct from 'image/jpeg' then return null; end if;
 if (o.metadata->>'size')::integer not between 4 and 10485760 then return null; end if;
 return jsonb_build_object('bucket','measurements-photos','path',target,'objectId',o.id,
   'version',o.version,'updatedAt',o.updated_at,'bytes',(o.metadata->>'size')::integer,
   'etag',trim(both '"' from o.metadata->>'eTag'));
end $$;
revoke all on function public.measurement_private_media_read_grant_v1(uuid,uuid,bigint,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.measurement_private_media_read_grant_v1(uuid,uuid,bigint,uuid,text) to service_role;

-- An S3 read can only retrieve a currently referenced non-retired owned asset.
-- Upload verification and queue deletion keep the provider-specific SELECT
-- operations they need. Do not allow arbitrary direct REST download or signing.
create policy measurement_gateway_select_only_v1 on storage.objects as restrictive
for select to authenticated using (case when bucket_id='measurements-photos' and (select potok_closure.private_media_stage_self_enrolled_v1()) then
 (select potok_closure.private_media_stage_live_session_v1()) and
 (storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.delete_many',
       'storage.object.list','storage.object.list_v2','object.get_authenticated_info'])
  or (storage.allow_only_operation('storage.s3.object.get')
    and archived_at is null and is_delete_marker is not true
    and (objects.owner is not null or objects.owner_id is not null)
    and (objects.owner is null or objects.owner=auth.uid())
    and (objects.owner_id is null or objects.owner_id=auth.uid()::text)
    and exists(select 1 from public.measurement_photo_assets a where a.user_id=auth.uid()
        and (a.storage_path=objects.name or a.thumb_path=objects.name))
    and not exists(select 1 from public.measurement_photo_retirements q
        where q.user_id=auth.uid() and q.object_path=objects.name)))
 else true end);
create policy measurement_gateway_insert_only_v1 on storage.objects as restrictive
for insert to authenticated with check (case when bucket_id='measurements-photos' and (select potok_closure.private_media_stage_self_enrolled_v1()) then
 (select potok_closure.private_media_stage_live_session_v1()) and storage.allow_only_operation('storage.object.upload') else true end);
create policy measurement_gateway_update_only_v1 on storage.objects as restrictive
for update to authenticated using (case when bucket_id='measurements-photos' and (select potok_closure.private_media_stage_self_enrolled_v1()) then
 (select potok_closure.private_media_stage_live_session_v1()) and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update']) else true end)
with check (case when bucket_id='measurements-photos' and (select potok_closure.private_media_stage_self_enrolled_v1()) then
 (select potok_closure.private_media_stage_live_session_v1()) and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update']) else true end);
create policy measurement_gateway_delete_only_v1 on storage.objects as restrictive
for delete to authenticated using (case when bucket_id='measurements-photos' and (select potok_closure.private_media_stage_self_enrolled_v1()) then
 (select potok_closure.private_media_stage_live_session_v1()) and storage.allow_only_operation('storage.object.delete_many') else true end);

-- Enrolled metadata is fenced even for current legacy inline tables.
-- On other accounts, existing policies continue to operate exactly as before.
-- A no-op legacy replace still advances the album revision via SECURITY DEFINER.
create policy measurement_photo_album_revisions_stage_media_cohort_v1 on public.measurement_photo_album_revisions as restrictive for all to authenticated using ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1()))) with check ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1())));
create policy measurement_photo_assets_stage_media_cohort_v1 on public.measurement_photo_assets as restrictive for all to authenticated using ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1()))) with check ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1())));
create policy measurement_photo_deletions_stage_media_cohort_v1 on public.measurement_photo_deletions as restrictive for all to authenticated using ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1()))) with check ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1())));
create policy measurement_photo_retirements_stage_media_cohort_v1 on public.measurement_photo_retirements as restrictive for all to authenticated using ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1()))) with check ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1())));
create policy measurement_photo_history_stage_media_cohort_v1 on public.measurement_photo_history as restrictive for all to authenticated using ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1()))) with check ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or ((select potok_closure.private_media_stage_live_session_v1()) and potok_closure.private_media_stage_inline_empty_v1(photos) and potok_closure.private_media_stage_inline_empty_v1(additional_photos))));
create policy measurement_history_stage_media_cohort_v1 on public.measurement_history as restrictive for all to authenticated using ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1()))) with check ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or ((select potok_closure.private_media_stage_live_session_v1()) and potok_closure.private_media_stage_inline_empty_v1(photos) and potok_closure.private_media_stage_inline_empty_v1(additional_photos))));
create policy user_measurements_stage_media_cohort_v1 on public.user_measurements as restrictive for all to authenticated using ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or (select potok_closure.private_media_stage_live_session_v1()))) with check ((not (select potok_closure.private_media_stage_self_enrolled_v1()) or ((select potok_closure.private_media_stage_live_session_v1()) and potok_closure.private_media_stage_inline_empty_v1(photos) and potok_closure.private_media_stage_inline_empty_v1(additional_photos))));

-- The existing replace/retire RPCs are SECURITY DEFINER and may bypass RLS.
-- For enrolled users, guard actual affected rows at write time too, including
-- direct calls from old clients with revoked JWTs. Other accounts unchanged.
create function potok_closure.private_media_stage_measurement_write_guard_v1()
returns trigger language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid; b uuid; claims jsonb:=auth.jwt(); r text:=claims->>'role'; j jsonb;
begin
 if tg_op<>'INSERT' then a:=old.user_id; end if;
 if tg_op<>'DELETE' then b:=new.user_id; end if;
 if not(potok_closure.private_media_stage_enrolled_v1(a) or potok_closure.private_media_stage_enrolled_v1(b)) then
   if tg_op='DELETE' then return old; else return new; end if;
 end if;
 if r='authenticated' then
   if auth.uid() is null or (a is not null and a<>auth.uid()) or (b is not null and b<>auth.uid())
   or not potok_closure.private_media_stage_live_session_v1()
   then raise exception using errcode='42501',message='STAGE_MEDIA_SESSION_REQUIRED'; end if;
 elsif r is not null and r<>'service_role' then
   raise exception using errcode='42501',message='STAGE_MEDIA_SESSION_REQUIRED';
 end if;
 if tg_op<>'DELETE' and tg_table_name in ('measurement_photo_history','measurement_history','user_measurements') then
   j:=to_jsonb(new);
   if not(potok_closure.private_media_stage_inline_empty_v1(j->'photos') and potok_closure.private_media_stage_inline_empty_v1(j->'additional_photos'))
   then raise exception using errcode='42501',message='STAGE_MEDIA_INLINE_WRITE_DENIED'; end if;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end $$;
revoke all on function potok_closure.private_media_stage_measurement_write_guard_v1() from public,anon,authenticated,service_role;
create trigger stage_media_cohort_album_revision_v1 before insert or update or delete on public.measurement_photo_album_revisions for each row execute function potok_closure.private_media_stage_measurement_write_guard_v1();
create trigger stage_media_cohort_measurement_assets_v1 before insert or update or delete on public.measurement_photo_assets for each row execute function potok_closure.private_media_stage_measurement_write_guard_v1();
create trigger stage_media_cohort_measurement_deletions_v1 before insert or update or delete on public.measurement_photo_deletions for each row execute function potok_closure.private_media_stage_measurement_write_guard_v1();
create trigger stage_media_cohort_measurement_retirements_v1 before insert or update or delete on public.measurement_photo_retirements for each row execute function potok_closure.private_media_stage_measurement_write_guard_v1();
create trigger stage_media_cohort_photo_history_v1 before insert or update or delete on public.measurement_photo_history for each row execute function potok_closure.private_media_stage_measurement_write_guard_v1();
create trigger stage_media_cohort_measurement_history_v1 before insert or update or delete on public.measurement_history for each row execute function potok_closure.private_media_stage_measurement_write_guard_v1();
create trigger stage_media_cohort_current_measurements_v1 before insert or update or delete on public.user_measurements for each row execute function potok_closure.private_media_stage_measurement_write_guard_v1();

-- No existing bytes are touched. Accept the exact legacy fixed filename and
-- immutable v2 path, both original and thumbnail. Reject missing or ambiguous
-- objects, orphaned fixture files and any pending retirement before enrolling.
create function potok_closure.private_media_stage_measurement_ready_v1(p_owner uuid)
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 with refs as (
  select a.id,a.day,a.slot,a.storage_path target,a.slot target_slot from public.measurement_photo_assets a where a.user_id=p_owner
  union all
  select a.id,a.day,a.slot,a.thumb_path,'thumb_'||a.slot from public.measurement_photo_assets a where a.user_id=p_owner and a.thumb_path is not null
 ), verified as (
  select r.target from refs r join storage.objects o on o.bucket_id='measurements-photos' and o.name=r.target
  where r.day is not null and r.slot ~ '^(main|extra)_[1-3]$'
  and (r.target='user/'||p_owner::text||'/measurements/'||to_char(r.day,'YYYY-MM-DD')||'/'||r.target_slot||'.jpg'
   or r.target ~ ('^user/'||p_owner::text||'/measurements/'||to_char(r.day,'YYYY-MM-DD')||'/v2/'||r.target_slot||'_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$'))
  and o.archived_at is null and o.is_delete_marker is not true and o.version is not null and o.updated_at is not null
  and (o.owner is not null or o.owner_id is not null) and (o.owner is null or o.owner=p_owner)
  and (o.owner_id is null or o.owner_id=p_owner::text)
  and o.metadata->>'mimetype'='image/jpeg' and coalesce(trim(both '"' from o.metadata->>'eTag'),'') ~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
  and case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,8}$' then (o.metadata->>'size')::integer between 4 and 10485760 else false end
 )
 select p_owner is not null
 and (select count(*) from refs)=(select count(*) from verified)
 and (select count(*) from refs)=(select count(distinct target) from refs)
 and not exists(select 1 from public.measurement_photo_retirements q where q.user_id=p_owner)
 and not exists(select 1 from storage.objects o where o.bucket_id='measurements-photos'
    and (o.name like 'user/'||p_owner::text||'/%' or o.owner=p_owner or o.owner_id=p_owner::text)
    and not exists(select 1 from refs r where r.target=o.name))
$$;
revoke all on function potok_closure.private_media_stage_measurement_ready_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function potok_closure.private_media_stage_measurement_ready_v1(uuid) to service_role;
