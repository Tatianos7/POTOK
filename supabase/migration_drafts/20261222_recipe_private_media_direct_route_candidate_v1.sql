-- DRAFT ONLY. Requires private_storage_closure_session_candidate_v1, exact
-- provider operation readback, compatible client and approved cutover.
-- Existing Staging INSERT and UPDATE predicates incorrectly bind r.name;
-- qualify storage.objects.name, preserve own recipe requirement and upsert.
alter policy recipe_photos_insert_own on storage.objects with check (
  bucket_id='recipe-photos' and split_part(name,'/',2)=(select auth.uid())::text
  and exists(select 1 from public.recipes r where r.id::text=split_part(storage.objects.name,'/',4)
     and r.user_id=(select auth.uid())));
alter policy recipe_photos_update_own on storage.objects with check (
  bucket_id='recipe-photos' and split_part(name,'/',2)=(select auth.uid())::text
  and exists(select 1 from public.recipes r where r.id::text=split_part(storage.objects.name,'/',4)
     and r.user_id=(select auth.uid())));
-- Do not allow direct HTTP download, sign, transform, copy, move or unknown
-- operations. S3 GET is independently matched to a current own recipe and
-- verified owner metadata; upload/update/remove still require existing RLS.
create policy recipe_gateway_select_only_v1 on storage.objects as restrictive
for select to authenticated using (bucket_id<>'recipe-photos' or (
  (storage.allow_only_operation('storage.s3.object.get') and
     (owner is not null or owner_id is not null) and
     (owner is null or owner=(select auth.uid())) and
     (owner_id is null or owner_id=(select auth.uid())::text) and
     archived_at is null and is_delete_marker is not true and
     exists(select 1 from public.recipes r where r.id::text=split_part(storage.objects.name,'/',4)
       and r.user_id=(select auth.uid()) and r.image=storage.objects.name))
  or storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update',
                                      'storage.object.delete_many'])));
create policy recipe_gateway_insert_only_v1 on storage.objects as restrictive
for insert to authenticated with check (bucket_id<>'recipe-photos' or storage.allow_only_operation('storage.object.upload'));
create policy recipe_gateway_update_only_v1 on storage.objects as restrictive
for update to authenticated using (bucket_id<>'recipe-photos' or storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update']))
with check (bucket_id<>'recipe-photos' or storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update']));
create policy recipe_gateway_delete_only_v1 on storage.objects as restrictive
for delete to authenticated using (bucket_id<>'recipe-photos' or storage.allow_only_operation('storage.object.delete_many'));
create policy recipe_gateway_anon_deny_v1 on storage.objects as restrictive
for all to anon using (bucket_id<>'recipe-photos') with check (bucket_id<>'recipe-photos');
