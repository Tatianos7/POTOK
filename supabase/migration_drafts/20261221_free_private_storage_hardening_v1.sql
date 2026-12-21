-- Free security hardening: storage limits and recipe photo ownership.
-- Review/apply only with explicit environment-specific approval.
-- No data or object deletion, no modification of existing image references.
begin;

-- Add the existing production recipe-photo contract to environments where
-- the bucket / column is absent. Existing rows and files are untouched.
alter table public.recipes add column if not exists image text;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-photos', 'recipe-photos', false, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- The existing clients encode progress photos as resized JPEG, and exercise
-- media supports images and two video formats (up to 50 MiB).
update storage.buckets
set public = false, file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg']
where id = 'measurements-photos';
update storage.buckets
set public = false, file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime']
where id = 'user-exercise-media';

-- Fail rather than report success for a partially configured environment.
do $$
begin
  if (select count(*) from storage.buckets where id in
      ('measurements-photos','user-exercise-media','recipe-photos')) <> 3 then
    raise exception 'POTOK private media prerequisite buckets missing';
  end if;
end $$;

-- Existing permissive policies are replaced by strict same-owner paths.
-- The corresponding restrictive policy prevents another broad permissive
-- policy from accidentally authorizing access to recipe photo objects.
drop policy if exists recipe_photos_select_own on storage.objects;
drop policy if exists recipe_photos_insert_own on storage.objects;
drop policy if exists recipe_photos_update_own on storage.objects;
drop policy if exists recipe_photos_delete_own on storage.objects;
drop policy if exists potok_recipe_photo_owner_guard_v1 on storage.objects;
create policy potok_recipe_photo_owner_guard_v1
  on storage.objects as restrictive for all to public
  using (bucket_id <> 'recipe-photos' or (
    (select auth.uid()) is not null
    and name ~ ('^user/' || (select auth.uid())::text || '/recipes/[0-9a-f-]{36}/cover[.]jpg$')
  ))
  with check (bucket_id <> 'recipe-photos' or (
    (select auth.uid()) is not null
    and name ~ ('^user/' || (select auth.uid())::text || '/recipes/[0-9a-f-]{36}/cover[.]jpg$')
  ));
create policy recipe_photos_select_own on storage.objects
  for select to authenticated using (bucket_id = 'recipe-photos' and split_part(name,'/',2) = (select auth.uid())::text);
create policy recipe_photos_delete_own on storage.objects
  for delete to authenticated using (bucket_id = 'recipe-photos' and split_part(name,'/',2) = (select auth.uid())::text);
create policy recipe_photos_insert_own on storage.objects
  for insert to authenticated with check (
    bucket_id = 'recipe-photos' and split_part(name,'/',2) = (select auth.uid())::text
    and exists (select 1 from public.recipes r
      where r.id::text = split_part(name,'/',4) and r.user_id = (select auth.uid()))
  );
create policy recipe_photos_update_own on storage.objects
  for update to authenticated using (
    bucket_id = 'recipe-photos' and split_part(name,'/',2) = (select auth.uid())::text
  ) with check (
    bucket_id = 'recipe-photos' and split_part(name,'/',2) = (select auth.uid())::text
    and exists (select 1 from public.recipes r
      where r.id::text = split_part(name,'/',4) and r.user_id = (select auth.uid()))
  );

select pg_notify('pgrst','reload schema');
commit;
