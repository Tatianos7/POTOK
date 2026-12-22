-- DRAFT ONLY: permanent STAGING SYNTHETIC COHORT TRIAL, not a production migration.
-- Depends on the separately reviewed common private-media Stage enrollment helper.
-- This resolver is the scoped alternative to the older all-owner candidate;
-- do NOT install both. No enrollment or data updates occur in this file.
create function public.exercise_private_media_read_grant_v1(
 p_owner uuid,p_session uuid,p_exp bigint,p_media uuid
) returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare m public.user_exercise_media%rowtype;
 o storage.objects%rowtype; mime text; sz integer;
begin
 if current_setting('transaction_isolation')<>'read committed' or p_owner is null
 or p_session is null or p_media is null or p_exp is null
 or p_exp<=extract(epoch from clock_timestamp()) then return null; end if;
 if not coalesce(potok_closure.private_media_stage_enrolled_v1(p_owner),false) then return null; end if;
 if not exists(
   select 1 from auth.users u join auth.sessions s on s.user_id=u.id and s.id=p_session
   join potok_closure.accounts_v1 c on c.account_id=u.id
   where u.id=p_owner and not u.is_anonymous and u.deleted_at is null
     and (u.banned_until is null or u.banned_until<=clock_timestamp())
     and (s.not_after is null or s.not_after>clock_timestamp()) and c.state='ACTIVE'
 ) then return null; end if;
 select * into m from public.user_exercise_media where id=p_media and user_id=p_owner;
 if not found or m.file_type not in ('image','video') or m.file_path !~
 ('^'||p_owner::text||'/'||m.exercise_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|mp4|mov)$')
 then return null; end if;
 select * into o from storage.objects where bucket_id='user-exercise-media' and name=m.file_path and archived_at is null and is_delete_marker is not true;
 if not found or o.version is null or o.updated_at is null
 or (o.owner is null and o.owner_id is null)
 or (o.owner is not null and o.owner<>p_owner)
 or (o.owner_id is not null and o.owner_id<>p_owner::text)
 or coalesce(o.metadata->>'size','') !~ '^[0-9]{1,8}$'
 or coalesce(trim(both '"' from o.metadata->>'eTag'),'') !~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
 then return null; end if;
 mime:=o.metadata->>'mimetype'; sz:=(o.metadata->>'size')::integer;
 if mime is null or not (
    m.file_type='image' and sz between 4 and 10485760 and
      ((mime='image/jpeg' and m.file_path ~ '[.](jpg|jpeg)$') or
       (mime='image/png' and m.file_path ~ '[.]png$') or
       (mime='image/webp' and m.file_path ~ '[.]webp$'))
    or m.file_type='video' and sz between 4 and 52428800 and
      ((mime='video/mp4' and m.file_path ~ '[.]mp4$') or
       (mime='video/quicktime' and m.file_path ~ '[.]mov$'))
 ) then return null; end if;
 return jsonb_build_object('bucket','user-exercise-media','path',m.file_path,'mediaId',m.id,
   'objectId',o.id,'version',o.version,'updatedAt',o.updated_at,'bytes',sz,'mime',mime,
   'etag',trim(both '"' from o.metadata->>'eTag'));
