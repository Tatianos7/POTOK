-- DRAFT ONLY. Apply separately from read-grant creation, only after the new
-- client and Edge route are verified, legacy records reconciled and old URL
-- caches expired or invalidated. Not a complete account retirement fence.
-- Existing owner/immutable/retirement policies remain unchanged.
create function potok_closure.measurement_media_live_session_v1()
returns boolean language plpgsql stable security definer set search_path='pg_catalog' as $$
declare a uuid:=auth.uid(); claims jsonb:=auth.jwt(); sid uuid; now_at timestamptz:=statement_timestamp();
begin
 if current_setting('transaction_isolation')<>'read committed' or a is null
 or claims->>'role' is distinct from 'authenticated' or claims->>'sub' is distinct from a::text
 or coalesce(claims->>'session_id','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' then return false; end if;
 sid:=(claims->>'session_id')::uuid;
 if (claims->>'exp')::numeric<=extract(epoch from now_at) then return false; end if;
 return exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id and s.id=sid
 join potok_closure.accounts_v1 c on c.account_id=u.id
 where u.id=a and u.is_anonymous is false and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now_at)
 and (s.not_after is null or s.not_after>now_at) and c.state='ACTIVE');
end $$;
revoke all on function potok_closure.measurement_media_live_session_v1() from public,anon,authenticated,service_role;
grant execute on function potok_closure.measurement_media_live_session_v1() to authenticated;

-- An S3 read can only retrieve a currently referenced non-retired owned asset.
-- Upload verification and queue deletion keep the provider-specific SELECT
-- operations they need. Do not allow arbitrary direct REST download or signing.
create policy measurement_gateway_select_only_v1 on storage.objects as restrictive
for select to authenticated using (case when bucket_id='measurements-photos' then
 (select potok_closure.measurement_media_live_session_v1()) and
 (storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.delete_many',
       'storage.object.list','storage.object.list_v2','object.get_authenticated_info'])
  or (storage.allow_only_operation('storage.s3.object.get')
    and (objects.owner is not null or objects.owner_id is not null)
    and (objects.owner is null or objects.owner=auth.uid())
    and (objects.owner_id is null or objects.owner_id=auth.uid()::text)
    and exists(select 1 from public.measurement_photo_assets a where a.user_id=auth.uid()
        and (a.storage_path=objects.name or a.thumb_path=objects.name))
    and not exists(select 1 from public.measurement_photo_retirements q
        where q.user_id=auth.uid() and q.object_path=objects.name)))
 else true end);
create policy measurement_gateway_insert_only_v1 on storage.objects as restrictive
for insert to authenticated with check (case when bucket_id='measurements-photos' then
 (select potok_closure.measurement_media_live_session_v1()) and storage.allow_only_operation('storage.object.upload') else true end);
create policy measurement_gateway_update_only_v1 on storage.objects as restrictive
for update to authenticated using (case when bucket_id='measurements-photos' then
 (select potok_closure.measurement_media_live_session_v1()) and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update']) else true end)
with check (case when bucket_id='measurements-photos' then
 (select potok_closure.measurement_media_live_session_v1()) and storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update']) else true end);
create policy measurement_gateway_delete_only_v1 on storage.objects as restrictive
for delete to authenticated using (case when bucket_id='measurements-photos' then
 (select potok_closure.measurement_media_live_session_v1()) and storage.allow_only_operation('storage.object.delete_many') else true end);
create policy measurement_gateway_anon_deny_v1 on storage.objects as restrictive
for all to anon using (bucket_id<>'measurements-photos') with check (bucket_id<>'measurements-photos');

-- Legacy photo history can contain the actual photo as inline data, not just
-- metadata. Make its original owner RLS require the same live session.
create policy measurement_media_asset_live_session_v1 on public.measurement_photo_assets as restrictive
for all to authenticated using ((select potok_closure.measurement_media_live_session_v1()))
with check ((select potok_closure.measurement_media_live_session_v1()));
create policy measurement_media_history_live_session_v1 on public.measurement_photo_history as restrictive
for all to authenticated using ((select potok_closure.measurement_media_live_session_v1()))
with check ((select potok_closure.measurement_media_live_session_v1()));
