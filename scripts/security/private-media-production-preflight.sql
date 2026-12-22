-- Read-only aggregate inventory. No names, owner IDs, object paths, images, hashes of
-- private image bytes, or exact dates leave the database. Do not use this output
-- as per-owner migration authorization or as proof of bytes/backup.
with sources as (
 select 'user_measurements' as src,user_id,null::date as photo_day,null::text as legacy_date,photos,additional_photos from public.user_measurements union all
 select 'measurement_history',user_id,day,date,photos,additional_photos from public.measurement_history union all
 select 'measurement_photo_history',user_id,day,date,photos,additional_photos from public.measurement_photo_history
), cols as (
 select src,user_id,photo_day,legacy_date,kind,val from sources cross join lateral (values('main',photos),('extra',additional_photos)) c(kind,val)
), slots as (
 select src,user_id,photo_day,legacy_date,kind,ord,v from cols
 cross join lateral jsonb_array_elements(case when jsonb_typeof(val)='array' then val else '[]'::jsonb end) with ordinality j(v,ord)
 where v is distinct from '""'::jsonb
), classified as (
 select *,case when jsonb_typeof(v)='string' and (v#>>'{}') ~* '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$' then lower(split_part(split_part(v#>>'{}',';',1),'/',2)) else 'unknown' end format
 from slots
), refs as (
 select 'measurements-photos' bucket,user_id owner,storage_path path from public.measurement_photo_assets where storage_path is not null union all
 select 'measurements-photos',user_id,thumb_path from public.measurement_photo_assets where thumb_path is not null union all
 select 'recipe-photos',user_id,image from public.recipes where image is not null and image<>'' and image not like 'data:%' union all
 select 'user-exercise-media',user_id,file_path from public.user_exercise_media
), objects as (
 select bucket_id,name,coalesce(owner_id,owner::text) own,owner,owner_id from storage.objects
 where bucket_id in ('measurements-photos','recipe-photos','user-exercise-media') and archived_at is null and is_delete_marker is not true
), orphans as (
 select o.* from objects o where not exists(select 1 from refs r where r.bucket=o.bucket_id and r.path=o.name)
), matched as (
 select r.*,o.name,o.own,o.owner as object_owner,o.owner_id as object_owner_id from refs r left join objects o on o.bucket_id=r.bucket and o.name=r.path
)
select
 (select count(*) from cols where val is not null and val<>'null'::jsonb and jsonb_typeof(val)<>'array') invalid_columns,
 (select count(*) from classified) total_legacy_slots,
 (select count(distinct user_id) from classified) legacy_owners,
 (select count(*) from (select distinct user_id,kind,ord,v from classified) u) distinct_owner_slot_values,
 (select json_agg(a) from (select src,format,count(*) n,count(*) filter(where photo_day is null) null_days,count(*) filter(where legacy_date~'^\d{2}\.\d{2}\.\d{4}$') ru_date_shape from classified group by src,format order by src,format) a) legacy_shapes,
 (select count(*) from classified c where c.src='user_measurements' and exists(select 1 from classified h where h.user_id=c.user_id and h.src<>'user_measurements' and h.kind=c.kind and h.ord=c.ord and h.v=c.v and (h.photo_day is not null or h.legacy_date~'^\d{4}-\d{2}-\d{2}$' or h.legacy_date~'^\d{2}\.\d{2}\.\d{4}$'))) current_matches_history_date_shape,
 (select json_agg(a) from (select bucket,count(*) refs,count(*) filter(where name is null) missing,count(*) filter(where name is not null and (own is distinct from owner::text or (object_owner is not null and object_owner<>owner) or (object_owner_id is not null and object_owner_id<>owner::text))) owner_mismatch from matched group by bucket order by bucket) a) reference_summary,
 (select json_agg(a) from(select bucket_id,count(*) files,count(distinct own) verified_claims,count(*) filter(where owner is null and owner_id is null) owner_missing from orphans group by bucket_id order by bucket_id)a) orphan_summary,
 (select count(*) from public.user_exercise_media where workout_entry_id is null) no_workout_entry,
 (select count(*) from public.measurement_photo_assets where storage_path like '%/v2/%') v2_measurement_rows,
 (select count(*) from public.measurement_photo_assets) measurement_rows,
 (select count(*) from public.recipes where image like 'data:%') inline_recipes,
 (select to_regclass('potok_closure.accounts_v1') is not null) canonical_account_state_installed;