end $$;
revoke all on function public.exercise_private_media_read_grant_v1(uuid,uuid,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.exercise_private_media_read_grant_v1(uuid,uuid,bigint,uuid) to service_role;


-- The scope is caller MEMBERSHIP, independent of session validity. Revoked
-- sessions/closing accounts stay enrolled and therefore cannot fall back to
-- legacy REST/signed URLs. Existing Stage accounts receive the original
-- policies unchanged. A NULL membership lookup is treated as strict mode.
-- Baseline owner policies are still required and are not replaced here.
create policy exercise_media_stage_cohort_select_v1 on storage.objects as restrictive
for select to authenticated using (
 case when bucket_id='user-exercise-media' and coalesce((select potok_closure.private_media_stage_self_enrolled_v1()),true)
 then (select potok_closure.private_media_stage_live_session_v1()) and
   (storage.allow_any_operation(array['storage.object.upload','storage.object.delete_many'])
    or (storage.allow_only_operation('storage.s3.object.get')
     and archived_at is null and is_delete_marker is not true
     and (owner is not null or owner_id is not null)
     and (owner is null or owner=(select auth.uid()))
     and (owner_id is null or owner_id=(select auth.uid())::text)
     and exists(select 1 from public.user_exercise_media m
       where m.user_id=(select auth.uid()) and m.file_path=storage.objects.name)))
 else true end);
create policy exercise_media_stage_cohort_insert_v1 on storage.objects as restrictive
for insert to authenticated with check (
 case when bucket_id='user-exercise-media' and coalesce((select potok_closure.private_media_stage_self_enrolled_v1()),true)
 then (select potok_closure.private_media_stage_live_session_v1())
   and storage.allow_only_operation('storage.object.upload')
   and name ~ ('^'||(select auth.uid())::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|mp4|mov)$')
 else true end);
create policy exercise_media_stage_cohort_update_v1 on storage.objects as restrictive
for update to authenticated using (
 not (bucket_id='user-exercise-media' and coalesce((select potok_closure.private_media_stage_self_enrolled_v1()),true)))
with check (
 not (bucket_id='user-exercise-media' and coalesce((select potok_closure.private_media_stage_self_enrolled_v1()),true)));
create policy exercise_media_stage_cohort_delete_v1 on storage.objects as restrictive
for delete to authenticated using (
 case when bucket_id='user-exercise-media' and coalesce((select potok_closure.private_media_stage_self_enrolled_v1()),true)
 then (select potok_closure.private_media_stage_live_session_v1()) and storage.allow_only_operation('storage.object.delete_many')
 else true end);
-- Existing anonymous owner-only predicates yield no rows (auth.uid() NULL).
-- Do not broadly modify anon/nonenrolled policy behavior in this trial.
create policy exercise_media_stage_cohort_row_v1 on public.user_exercise_media as restrictive
for all to authenticated
using (case when coalesce((select potok_closure.private_media_stage_self_enrolled_v1()),true)
 then (select potok_closure.private_media_stage_live_session_v1())
 else true end)
with check (case when coalesce((select potok_closure.private_media_stage_self_enrolled_v1()),true)
 then (select potok_closure.private_media_stage_live_session_v1())
   and user_id=(select auth.uid())
   and file_path ~ ('^'||user_id::text||'/'||exercise_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|mp4|mov)$')
   and ((file_type='image' and file_path ~ '[.](jpg|jpeg|png|webp)$')
      or (file_type='video' and file_path ~ '[.](mp4|mov)$'))
   and (workout_entry_id is null or exists(select 1 from public.workout_entries w
       join public.workout_days d on d.id=w.workout_day_id
       where w.id=user_exercise_media.workout_entry_id and w.exercise_id=user_exercise_media.exercise_id
         and d.user_id=user_exercise_media.user_id))
 else true end);

-- Enrollment-time metadata-only compatibility gate. Common enrollment logic
-- calls this before adding membership, not on each upload (upload precedes
-- the row insert by design). No byte reads, automatic repairs, or deletions.
create function potok_closure.private_media_stage_exercise_ready_v1(p_owner uuid)
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 select p_owner is not null
 and exists(select 1 from auth.users u where u.id=p_owner and not u.is_anonymous and u.deleted_at is null)
 and not exists(
   select 1 from public.user_exercise_media m
   left join public.workout_entries w on w.id=m.workout_entry_id
   left join public.workout_days d on d.id=w.workout_day_id
   left join storage.objects o on o.bucket_id='user-exercise-media' and o.name=m.file_path
   where (m.user_id=p_owner or split_part(m.file_path,'/',1)=p_owner::text)
   and not coalesce((
      m.user_id=p_owner and o.id is not null and
      m.file_path ~ ('^'||p_owner::text||'/'||m.exercise_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|mp4|mov)$')
      -- Legacy null-entry rows already invisible to the entry-based UI;
      -- preserve them, but require a deliberate compatibility decision to enroll.
      and m.workout_entry_id is not null and w.id is not null
      and d.user_id=p_owner and w.exercise_id=m.exercise_id
      and (o.owner is not null or o.owner_id is not null)
      and (o.owner is null or o.owner=p_owner)
      and (o.owner_id is null or o.owner_id=p_owner::text)
      and o.archived_at is null and o.is_delete_marker is not true
      and coalesce(o.version,'')<>'' and o.updated_at is not null
      and coalesce(trim(both '"' from o.metadata->>'eTag'),'') ~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
      and case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,8}$'
          then (o.metadata->>'size')::integer between 4 and case m.file_type when 'video' then 52428800 else 10485760 end
          else false end
      and (
       m.file_type='image' and (
         (o.metadata->>'mimetype'='image/jpeg' and m.file_path ~ '[.](jpg|jpeg)$') or
         (o.metadata->>'mimetype'='image/png' and m.file_path ~ '[.]png$') or
         (o.metadata->>'mimetype'='image/webp' and m.file_path ~ '[.]webp$'))
       or m.file_type='video' and (
         (o.metadata->>'mimetype'='video/mp4' and m.file_path ~ '[.]mp4$') or
         (o.metadata->>'mimetype'='video/quicktime' and m.file_path ~ '[.]mov$'))
      )
   ),false)
 )
 and not exists(
   select 1 from storage.objects o
   where o.bucket_id='user-exercise-media'
     and (o.owner=p_owner or o.owner_id=p_owner::text or split_part(o.name,'/',1)=p_owner::text)
     and not exists(select 1 from public.user_exercise_media m where m.user_id=p_owner and m.file_path=o.name)
 )
 and not exists(
   select m.file_path from public.user_exercise_media m
   where m.user_id=p_owner or split_part(m.file_path,'/',1)=p_owner::text
   group by m.file_path having count(*)<>1
 )
 and not exists(
   select o.name from storage.objects o
   where o.bucket_id='user-exercise-media'
     and (o.owner=p_owner or o.owner_id=p_owner::text or split_part(o.name,'/',1)=p_owner::text)
   group by o.name having count(*)<>1
 );
$$;
revoke all on function potok_closure.private_media_stage_exercise_ready_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function potok_closure.private_media_stage_exercise_ready_v1(uuid) to service_role;
